import { shouldPreserveAssistantLineBreaks } from "@t3tools/shared/assistantInsights";
import { RuntimeRequestId, type ProviderApprovalDecision } from "@t3tools/contracts";
import { T, useGT, useMessages, Var } from "gt-react";
import { CalendarClockIcon, MessageCircleQuestionIcon, ShieldIcon } from "lucide-react";

import type { ConversationItem } from "~/bots/botsModel";
import ChatMarkdown from "../ChatMarkdown";
import { ApprovalText } from "../chat/ApprovalText";
import { ComposerPendingApprovalActions } from "../chat/ComposerPendingApprovalActions";
import { MessageCopyButton } from "../chat/MessageCopyButton";
import { MESSAGE_HEADING_LEVEL, MessageAuthorHeading } from "../chat/TimelineRowParts";
import { approvalOptions, approvalResolutionLabel } from "./botsPresentation";

export function BotTimelineItem({
  item,
  botName,
  canRespond,
  onApprovalDecision,
}: {
  item: ConversationItem;
  botName: string;
  canRespond: boolean;
  onApprovalDecision: (itemId: string, decision: ProviderApprovalDecision) => void;
}) {
  const gt = useGT();
  switch (item.kind) {
    case "user":
      return (
        <div className="flex flex-col items-end">
          <div className="min-w-0 max-w-[80%] rounded-2xl bg-message px-3 py-2 text-message-foreground">
            <MessageAuthorHeading>
              {gt({ context: "author of the user's own message" })`You`}
            </MessageAuthorHeading>
            <ChatMarkdown text={item.text} cwd={undefined} lineBreaks />
          </div>
        </div>
      );
    case "assistant":
      return <AssistantItem item={item} botName={botName} />;
    case "approval":
      return <ApprovalItem item={item} canRespond={canRespond} onDecision={onApprovalDecision} />;
    case "question":
      return <QuestionItem item={item} />;
  }
}

function AssistantItem({
  item,
  botName,
}: {
  item: Extract<ConversationItem, { kind: "assistant" }>;
  botName: string;
}) {
  return (
    <div className="group relative min-w-0 px-1 py-0.5">
      <MessageAuthorHeading>{botName}</MessageAuthorHeading>
      {item.scheduledJob ? (
        <div className="mb-1 flex items-center gap-1.5 text-muted-foreground text-xs">
          <CalendarClockIcon aria-hidden className="size-3.5" />
          <T>
            Scheduled: <Var>{item.scheduledJob}</Var>
          </T>
        </div>
      ) : null}
      <ChatMarkdown
        text={item.text}
        cwd={undefined}
        renderInsights
        isStreaming={item.streaming}
        streamingId={item.id}
        lineBreaks={shouldPreserveAssistantLineBreaks(item.text)}
        headingLevelOffset={MESSAGE_HEADING_LEVEL}
      />
      {item.streaming ? null : (
        <div className="mt-1 flex opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <MessageCopyButton text={item.text} />
        </div>
      )}
    </div>
  );
}

function ApprovalItem({
  item,
  canRespond,
  onDecision,
}: {
  item: Extract<ConversationItem, { kind: "approval" }>;
  canRespond: boolean;
  onDecision: (itemId: string, decision: ProviderApprovalDecision) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  return (
    <div
      role="group"
      aria-label={item.title}
      className="my-1.5 flex min-w-0 flex-col gap-2.5 rounded-xl border border-border/60 bg-card p-3 text-xs"
    >
      <div className="flex min-w-0 items-start gap-2">
        <ShieldIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
        <span className="min-w-0 text-sm font-medium text-foreground wrap-anywhere">
          {item.title}
        </span>
      </div>
      <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-background px-2.5 py-2">
        <ApprovalText text={item.detail} label={gt({ context: "noun, shell command" })`Command`} />
      </div>
      {item.resolution === null ? (
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          <ComposerPendingApprovalActions
            requestId={RuntimeRequestId.make(item.id)}
            isResponding={false}
            canRespond={canRespond}
            options={approvalOptions(item.choices, m)}
            onRespondToApproval={async (_requestId, decision) => {
              onDecision(item.id, decision);
            }}
          />
        </div>
      ) : (
        <p className="text-end text-muted-foreground">
          {approvalResolutionLabel(item.resolution, m)}
        </p>
      )}
    </div>
  );
}

function QuestionItem({ item }: { item: Extract<ConversationItem, { kind: "question" }> }) {
  return (
    <div className="my-1.5 flex min-w-0 flex-col gap-1.5 rounded-xl border border-border/60 bg-card p-3 text-xs">
      {item.questions.map((question) => {
        const answer = item.answers?.[question.id];
        return (
          <div key={question.id} className="flex min-w-0 items-start gap-2">
            <MessageCircleQuestionIcon
              aria-hidden
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            />
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-foreground wrap-anywhere">{question.question}</span>
              <span className="text-muted-foreground wrap-anywhere">
                {answer === undefined ? (
                  item.answers === null ? (
                    <T>Waiting for your answer below</T>
                  ) : (
                    <T>Skipped</T>
                  )
                ) : typeof answer === "string" ? (
                  answer
                ) : (
                  answer.join(", ")
                )}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
