import type {
  ApprovalCard,
  ApprovalChoice,
  ApprovalOutcome,
  QuestionAnswer,
  QuestionCard,
  QuestionOutcome,
} from "@garage/protocol";
import type { ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import type { PendingUserInputAnswer } from "@t3tools/client-runtime/state/pending-user-input";
import {
  RuntimeRequestId,
  type ProviderApprovalDecision,
  type ProviderApprovalOption,
} from "@t3tools/contracts";
import { msg, type Msg } from "gt-react";

const APPROVAL_DECISIONS = {
  once: "accept",
  session: "acceptForSession",
  always: "acceptAlways",
  deny: "decline",
} satisfies Record<ApprovalChoice, ProviderApprovalDecision>;

const APPROVAL_OUTCOMES = {
  once: msg("Allowed once"),
  session: msg("Allowed for this session"),
  always: msg("Always allowed"),
  deny: msg({ context: "an approval request the user turned down" })`Denied`,
  resolved: msg("Answered elsewhere"),
  expired: msg({ context: "an approval request nobody answered in time" })`Expired`,
  cancelled: msg({ context: "an approval request the bot withdrew" })`Cancelled`,
} satisfies Record<ApprovalOutcome, unknown>;

const QUESTION_OUTCOMES = {
  answered: msg({ context: "a question the user answered" })`Answered`,
  skipped: msg({ context: "a question the user skipped" })`Skipped`,
  expired: msg({ context: "a question nobody answered in time" })`Expired`,
  cancelled: msg({ context: "a question the bot withdrew" })`Cancelled`,
} satisfies Record<QuestionOutcome, unknown>;

type Resolve = (message: string | Msg) => string;

/** The card's own options, with Hermes's labels, as T3 Code's approval buttons take them. */
export function approvalOptions(card: ApprovalCard): ReadonlyArray<ProviderApprovalOption> {
  return card.options.flatMap((option) =>
    option.label.trim()
      ? [{ decision: APPROVAL_DECISIONS[option.choice], label: option.label }]
      : [],
  );
}

export function approvalChoiceFor(decision: ProviderApprovalDecision): ApprovalChoice | null {
  const entry = Object.entries(APPROVAL_DECISIONS).find(([, value]) => value === decision);
  return entry ? (entry[0] as ApprovalChoice) : null;
}

export function approvalOutcomeLabel(outcome: ApprovalOutcome, resolve: Resolve): string {
  return resolve(APPROVAL_OUTCOMES[outcome]);
}

export function questionOutcomeLabel(outcome: QuestionOutcome, resolve: Resolve): string {
  return resolve(QUESTION_OUTCOMES[outcome]);
}

/**
 * A Hermes question as T3 Code's question card shows one. Options carry their index as value,
 * and skipping is the card's dismiss.
 */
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

/** T3 Code's resolved answer as the protocol's: own words, or the picked indices. */
export function questionAnswerFor(
  answer: PendingUserInputAnswer,
  usingCustomAnswer: boolean,
): QuestionAnswer {
  if (usingCustomAnswer && typeof answer === "string") return { kind: "text", text: answer };
  const values = typeof answer === "string" ? [answer] : answer;
  return { kind: "choices", indices: values.map(Number) };
}
