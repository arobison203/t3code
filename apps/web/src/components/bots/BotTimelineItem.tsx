import { shouldPreserveAssistantLineBreaks } from "@t3tools/shared/assistantInsights";
import { RuntimeRequestId, type ProviderApprovalDecision } from "@t3tools/contracts";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  CalendarClockIcon,
  MessageCircleQuestionIcon,
  RotateCcwIcon,
  ShieldIcon,
  BotIcon,
} from "lucide-react";

import type { ShownApproval, ShownMessage, ShownQuestion } from "~/bots/botsModel";
import ChatMarkdown from "../ChatMarkdown";
import { ApprovalText } from "../chat/ApprovalText";
import { ComposerPendingApprovalActions } from "../chat/ComposerPendingApprovalActions";
import { MessageCopyButton } from "../chat/MessageCopyButton";
import { MESSAGE_HEADING_LEVEL, MessageAuthorHeading } from "../chat/TimelineRowParts";
import { InlineButton } from "../ui/button";
import { approvalOptions, approvalOutcomeLabel, questionOutcomeLabel } from "./botsPresentation";

export function BotMessage({
  message,
  botName,
  onRetry,
}: {
  message: ShownMessage;
  botName: string;
  onRetry: () => void;
}) {
  const gt = useGT();
  if (message.role === "user") {
    return (
      <div className="flex flex-col items-end gap-1">
        <div
          className={
            message.status === "sending"
              ? "min-w-0 max-w-[80%] rounded-2xl bg-message px-3 py-2 text-message-foreground opacity-70"
              : "min-w-0 max-w-[80%] rounded-2xl bg-message px-3 py-2 text-message-foreground"
          }
        >
          <MessageAuthorHeading>
            {gt({ context: "author of the user's own message" })`You`}
          </MessageAuthorHeading>
          <ChatMarkdown text={message.text} cwd={undefined} lineBreaks />
        </div>
        {message.status === "failed" ? (
          <span className="flex items-center gap-1.5 text-destructive-foreground text-xs">
            <T>Not sent.</T>
            <InlineButton tone="muted" onClick={onRetry}>
              <RotateCcwIcon aria-hidden className="size-3" />
              <T>Retry</T>
            </InlineButton>
          </span>
        ) : null}
      </div>
    );
  }
  if (message.role === "system") {
    return (
      <div className="px-1 text-muted-foreground text-xs">
        <ChatMarkdown text={message.text} cwd={undefined} lineBreaks />
      </div>
    );
  }
  return (
    <div className="group relative min-w-0 px-1 py-0.5">
      <MessageAuthorHeading>{botName}</MessageAuthorHeading>
      {message.source === "cron" ? (
        <div className="mb-1 flex items-center gap-1.5 text-info-foreground text-xs">
          <CalendarClockIcon aria-hidden className="size-3.5" />
          {message.job?.name ? (
            <T>
              Scheduled: <Var>{message.job.name}</Var>
            </T>
          ) : (
            <T>Scheduled result</T>
          )}
        </div>
      ) : message.source === "proactive" ? (
        <div className="mb-1 flex items-center gap-1.5 text-muted-foreground text-xs">
          <BotIcon aria-hidden className="size-3.5" />
          <T>Sent on its own</T>
        </div>
      ) : null}
      <ChatMarkdown
        text={message.text}
        cwd={undefined}
        renderInsights
        isStreaming={message.status === "streaming"}
        streamingId={message.id}
        lineBreaks={shouldPreserveAssistantLineBreaks(message.text)}
        headingLevelOffset={MESSAGE_HEADING_LEVEL}
      />
      {message.status === "streaming" ? null : (
        <div className="mt-1 flex opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <MessageCopyButton text={message.text} />
        </div>
      )}
    </div>
  );
}

export function BotApproval({
  card,
  canRespond,
  onDecision,
}: {
  card: ShownApproval;
  canRespond: boolean;
  onDecision: (decision: ProviderApprovalDecision) => Promise<unknown>;
}) {
  const gt = useGT();
  const m = useMessages();
  const title = gt`Command approval`;
  return (
    <div
      role="group"
      aria-label={title}
      className="my-1.5 flex min-w-0 flex-col gap-2.5 rounded-xl border border-border/60 bg-card p-3 text-xs"
    >
      <div className="flex min-w-0 items-start gap-2">
        <ShieldIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
        <span className="min-w-0 text-sm font-medium text-foreground wrap-anywhere">{title}</span>
      </div>
      <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-background px-2.5 py-2">
        <ApprovalText text={card.command} label={gt({ context: "noun, shell command" })`Command`} />
      </div>
      {card.description ? (
        <p className="text-muted-foreground select-text wrap-anywhere">{card.description}</p>
      ) : null}
      {card.outcome === null ? (
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          <ComposerPendingApprovalActions
            requestId={RuntimeRequestId.make(card.id)}
            isResponding={false}
            canRespond={canRespond}
            options={approvalOptions(card)}
            onRespondToApproval={(_requestId, decision) => onDecision(decision)}
          />
        </div>
      ) : (
        <p className="text-end text-muted-foreground">{approvalOutcomeLabel(card.outcome, m)}</p>
      )}
    </div>
  );
}

export function BotQuestion({ card }: { card: ShownQuestion }) {
  const m = useMessages();
  return (
    <div className="my-1.5 flex min-w-0 items-start gap-2 rounded-xl border border-border/60 bg-card p-3 text-xs">
      <MessageCircleQuestionIcon
        aria-hidden
        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
      />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-foreground wrap-anywhere">{card.text}</span>
        <span className="text-muted-foreground">
          {card.outcome === null ? (
            <T>Waiting for your answer below</T>
          ) : (
            questionOutcomeLabel(card.outcome, m)
          )}
        </span>
      </div>
    </div>
  );
}
