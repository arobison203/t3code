import type { QuestionAnswer } from "@garage/protocol";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useRef, useState } from "react";

import type { ShownQuestion } from "~/bots/botsModel";
import { useClientSettings } from "~/hooks/useSettings";
import { derivePendingUserInputProgress } from "~/pendingUserInput";
import { ComposerBanner } from "../chat/ComposerBanner";
import { ComposerPendingUserInputPanel } from "../chat/ComposerPendingUserInputPanel";
import { ComposerPrimaryActions } from "../chat/ComposerPrimaryActions";
import { ComposerSurface, composerMainSurfaceClassName } from "../chat/ComposerSurface";
import {
  ComposerPromptEditorTiptap as ComposerPromptEditor,
  type ComposerPromptEditorHandle,
} from "../ComposerPromptEditorTiptap";
import { EMPTY_COMPOSER_CONTEXT_RECORDS } from "../composerContextPresentation";
import { pendingUserInputFor, questionAnswerFor } from "./botsPresentation";

// The question card renders its text with ChatMarkdown, which takes a thread. No environment
// answers to this one, so links in it resolve to nothing T3 Code-specific.
export const BOTS_ENVIRONMENT_ID = EnvironmentId.make("garage-bots");

const noop = () => {};

/**
 * ChatComposer's surface, editor and primary action, without what a bot can't take: files,
 * mentions, models. A pending question takes the composer over, as it does in a thread.
 */
