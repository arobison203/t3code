import { MAX_ATTACHMENT_BYTES, type QuestionAnswer } from "@garage/protocol";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { useRef, useState, type DragEvent, type ReactNode } from "react";

import { useBotDraftStore } from "~/bots/botDraftStore";
import type { ShownQuestion } from "~/bots/botsModel";
import { useClientSettings } from "~/hooks/useSettings";
import { cn, randomUUID } from "~/lib/utils";
import { formatBytes } from "~/lib/formatBytes";
import { derivePendingUserInputProgress } from "~/pendingUserInput";
import {
  ComposerAttachButton,
  ComposerAttachInput,
  ComposerQueuedAttachmentRow,
} from "../chat/ComposerAttachmentStrip";
import { ComposerBanner } from "../chat/ComposerBanner";
import { ComposerPendingUserInputPanel } from "../chat/ComposerPendingUserInputPanel";
import { ComposerPrimaryActions } from "../chat/ComposerPrimaryActions";
import { ComposerSurface, composerMainSurfaceClassName } from "../chat/ComposerSurface";
import {
  ComposerPromptEditorTiptap as ComposerPromptEditor,
  type ComposerPromptEditorHandle,
} from "../ComposerPromptEditorTiptap";
import { splitTransferredFiles } from "../chat/workspaceFileDrop";
import { EMPTY_COMPOSER_CONTEXT_RECORDS } from "../composerContextPresentation";
import { toastManager } from "../ui/toast";
import { pendingUserInputFor, questionAnswerFor } from "./botsPresentation";

// The question card renders its text with ChatMarkdown, which takes a thread. No environment
// answers to this one, so links in it resolve to nothing T3 Code-specific.
export const BOTS_ENVIRONMENT_ID = EnvironmentId.make("garage-bots");

const noop = () => {};

interface StagedFile {
  readonly id: string;
  readonly file: File;
  /** An object URL, for images only. */
  readonly url: string | null;
}

/**
 * ChatComposer's surface, editor, attachments and primary action, without what a bot can't take:
 * mentions and slash commands. A pending question takes the composer over, as it does in a thread.
 */
