import type { LegendListRef } from "@legendapp/list/react";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { createContext, use, useEffect, useRef, useState } from "react";

import {
  conversationKey,
  historyLoad,
  type ConversationRef,
  type ShownApproval,
  type ShownMessage,
  type ShownQuestion,
} from "~/bots/botsModel";
import { setShownBotConversation } from "~/bots/botsNotifications";
import { useBotsSnapshot, useBotsStore } from "~/bots/botsStore";
import { SideThreadsOpenContext } from "~/hooks/useSideThreadTrigger";
import { useTheme } from "~/hooks/useTheme";
import { observeResize } from "~/lib/observeResize";
import { ExpandedImageDialog } from "../chat/ExpandedImageDialog";
import type { ExpandedImagePreview } from "../chat/ExpandedImagePreview";
import { MessagesTimeline } from "../chat/MessagesTimeline";
import { ScrollToEndButton } from "../chat/TimelineOverlays";
import { AssistantAuthorCtx } from "../chat/timelineRowContext";
import { useTimelineFollow } from "../chat/useTimelineFollow";
import { InlineButton } from "../ui/button";
import { toastManager } from "../ui/toast";
import { BotComposer, BOTS_ENVIRONMENT_ID } from "./BotComposer";
import { BotModelPicker } from "./BotModelPicker";
import { openBotRun } from "./botRunPane";
import { LoadFailure } from "./LoadFailure";
import { approvalChoiceFor, pendingApprovalFor, timelineEntriesFor } from "./botsPresentation";

const NO_MESSAGES: ReadonlyArray<ShownMessage> = [];
const NO_APPROVALS: ReadonlyArray<ShownApproval> = [];
const NO_QUESTIONS: ReadonlyArray<ShownQuestion> = [];
const NO_TURN_DIFFS: ReadonlyArray<never> = [];
const NO_RUNS: ReadonlyArray<never> = [];
const NO_ROWS: ReadonlyArray<never> = [];
const ignore = () => {};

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

/** Whether a message is a scheduled or webhook result, which a run sent. */
const fromRun = (message: ShownMessage) =>
  message.role === "assistant" &&
  message.status === "final" &&
  (message.runSessionId !== undefined || message.source === "cron");

const RunLinksCtx = createContext<{
  readonly results: ReadonlyMap<string, ShownMessage>;
  readonly view: (message: ShownMessage) => void;
} | null>(null);

/** "View run" under a scheduled or webhook result. */
function RunLink({ messageId }: { messageId: string }) {
  const links = use(RunLinksCtx);
  const result = links?.results.get(messageId);
  if (!links || !result) return null;
  return (
    <div className="mt-1 text-xs">
      <InlineButton tone="muted" onClick={() => links.view(result)}>
        <T>View run</T>
        <ChevronRightIcon aria-hidden className="size-3" />
      </InlineButton>
    </div>
  );
}