export function BotComposer({
  placeholder,
  disabledReason,
  working,
  question,
  onSend,
  onAnswer,
  onInterrupt,
}: {
  placeholder: string;
  /** Set while the composer can't send, with why. */
  disabledReason: string | null;
  working: boolean;
  question: ShownQuestion | undefined;
  /** A rejection puts the text back. */
  onSend: (text: string) => void | Promise<unknown>;
  onAnswer: (card: ShownQuestion, answer: QuestionAnswer) => Promise<unknown>;
  onInterrupt: () => void;
}) {
  const gt = useGT();
  const editorRef = useRef<ComposerPromptEditorHandle>(null);
  const richText = useClientSettings((settings) => settings.composerRichTextEnabled);
  const [draft, setDraft] = useState({ value: "", cursor: 0 });
  const [answers, setAnswers] = useState<Record<string, PendingUserInputDraftAnswer>>({});
  const [answering, setAnswering] = useState<string | null>(null);
  const prompt = question
    ? pendingUserInputFor(question, gt({ context: "a bot's question" })`Question`)
    : null;
  const asked = prompt?.questions[0];
  const progress = prompt ? derivePendingUserInputProgress(prompt.questions, answers, 0) : null;
  const responding = question !== undefined && answering === question.id;
  const value = progress ? progress.customAnswer : draft.value;

  const respond = (card: ShownQuestion, answer: QuestionAnswer) => {
    if (answering !== null) return;
    setAnswering(card.id);
    void onAnswer(card, answer).finally(() => setAnswering(null));
  };
  const submit = () => {
    if (disabledReason !== null) return;
    if (question && progress) {
      if (progress.resolvedAnswer === null) return;
      respond(question, questionAnswerFor(progress.resolvedAnswer, progress.usingCustomAnswer));
      return;
    }
    const text = draft.value.trim();
    if (!text) return;
    setDraft({ value: "", cursor: 0 });
    void Promise.resolve(onSend(text)).catch(() =>
      setDraft((current) => (current.value ? current : { value: text, cursor: text.length })),
    );
  };

  return (
    <ComposerSurface.Shell>
      <ComposerSurface.Host>
        <div className="relative z-10">
          <form
            className="mx-auto w-full min-w-0 max-w-(--chat-content-max-width)"
            data-chat-composer-form="true"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            {prompt && question && asked ? (
              <ComposerBanner.Dock>
                <ComposerBanner.Column>
                  <ComposerBanner.Attachment>
                    <ComposerBanner.Root data-chat-composer-top-drawer="true" variant="info">
                      <ComposerPendingUserInputPanel
                        pendingUserInputs={[prompt]}
                        cwd={undefined}
                        threadRef={scopeThreadRef(BOTS_ENVIRONMENT_ID, ThreadId.make(question.id))}
                        disabled={disabledReason !== null}
                        respondingRequestIds={responding ? [prompt.requestId] : []}
                        answers={answers}
                        questionIndex={0}
                        onToggleOption={(questionId, optionValue) => {
                          setAnswers((current) => ({
                            ...current,
                            [questionId]: togglePendingUserInputOptionSelection(
                              asked,
                              current[questionId],
                              optionValue,
                            ),
                          }));
                          return true;
                        }}
                        // A single choice is the whole answer: the card advances after picking it.
                        onAdvance={submit}
                        onDismiss={() => respond(question, { kind: "skip" })}
                      />
                    </ComposerBanner.Root>
                  </ComposerBanner.Attachment>
                </ComposerBanner.Column>
              </ComposerBanner.Dock>
            ) : null}
            <div className="relative">
              <div
                data-chat-composer-main-surface="true"
                className={composerMainSurfaceClassName()}
              >
                <div data-chat-composer-surface="true" className="rounded-2xl">
                  <div data-chat-composer-body="true" className="relative px-4 pt-3.5 pb-2 sm:pt-4">
                    <ComposerPromptEditor
                      draftKey={question?.id ?? "message"}
                      answeringQuestion={question !== undefined}
                      ariaLabel={placeholder}
                      editorRef={editorRef}
                      richTextEnabled={richText}
                      literalText={question !== undefined}
                      value={value}
                      cursor={progress ? progress.customAnswer.length : draft.cursor}
                      contextRecords={EMPTY_COMPOSER_CONTEXT_RECORDS}
                      skills={[]}
                      placeholder={
                        asked
                          ? asked.allowCustomAnswer === false
                            ? gt`Choose an option above`
                            : asked.options.length === 0
                              ? gt`Type your answer`
                              : gt`Type your own answer, or leave this blank to use the selected option`
                          : placeholder
                      }
                      disabled={responding || asked?.allowCustomAnswer === false}
                      onChange={(nextValue, nextCursor) => {
                        if (asked) {
                          setAnswers((current) => ({
                            ...current,
                            [asked.id]: setPendingUserInputCustomAnswer(
                              asked,
                              current[asked.id],
                              nextValue,
                            ),
                          }));
                        } else {
                          setDraft({ value: nextValue, cursor: nextCursor });
                        }
                      }}
                      onCommandKeyDown={(key, event) => {
                        if (key !== "Enter" || event.shiftKey || event.altKey || event.isComposing)
                          return false;
                        submit();
                        return true;
                      }}
                      onPaste={noop}
                    />
                  </div>
                  <div
                    data-chat-composer-footer="true"
                    className="flex min-w-0 flex-nowrap items-center justify-end gap-2 overflow-visible px-2 pb-2"
                  >
                    <ComposerPrimaryActions
                      compact={false}
                      canOperateThread
                      pendingAction={
                        progress
                          ? {
                              questionIndex: 0,
                              isLastQuestion: true,
                              canAdvance: progress.canAdvance,
                              isResponding: responding,
                              isComplete: progress.resolvedAnswer !== null,
                            }
                          : null
                      }
                      isRunning={false}
                      canInterrupt={working && disabledReason === null}
                      isSendBusy={false}
                      sendDisabledReason={disabledReason}
                      isEnvironmentUnavailable={false}
                      isPreparingWorktree={false}
                      hasSendableContent={value.trim().length > 0}
                      onPreviousPendingQuestion={noop}
                      onInterrupt={onInterrupt}
                    />
                  </div>
                </div>
              </div>
            </div>
          </form>
        </div>
      </ComposerSurface.Host>
    </ComposerSurface.Shell>
  );
}
