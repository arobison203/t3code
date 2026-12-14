import type { ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import {
  RuntimeRequestId,
  type ProviderApprovalDecision,
  type ProviderApprovalOption,
} from "@t3tools/contracts";
import { msg, type Msg } from "gt-react";

import type { ApprovalChoice, ConversationItem } from "~/bots/botsModel";

const APPROVAL_DECISIONS = {
  once: "accept",
  session: "acceptForSession",
  always: "acceptAlways",
  deny: "decline",
} satisfies Record<ApprovalChoice, ProviderApprovalDecision>;

const APPROVAL_LABELS = {
  once: msg({ context: "answer to a bot's approval request" })`Allow once`,
  session: msg("Allow for this session"),
  always: msg("Always allow"),
  deny: msg({ context: "answer to a bot's approval request" })`Deny`,
} satisfies Record<ApprovalChoice, unknown>;

const APPROVAL_RESOLUTIONS = {
  once: msg("Allowed once"),
  session: msg("Allowed for this session"),
  always: msg("Always allowed"),
  deny: msg({ context: "an approval request the user turned down" })`Denied`,
} satisfies Record<ApprovalChoice, unknown>;

type Resolve = (message: string | Msg) => string;

/** A bot's approval choices as the options T3 Code's approval buttons take. */
export function approvalOptions(
  choices: ReadonlyArray<ApprovalChoice>,
  resolve: Resolve,
): ReadonlyArray<ProviderApprovalOption> {
  return choices.map((choice) => ({
    decision: APPROVAL_DECISIONS[choice],
    label: resolve(APPROVAL_LABELS[choice]),
  }));
}

export function approvalChoiceFor(decision: ProviderApprovalDecision): ApprovalChoice | null {
  const entry = Object.entries(APPROVAL_DECISIONS).find(([, value]) => value === decision);
  return entry ? (entry[0] as ApprovalChoice) : null;
}

export function approvalResolutionLabel(choice: ApprovalChoice, resolve: Resolve): string {
  return resolve(APPROVAL_RESOLUTIONS[choice]);
}

/** A bot's question as the pending input T3 Code's question card shows. */
export function pendingUserInputFor(
  item: Extract<ConversationItem, { kind: "question" }>,
): ThreadPendingUserInput {
  return {
    requestId: RuntimeRequestId.make(item.id),
    createdAt: item.createdAt,
    responseCapability: "message",
    dismissible: false,
    questions: item.questions.map((question) => ({
      id: question.id,
      header: question.header,
      question: question.question,
      multiSelect: question.multiSelect,
      allowCustomAnswer: question.allowCustomAnswer,
      options: question.options.map((option) => ({
        label: option.label,
        description: option.description ?? option.label,
        ...(option.value === undefined ? {} : { value: option.value }),
      })),
    })),
  };
}
