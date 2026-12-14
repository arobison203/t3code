import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { SquareIcon } from "lucide-react";
import { useEffect, useState } from "react";

import {
  conversationKey,
  historyLoad,
  type ConversationRef,
  type ShownApproval,
  type ShownMessage,
  type ShownQuestion,
} from "~/bots/botsModel";
import type { BotsStore } from "~/bots/botsStore";
import { useBotsSnapshot, useBotsStore } from "~/bots/useBots";
import { derivePendingUserInputProgress } from "~/pendingUserInput";
import { ComposerPendingUserInputPanel } from "../chat/ComposerPendingUserInputPanel";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { BotComposer } from "./BotComposer";
import { BotApproval, BotMessage, BotQuestion } from "./BotTimelineItem";
import { LoadFailure } from "./LoadFailure";
import { approvalChoiceFor, pendingUserInputFor, questionAnswerFor } from "./botsPresentation";

// The question card renders its text with ChatMarkdown, which takes a thread. No environment
// answers to this one, so links in it resolve to nothing T3 Code-specific.
const BOTS_ENVIRONMENT_ID = EnvironmentId.make("garage-bots");
const NO_MESSAGES: ReadonlyArray<ShownMessage> = [];
const NO_APPROVALS: ReadonlyArray<ShownApproval> = [];
const NO_QUESTIONS: ReadonlyArray<ShownQuestion> = [];

type Row =
  | { readonly kind: "message"; readonly item: ShownMessage }
  | { readonly kind: "approval"; readonly item: ShownApproval }
  | { readonly kind: "question"; readonly item: ShownQuestion };

/**
 * Messages in gateway order, with each card placed before the first stored message newer than it.
 * Only the gateway's own timestamps are compared: local sends and drafts carry this clock's.
 */
function timelineRows(
  messages: ReadonlyArray<ShownMessage>,
  approvals: ReadonlyArray<ShownApproval>,
  questions: ReadonlyArray<ShownQuestion>,
): ReadonlyArray<Row> {
  const cards: Row[] = [
    ...approvals.map((item) => ({ kind: "approval" as const, item })),
    ...questions.map((item) => ({ kind: "question" as const, item })),
  ].toSorted((a, b) => Date.parse(a.item.createdAt) - Date.parse(b.item.createdAt));
  const rows: Row[] = [];
  let next = 0;
  for (const item of messages) {
    while (
      item.status === "final" &&
      next < cards.length &&
      Date.parse(cards[next]!.item.createdAt) < Date.parse(item.createdAt)
    ) {
      rows.push(cards[next]!);
      next++;
    }
    rows.push({ kind: "message", item });
  }
  return [...rows, ...cards.slice(next)];
}

function useReportFailure() {
  const gt = useGT();
  return (title: string) => (error: unknown) => {
    toastManager.add({
      type: "error",
      title,
      description: error instanceof Error ? error.message : gt`An error occurred.`,
    });
  };
}

