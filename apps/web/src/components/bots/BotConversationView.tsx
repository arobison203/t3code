import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  buildPendingUserInputAnswers,
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useEffect, useState } from "react";

import { conversationKey, type ConversationItem, type ConversationRef } from "~/bots/botsModel";
import type { BotsStore } from "~/bots/botsStore";
import { useBotsSnapshot, useBotsStore } from "~/bots/useBots";
import { derivePendingUserInputProgress } from "~/pendingUserInput";
import { ComposerPendingUserInputPanel } from "../chat/ComposerPendingUserInputPanel";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { BotComposer } from "./BotComposer";
import { BotTimelineItem } from "./BotTimelineItem";
import { approvalChoiceFor, pendingUserInputFor } from "./botsPresentation";

// The question card renders its text with ChatMarkdown, which takes a thread. No environment
// answers to this one, so links in it resolve to nothing T3 Code-specific.
const BOTS_ENVIRONMENT_ID = EnvironmentId.make("garage-bots");

export function BotConversationView({ botId, conversationId }: ConversationRef) {
  const gt = useGT();
  const store = useBotsStore();
  const ref = { botId, conversationId };
  const key = conversationKey(ref);
  const connected = useBotsSnapshot(store, (s) => s.connection.status === "connected");
  const history = useBotsSnapshot(store, (s) => s.histories[key]);
  const botName = useBotsSnapshot(
    store,
    (s) => s.bots?.find((bot) => bot.id === botId)?.name ?? botId,
  );
  const unread = useBotsSnapshot(
    store,
    (s) => s.conversations[botId]?.find((c) => c.id === conversationId)?.unreadCount ?? 0,
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the gateway for the conversation's latest page once per connection
  useEffect(() => {
    if (connected) store?.ensureHistory({ botId, conversationId });
  }, [store, connected, botId, conversationId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the gateway the open conversation was read, including results that land while it is open
  useEffect(() => {
    if (connected && unread > 0) store?.markRead({ botId, conversationId });
  }, [store, connected, unread, botId, conversationId]);

  const items = history?.items ?? [];
  const pendingQuestion = items.findLast(
    (item): item is Extract<ConversationItem, { kind: "question" }> =>
      item.kind === "question" && item.answers === null,
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* Reversed so the view rests at the newest message and older pages grow above it. */}
      <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
        <div className="chat-composer-lane py-4">
          <div className="chat-content-lane flex flex-col gap-3">
            {history?.hasOlder ? (
              <div className="flex justify-center">
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={history.loading !== null}
                  onClick={() => store?.loadOlder(ref)}
                >
                  {history.loading === "older" ? <Spinner /> : null}
                  <T>Load earlier messages</T>
                </Button>
              </div>
            ) : null}
            {history === undefined || history.loading === "latest" ? (
              <div className="flex justify-center py-8 text-muted-foreground">
                <Spinner />
              </div>
            ) : null}
            {items.map((item) => (
              <BotTimelineItem
                key={item.id}
                item={item}
                botName={botName}
                canRespond={connected}
                onApprovalDecision={(itemId, decision) => {
                  const choice = approvalChoiceFor(decision);
                  if (choice) store?.respondToApproval(ref, itemId, choice);
                }}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="chat-composer-lane pb-3">
        {pendingQuestion && store ? (
          <QuestionComposer
            key={pendingQuestion.id}
            store={store}
            conversation={ref}
            item={pendingQuestion}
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
  onSend: (text: string) => void;
}) {
  const [text, setText] = useState("");
  return (
    <BotComposer
      value={text}
      onChange={setText}
      disabled={disabled}
      placeholder={placeholder}
      onSubmit={() => {
        onSend(text.trim());
        setText("");
      }}
    />
  );
}

/** A bot's question, answered the way T3 Code answers an agent's: options above, own words below. */
function QuestionComposer({
  store,
  conversation,
  item,
  disabled,
}: {
  store: BotsStore;
  conversation: ConversationRef;
  item: Extract<ConversationItem, { kind: "question" }>;
  disabled: boolean;
}) {
  const gt = useGT();
  const [answers, setAnswers] = useState<Record<string, PendingUserInputDraftAnswer>>({});
  const [questionIndex, setQuestionIndex] = useState(0);
  const prompt = pendingUserInputFor(item);
  const progress = derivePendingUserInputProgress(prompt.questions, answers, questionIndex);
  const question = progress.activeQuestion;

  const advance = () => {
    if (!progress.canAdvance) return;
    if (!progress.isLastQuestion) {
      setQuestionIndex(progress.questionIndex + 1);
      return;
    }
    const complete = buildPendingUserInputAnswers(prompt.questions, answers);
    if (complete) store.answerQuestion(conversation, item.id, complete);
  };

  return (
    <BotComposer
      banner={
        <ComposerPendingUserInputPanel
          pendingUserInputs={[prompt]}
          cwd={undefined}
          threadRef={scopeThreadRef(BOTS_ENVIRONMENT_ID, ThreadId.make(item.id))}
          disabled={disabled}
          respondingRequestIds={[]}
          answers={answers}
          questionIndex={progress.questionIndex}
          onToggleOption={(questionId, optionValue) => {
            const target = prompt.questions.find((entry) => entry.id === questionId);
            if (!target) return false;
            setAnswers((current) => ({
              ...current,
              [questionId]: togglePendingUserInputOptionSelection(
                target,
                current[questionId],
                optionValue,
              ),
            }));
            return true;
          }}
          onAdvance={advance}
          onDismiss={() => {}}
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
      disabled={disabled}
      textDisabled={question?.allowCustomAnswer === false}
      canSubmit={progress.canAdvance}
      placeholder={
        question?.allowCustomAnswer === false
          ? gt`Pick an option above`
          : gt`Pick an option or type your own answer`
      }
      submitLabel={progress.isLastQuestion ? gt`Submit` : gt`Next`}
      onSubmit={advance}
    />
  );
}