export function BotComposer({
  placeholder,
  disabledReason,
  working,
  question,
  controls,
  onSend,
  onAnswer,
  onInterrupt,
  draftKey,
}: {
  /** Where the unsent text is kept across remounts, such as switching conversations. */
  draftKey: string;
  placeholder: string;
  /** Set while the composer can't send, with why. */
  disabledReason: string | null;
  working: boolean;
  question: ShownQuestion | undefined;
  /** Shown after the attach button, such as the model picker. */
  controls?: ReactNode;
  /** A rejection puts the text and files back. */
  onSend: (text: string, files: ReadonlyArray<File>) => Promise<unknown>;
  onAnswer: (card: ShownQuestion, answer: QuestionAnswer) => Promise<unknown>;
  onInterrupt: () => void;
}) {
  const gt = useGT();
  const editorRef = useRef<ComposerPromptEditorHandle>(null);
  const richText = useClientSettings((settings) => settings.composerRichTextEnabled);
  const [draft, setLocalDraft] = useState(() => {
    const value = useBotDraftStore.getState().drafts[draftKey] ?? "";
    return { value, cursor: value.length };
  });
  const setDraft = (next: { value: string; cursor: number }) => {
    setLocalDraft(next);
    useBotDraftStore.getState().setDraft(draftKey, next.value);
  };
  const [answers, setAnswers] = useState<Record<string, PendingUserInputDraftAnswer>>({});
  const [answering, setAnswering] = useState<string | null>(null);
  const [staged, setStaged] = useState<ReadonlyArray<StagedFile>>([]);
  const [dragOver, setDragOver] = useState(false);
  const attachInputRef = useRef<HTMLInputElement>(null);
  const prompt = question
    ? pendingUserInputFor(question, gt({ context: "a bot's question" })`Question`)
    : null;
  const asked = prompt?.questions[0];
  const progress = prompt ? derivePendingUserInputProgress(prompt.questions, answers, 0) : null;
  const responding = question !== undefined && answering === question.id;
  const value = progress ? progress.customAnswer : draft.value;

  const addFiles = (files: ReadonlyArray<File>) => {
    if (files.length === 0) return;
    const total = [...staged.map((entry) => entry.file), ...files].reduce(
      (sum, file) => sum + file.size,
      0,
    );
    if (total > MAX_ATTACHMENT_BYTES) {
      toastManager.add({
        type: "error",
        title: gt`Attachments can add up to ${{ size: formatBytes(MAX_ATTACHMENT_BYTES) }}`,
      });
      return;
    }
    setStaged((current) => [
      ...current,
      ...files.map((file) => ({
        id: randomUUID(),
        file,
        url: file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
      })),
    ]);
    editorRef.current?.focus();
  };
  const removeFile = (id: string) =>
    setStaged((current) =>
      current.filter((entry) => {
        if (entry.id === id && entry.url) URL.revokeObjectURL(entry.url);
        return entry.id !== id;
      }),
    );
  const canAttach = question === undefined && disabledReason === null;
  const onDrag = (event: DragEvent, entering: boolean) => {
    if (!canAttach || !event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    if (entering) event.dataTransfer.dropEffect = "copy";
    setDragOver(entering);
  };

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
    const sent = staged;
    if (!text && sent.length === 0) return;
    setDraft({ value: "", cursor: 0 });
    setStaged([]);
    onSend(
      text,
      sent.map((entry) => entry.file),
    ).then(
      () => {
        for (const entry of sent) if (entry.url) URL.revokeObjectURL(entry.url);
      },
      () => {
        // The kept draft is what the editor shows; text typed since stays.
        if (!useBotDraftStore.getState().drafts[draftKey]) {
          setDraft({ value: text, cursor: text.length });
        }
        setStaged((current) => [...sent, ...current]);
      },
    );
  };

  return (
    <ComposerSurface.Shell>
      <ComposerSurface.Host>
        <div className="relative z-10">
          <ComposerAttachInput ref={attachInputRef} onPickFiles={addFiles} />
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
                <div
                  data-chat-composer-surface="true"
                  className={cn(
                    "rounded-2xl transition-[background-color] duration-200",
                    dragOver && "bg-accent/45 ring-1 ring-inset ring-primary/70",
                  )}
                  onDragEnter={(event) => onDrag(event, true)}
                  onDragOver={(event) => onDrag(event, true)}
                  onDragLeave={(event) => {
                    const next = event.relatedTarget;
                    if (next instanceof Node && event.currentTarget.contains(next)) return;
                    setDragOver(false);
                  }}
                  onDrop={(event) => {
                    setDragOver(false);
                    if (!canAttach) return;
                    const { files } = splitTransferredFiles(event.dataTransfer);
                    if (files.length === 0) return;
                    event.preventDefault();
                    addFiles(files);
                  }}
                >
                  <div data-chat-composer-body="true" className="relative px-4 pt-3.5 pb-2 sm:pt-4">
                    {staged.length > 0 && !question ? (
                      <ComposerQueuedAttachmentRow
                        attachments={staged.map((entry) => ({
                          attachment: entry.url
                            ? {
                                type: "image",
                                id: entry.id,
                                name: entry.file.name,
                                mimeType: entry.file.type,
                                sizeBytes: entry.file.size,
                              }
                            : {
                                type: "file",
                                id: entry.id,
                                name: entry.file.name,
                                mimeType: entry.file.type || "application/octet-stream",
                                sizeBytes: entry.file.size,
                              },
                          url: entry.url,
                        }))}
                        // Both serve voice notes only, which a staged bot file never is.
                        environmentId={BOTS_ENVIRONMENT_ID}
                        onOpen={() => {}}
                        onRemove={removeFile}
                      />
                    ) : null}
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
                      onPaste={(event) => {
                        if (!canAttach) return;
                        const { files } = splitTransferredFiles(event.clipboardData);
                        if (files.length === 0) return;
                        event.preventDefault();
                        event.stopPropagation();
                        addFiles(files);
                      }}
                    />
                  </div>
                  <div
                    data-chat-composer-footer="true"
                    className="flex min-w-0 flex-nowrap items-center justify-between gap-2 overflow-visible px-2 pb-2"
                  >
                    <div className="flex min-w-0 items-center gap-1">
                      {question ? null : (
                        <ComposerAttachButton
                          onOpenPicker={() => attachInputRef.current?.click()}
                        />
                      )}
                      {controls}
                    </div>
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
                      hasSendableContent={
                        value.trim().length > 0 || (!question && staged.length > 0)
                      }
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
