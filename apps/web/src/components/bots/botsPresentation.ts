import type {
  ApprovalCard,
  ApprovalChoice,
  Attachment,
  QuestionAnswer,
  QuestionCard,
} from "@garage/protocol";
import type { ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import type { PendingUserInputAnswer } from "@t3tools/client-runtime/state/pending-user-input";
import { MessageId, RunId, RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import {
  type ProviderApprovalDecision,
  type ProviderApprovalOption,
} from "@t3tools/contracts/providerPolicy";
import { msg } from "gt-react";

import type { ShownMessage } from "~/bots/botsModel";
import type { MessageResolver } from "~/i18n/messages";
import type { PendingApproval, TimelineEntry } from "~/session-logic";
import type { ChatAttachment } from "~/types";

const APPROVAL_DECISIONS = {
  once: "accept",
  session: "acceptForSession",
  always: "acceptAlways",
  deny: "decline",
} satisfies Record<ApprovalChoice, ProviderApprovalDecision>;

function approvalOptions(card: ApprovalCard): ReadonlyArray<ProviderApprovalOption> {
  return card.options.map((option) => ({
    decision: APPROVAL_DECISIONS[option.choice],
    label: option.label,
  }));
}

export function approvalChoiceFor(decision: ProviderApprovalDecision): ApprovalChoice | null {
  const entry = Object.entries(APPROVAL_DECISIONS).find(([, value]) => value === decision);
  return entry ? (entry[0] as ApprovalChoice) : null;
}

export function pendingApprovalFor(card: ApprovalCard): PendingApproval {
  return {
    requestId: RuntimeRequestId.make(card.id),
    requestKind: "command",
    createdAt: card.createdAt,
    detail: card.command,
    reason: card.description,
    options: approvalOptions(card),
    responseCapability: "live",
  };
}

/** Options carry their index as value, and the card's dismiss is a skip. */
export function pendingUserInputFor(card: QuestionCard, header: string): ThreadPendingUserInput {
  return {
    requestId: RuntimeRequestId.make(card.id),
    createdAt: card.createdAt,
    responseCapability: "message",
    dismissible: true,
    questions: [
      {
        id: card.id,
        header,
        question: card.text,
        multiSelect: card.multiSelect,
        allowCustomAnswer: card.allowText || card.choices.length === 0,
        options: card.choices.map((label, index) => ({
          label,
          description: "",
          value: String(index),
        })),
      },
    ],
  };
}

export function questionAnswerFor(
  answer: PendingUserInputAnswer,
  usingCustomAnswer: boolean,
): QuestionAnswer {
  if (usingCustomAnswer && typeof answer === "string") return { kind: "text", text: answer };
  const values = typeof answer === "string" ? [answer] : answer;
  return { kind: "choices", indices: values.map(Number) };
}

/** Images show once their bytes are fetched into `urls`; other files download on demand. */
function chatAttachmentFor(
  attachment: Attachment,
  urls: Readonly<Record<string, string>>,
): ChatAttachment {
  const { id, name, mimeType, size } = attachment;
  const previewUrl = urls[id];
  return mimeType.startsWith("image/")
    ? { type: "image", id, name, mimeType, sizeBytes: size, ...(previewUrl ? { previewUrl } : {}) }
    : { type: "file", id, name, mimeType, sizeBytes: size };
}

const startsRun = (message: ShownMessage) =>
  message.role === "user" || message.source === "cron" || message.source === "proactive";

/**
 * Each run with its reply last. Hermes may post a turn's tool progress after its reply starts;
 * the gateway marks that progress `work` once the turn ends, so the reply (the run's message
 * that isn't work) goes last and the run folds its work above it. A run still going, or from a
 * gateway without `work`, keeps its order.
 */
function replyLast(messages: ReadonlyArray<ShownMessage>): ReadonlyArray<ShownMessage> {
  const out: ShownMessage[] = [];
  let run: ShownMessage[] = [];
  const flush = () => {
    const reply = run.findLast((m) => m.role === "assistant" && m.work === false);
    if (reply && run.some((m) => m.work === true)) {
      out.push(...run.filter((m) => m !== reply), reply);
    } else {
      out.push(...run);
    }
    run = [];
  };
  for (const message of messages) {
    if (startsRun(message)) flush();
    run.push(message);
  }
  flush();
  return out;
}

const SCHEDULED = msg({ context: "a bot message a scheduled job sent" })`Scheduled result`;

/**
 * Bot messages as T3 Code thread entries. A user message, or a message the bot sent on its own,
 * starts a run, so each reply folds its earlier parts the way a thread's turn does. Gateway notices
 * and the job behind a scheduled result are work-log lines.
 */
export function timelineEntriesFor(
  messages: ReadonlyArray<ShownMessage>,
  attachmentUrls: Readonly<Record<string, string>>,
  resolve: MessageResolver,
): ReadonlyArray<TimelineEntry> {
  let runId: RunId | null = null;
  return replyLast(messages).flatMap((message): TimelineEntry[] => {
    const { id, createdAt, text } = message;
    if (startsRun(message)) {
      runId = RunId.make(`run:${id}`);
    }
    const work = (workId: string, label: string): TimelineEntry => ({
      id: workId,
      kind: "work",
      createdAt,
      entry: { id: workId, createdAt, runId, label, tone: "info", itemType: "notification" },
    });
    if (message.role === "system") return [work(id, text)];
    const entry: TimelineEntry = {
      id: message.clientMessageId ?? id,
      kind: "message",
      createdAt,
      message: {
        id: MessageId.make(id),
        role: message.role,
        text,
        attachments: message.attachments.map((attachment) =>
          chatAttachmentFor(attachment, attachmentUrls),
        ),
        runId,
        streaming: message.status === "streaming",
        createdAt,
        updatedAt: createdAt,
      },
    };
    if (message.source !== "cron") return [entry];
    const label = [resolve(SCHEDULED), message.job?.name].filter(Boolean).join(": ");
    return [work(`${id}:job`, label), entry];
  });
}