export function BotConversationView({ botId, conversationId }: ConversationRef) {
  const gt = useGT();
  const store = useBotsStore();
  const report = useReportFailure();
  const ref = { botId, conversationId };
  const key = conversationKey(ref);
  const connected = useBotsSnapshot(store, (s) => s.connection.status === "open");
  const view = useBotsSnapshot(store, (s) => s.views[key]);
  const approvals = useBotsSnapshot(store, (s) => s.approvals[key]) ?? NO_APPROVALS;
  const questions = useBotsSnapshot(store, (s) => s.questions[key]) ?? NO_QUESTIONS;
  const activity = useBotsSnapshot(store, (s) => s.activity[key]);
  const botName = useBotsSnapshot(
    store,
    (s) => s.bots?.find((bot) => bot.id === botId)?.name ?? botId,
  );
  const unread = useBotsSnapshot(
    store,
    (s) => s.conversations[botId]?.find((c) => c.id === conversationId)?.unreadCount ?? 0,
  );
  const newestShown = useBotsSnapshot(
    store,
    (s) => s.views[key]?.messages.findLast((m) => m.status === "final")?.id,
  );
  const loadError = useBotsSnapshot(store, (s) => s.loadErrors[historyLoad(ref)]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the gateway for the conversation's latest page once per connection
  useEffect(() => {
    if (connected) void store?.ensureHistory({ botId, conversationId });
  }, [store, connected, botId, conversationId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the gateway the open conversation was read, including results that land while it is open
  useEffect(() => {
    if (connected && unread > 0) store?.markRead({ botId, conversationId }, newestShown);
  }, [store, connected, unread, newestShown, botId, conversationId]);

  const rows = timelineRows(view?.messages ?? NO_MESSAGES, approvals, questions);
  const pendingQuestion = questions.find((card) => card.outcome === null);
  const working = activity?.state === "working";

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* Reversed so the view rests at the newest message and older pages grow above it. */}
      <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
        <div className="chat-composer-lane py-4">
          <div className="chat-content-lane flex flex-col gap-3">
            {view?.olderCursor ? (
              <div className="flex justify-center">
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={view.loading !== null || !connected}
                  onClick={() => void store?.loadOlder(ref)}
                >
                  {view.loading === "older" ? <Spinner /> : null}
                  <T>Load earlier messages</T>
                </Button>
              </div>
            ) : null}
            {loadError ? (
              <LoadFailure message={loadError} onRetry={() => void store?.ensureHistory(ref)} />
            ) : view === undefined || view.loading === "latest" ? (
              <div className="flex justify-center py-8 text-muted-foreground">
                <Spinner />
              </div>
            ) : null}
            {rows.map((row) =>
              row.kind === "message" ? (
                <BotMessage
                  key={row.item.clientMessageId ?? row.item.id}
                  message={row.item}
                  botName={botName}
                  onRetry={() => store?.retrySend(ref, row.item.clientMessageId ?? "")}
                />
              ) : row.kind === "approval" ? (
                <BotApproval
                  key={row.item.id}
                  card={row.item}
                  canRespond={connected}
                  onDecision={(decision) => {
                    const choice = approvalChoiceFor(decision);
                    if (!choice || !store) return Promise.resolve();
                    return store
                      .respondToApproval(ref, row.item.id, choice)
                      .catch(report(gt`Could not answer the approval`));
                  }}
                />
              ) : (
                <BotQuestion key={row.item.id} card={row.item} />
              ),
            )}
            {working ? (
              <div className="flex min-w-0 items-center gap-2 px-1 text-muted-foreground text-xs">
                <Spinner />
                <span className="min-w-0 truncate">{activity.status ?? gt`Working…`}</span>
                <Button
                  variant="ghost"
                  size="xs"
                  className="ms-auto"
                  disabled={!connected}
                  onClick={() =>
                    void store?.cancelTurn(ref).catch(report(gt`Could not stop the bot`))
                  }
                >
                  <SquareIcon />
                  <T>Stop</T>
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
      <div className="chat-composer-lane pb-3">
        {pendingQuestion && store ? (
          <QuestionComposer
            key={pendingQuestion.id}
            store={store}
            conversation={ref}
            card={pendingQuestion}
            disabled={!connected}
          />
        ) : (
          <MessageComposer
            key={key}
            disabled={!connected}
            placeholder={gt`Message ${{ botName }}`}
            onSend={(text) => store?.send(ref, text)}
          />
        )}
      </div>
    </div>
  );
}

export function MessageComposer({
  disabled,
  placeholder,
  onSend,
}: {
  disabled: boolean;
  placeholder: string;
  /** A rejection puts the text back. */
  onSend: (text: string) => void | Promise<unknown>;
}) {
  const [text, setText] = useState("");
  return (
    <BotComposer
      value={text}
      onChange={setText}
      disabled={disabled}
      placeholder={placeholder}
      onSubmit={() => {
        const sent = text.trim();
        setText("");
        void Promise.resolve(onSend(sent)).catch(() => setText((current) => current || sent));
      }}
    />
  );
}

/** A bot's question, answered the way T3 Code answers an agent's: options above, own words below. */
function QuestionComposer({
  store,
  conversation,
  card,
  disabled,
}: {
  store: BotsStore;
  conversation: ConversationRef;
  card: ShownQuestion;
  disabled: boolean;
}) {
  const gt = useGT();
  const report = useReportFailure();
  const [answers, setAnswers] = useState<Record<string, PendingUserInputDraftAnswer>>({});
  const [answering, setAnswering] = useState(false);
  const prompt = pendingUserInputFor(card, gt({ context: "a bot's question" })`Question`);
  const progress = derivePendingUserInputProgress(prompt.questions, answers, 0);
  const question = progress.activeQuestion;

  const respond = (answer: Parameters<BotsStore["answerQuestion"]>[2]) => {
    if (answering) return;
    setAnswering(true);
    void store
      .answerQuestion(conversation, card.id, answer)
      .catch(report(gt`Could not answer the question`))
      .finally(() => setAnswering(false));
  };
  const submit = () => {
    if (progress.resolvedAnswer === null) return;
    respond(questionAnswerFor(progress.resolvedAnswer, progress.usingCustomAnswer));
  };

  return (
    <BotComposer
      banner={
        <ComposerPendingUserInputPanel
          pendingUserInputs={[prompt]}
          cwd={undefined}
          threadRef={scopeThreadRef(BOTS_ENVIRONMENT_ID, ThreadId.make(card.id))}
          disabled={disabled}
          respondingRequestIds={answering ? [prompt.requestId] : []}
          answers={answers}
          questionIndex={0}
          onToggleOption={(questionId, optionValue) => {
            if (!question) return false;
            setAnswers((current) => ({
              ...current,
              [questionId]: togglePendingUserInputOptionSelection(
                question,
                current[questionId],
                optionValue,
              ),
            }));
            return true;
          }}
          // A single choice is the whole answer: the card advances after picking it.
          onAdvance={submit}
          onDismiss={() => respond({ kind: "skip" })}
        />
      }
      value={progress.customAnswer}
      onChange={(text) => {
        if (!question) return;
        setAnswers((current) => ({
          ...current,
          [question.id]: setPendingUserInputCustomAnswer(question, current[question.id], text),
        }));
      }}
      disabled={disabled || answering}
      textDisabled={question?.allowCustomAnswer === false}
      canSubmit={progress.canAdvance}
      placeholder={
        question?.allowCustomAnswer === false
          ? gt`Pick an option above`
          : question?.options.length === 0
            ? gt`Type your answer`
            : gt`Pick an option or type your own answer`
      }
      submitLabel={gt`Submit`}
      onSubmit={submit}
    />
  );
}