/** A bot conversation drawn by the timeline and composer threads use. "new" starts one. */
export function BotConversationView({
  botId,
  conversationId,
  onComposerOverlay,
}: ConversationRef & {
  /** The composer's overlay, which the page's canvas keeps the details card clear of. */
  onComposerOverlay?: (overlay: HTMLElement | null) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const store = useBotsStore();
  const report = useReportFailure();
  const { resolvedTheme } = useTheme();
  const isNew = conversationId === "new";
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
    (s) => s.views[key]?.messages.findLast((message) => message.status === "final")?.id,
  );
  const loadError = useBotsSnapshot(store, (s) => s.loadErrors[historyLoad(ref)]);
  const attachmentUrls = useBotsSnapshot(store, (s) => s.attachmentUrls);
  const model = useBotsSnapshot(store, (s) => s.models[key]);
  const [starting, setStarting] = useState(false);
  const [expandedImage, setExpandedImage] = useState<ExpandedImagePreview | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the gateway for the conversation's latest page once per connection
  useEffect(() => {
    if (!connected || isNew) return;
    void store?.ensureHistory({ botId, conversationId });
    void store?.ensureModel({ botId, conversationId });
  }, [store, connected, isNew, botId, conversationId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the notifier which conversation this window shows, so its messages stay quiet while focused
  useEffect(() => {
    setShownBotConversation({ botId, conversationId });
    return () => setShownBotConversation(null);
  }, [botId, conversationId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the gateway the open conversation was read, including results that land while it is open
  useEffect(() => {
    if (connected && unread > 0) store?.markRead({ botId, conversationId }, newestShown);
  }, [store, connected, unread, newestShown, botId, conversationId]);

  const messages = view?.messages ?? NO_MESSAGES;
  const entries = timelineEntriesFor(messages, attachmentUrls, m);
  const missingImages = messages
    .flatMap((message) => message.attachments)
    .filter(
      (attachment) => attachment.mimeType.startsWith("image/") && !attachmentUrls[attachment.id],
    )
    .map((attachment) => attachment.id)
    .join("\n");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches the bytes of images the timeline shows inline
  useEffect(() => {
    if (!connected || !missingImages) return;
    for (const id of missingImages.split("\n")) {
      void store?.attachmentUrl(id).catch(() => undefined);
    }
  }, [store, connected, missingImages]);

  const download = (attachment: { readonly id: string; readonly name: string }) =>
    void store
      ?.attachmentUrl(attachment.id)
      .then((url) => {
        const link = document.createElement("a");
        link.href = url;
        link.download = attachment.name;
        link.click();
      })
      .catch(report(gt`Could not download ${{ name: attachment.name }}`));
  const failed = messages.filter((message) => message.status === "failed");
  const pendingApprovals = approvals
    .filter((card) => card.outcome === null)
    .map(pendingApprovalFor);
  const pendingQuestion = questions.find((card) => card.outcome === null);
  const working = activity?.state === "working";
  const awaiting = pendingApprovals.length > 0 ? "approval" : pendingQuestion ? "input" : null;
  const results = new Map(
    messages.filter(fromRun).map((message) => [message.id, message] as const),
  );
  const viewRun = (message: ShownMessage) => {
    const show = (sessionId: string) =>
      openBotRun(ref, {
        sessionId,
        title:
          message.job?.name ?? (message.source === "cron" ? gt`Scheduled run` : gt`Webhook run`),
      });
    if (message.runSessionId) return show(message.runSessionId);
    // A result from before the gateway kept run ids: it finds the job's run by time.
    void store
      ?.runForMessage(ref, message.id)
      .then((sessionId) => {
        if (sessionId) return show(sessionId);
        toastManager.add({ type: "info", title: gt`Hermes has no run for this message.` });
      })
      .catch(report(gt`Could not find the run`));
  };
  const author = { name: botName, footer: RunLink };
  const runLinks = { results, view: viewRun };
  const threadKey = `bot-${botId}-${conversationId}`.replaceAll(":", "-");
  const listRef = useRef<LegendListRef | null>(null);
  const [composerInset, setComposerInset] = useState(0);
  const follow = useTimelineFollow({
    legendListRef: listRef,
    composerTimelineInset: composerInset,
    routeThreadKey: threadKey,
    activeThreadKey: threadKey,
    isServerThread: false,
    detailLoaded: false,
    conversationRows: NO_ROWS,
    workRows: NO_ROWS,
    threadStatus: "live",
    activeActivityRun: null,
    activeRunningTurnId: null,
    timelineEntries: entries,
    timelineAnchorMessageId: null,
    setTimelineAnchor: ignore,
  });

  const send = (text: string, files: ReadonlyArray<File>) => {
    if (!store) return Promise.resolve();
    follow.scrollToEnd(true);
    if (!isNew) {
      return store.send(ref, text, files).catch((error: unknown) => {
        report(gt`Could not read the attachments`)(error);
        throw error;
      });
    }
    setStarting(true);
    return store
      .startConversation(botId, text, files)
      .then((id) =>
        navigate({
          to: "/bots/$botId/$conversationId",
          params: { botId, conversationId: id },
          replace: true,
        }),
      )
      .catch((error: unknown) => {
        report(gt`Could not start the conversation`)(error);
        throw error;
      })
      .finally(() => setStarting(false));
  };

  const footer =
    loadError || failed.length > 0 ? (
      <div className="chat-content-lane flex flex-col gap-2 pb-4">
        {loadError ? (
          <LoadFailure message={loadError} onRetry={() => void store?.ensureHistory(ref)} />
        ) : null}
        {failed.map((message) => (
          <span
            key={message.clientMessageId ?? message.id}
            className="flex items-center justify-end gap-1.5 text-destructive-foreground text-xs"
          >
            <T>A message was not sent.</T>
            <InlineButton
              tone="muted"
              onClick={() => store?.retrySend(ref, message.clientMessageId ?? "")}
            >
              <T>Retry</T>
            </InlineButton>
          </span>
        ))}
      </div>
    ) : null;

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="relative flex min-h-0 flex-1 flex-col bg-background">
        <SideThreadsOpenContext value={false}>
          <AssistantAuthorCtx value={author}>
            <RunLinksCtx value={runLinks}>
              <MessagesTimeline
                listRef={listRef}
                timelineEntries={entries}
                pendingApprovals={pendingApprovals}
                canOperateThread={connected}
                onRespondToApproval={async (requestId, decision) => {
                  const choice = approvalChoiceFor(decision);
                  if (!choice || !store) return;
                  await store
                    .respondToApproval(ref, requestId, choice)
                    .catch(report(gt`Could not answer the approval`));
                }}
                isWorking={working}
                awaitingUser={awaiting}
                activeTurnStartedAt={activity?.since ?? null}
                providerStartingLabel={working ? (activity.status ?? null) : null}
                latestRun={null}
                turnDiffSummaries={NO_TURN_DIFFS}
                runs={NO_RUNS}
                routeThreadKey={threadKey}
                onOpenThread={ignore}
                supportsConversationRollback={false}
                onRevertToTurnCount={ignore}
                isRevertingCheckpoint={false}
                onImageExpand={setExpandedImage}
                onFileOpen={download}
                onFileDownload={download}
                activeThreadEnvironmentId={BOTS_ENVIRONMENT_ID}
                markdownCwd={undefined}
                resolvedTheme={resolvedTheme}
                timestampFormat="locale"
                workspaceRoot={undefined}
                anchorMessageId={null}
                onAnchorReady={ignore}
                onAnchorSizeChanged={ignore}
                contentInsetEndAdjustment={composerInset}
                emptyPlaceholderInset={composerInset}
                hideEmptyPlaceholder={!isNew}
                liveFollowEnabled={follow.timelineLiveFollowEnabled}
                onIsAtEndChange={follow.onIsAtEndChangeStable}
                onViewportAttach={follow.attachTimelineViewport}
                onFooterGrow={follow.onTimelineFooterGrowStable}
                footer={footer}
                historyControls={
                  view?.olderCursor
                    ? {
                        hasMoreHistory: true,
                        loading: view.loading === "older",
                        error: null,
                        onLoadEarlier: () => void store?.loadOlder(ref),
                      }
                    : undefined
                }
              />
            </RunLinksCtx>
          </AssistantAuthorCtx>
        </SideThreadsOpenContext>
        {follow.showScrollToBottom ? (
          <ScrollToEndButton
            summary={null}
            bottom={composerInset + 4}
            onScrollToEnd={() => follow.scrollToEnd(true)}
          />
        ) : null}
      </div>
      <div
        ref={(overlay) => {
          follow.attachComposerOverlay(overlay);
          onComposerOverlay?.(overlay);
          if (!overlay) return;
          const measure = () => setComposerInset(Math.ceil(overlay.getBoundingClientRect().height));
          measure();
          const stop = observeResize(overlay, measure);
          return () => {
            stop();
            follow.attachComposerOverlay(null);
            onComposerOverlay?.(null);
          };
        }}
        data-chat-composer-overlay="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20 pt-1.5 sm:pt-2"
      >
        <div className="chat-composer-lane w-full">
          <div
            data-chat-composer-stack="true"
            className="group/composer-stack pointer-events-auto relative z-10 mx-auto w-full max-w-(--chat-content-max-width)"
          >
            <BotComposer
              key={key}
              draftKey={key}
              placeholder={gt`Message ${{ botName }}`}
              disabledReason={
                !connected || !store
                  ? gt`Not connected to the gateway`
                  : starting
                    ? gt`Starting the conversation`
                    : null
              }
              working={working}
              question={pendingQuestion}
              controls={
                isNew ? null : (
                  <BotModelPicker
                    model={model}
                    disabledReason={
                      !connected
                        ? gt`Not connected to the gateway`
                        : working
                          ? gt`The model can change once the reply finishes`
                          : null
                    }
                    onChange={(next) =>
                      void store?.setModel(ref, next).catch(report(gt`Could not switch the model`))
                    }
                  />
                )
              }
              onSend={send}
              onAnswer={(card, answer) =>
                store
                  ? store
                      .answerQuestion(ref, card.id, answer)
                      .catch(report(gt`Could not answer the question`))
                  : Promise.resolve()
              }
              onInterrupt={() =>
                void store?.cancelTurn(ref).catch(report(gt`Could not stop the bot`))
              }
            />
            <div
              aria-hidden
              className="h-[calc(env(safe-area-inset-bottom)+1rem)] sm:h-[calc(env(safe-area-inset-bottom)+1.25rem)]"
            />
          </div>
        </div>
      </div>
      {expandedImage ? (
        <ExpandedImageDialog preview={expandedImage} onClose={() => setExpandedImage(null)} />
      ) : null}
    </div>
  );
}
