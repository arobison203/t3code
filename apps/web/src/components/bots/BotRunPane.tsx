import { T, useGT, useMessages } from "gt-react";
import { ArrowLeftIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";

import { conversationKey, type ConversationRef } from "~/bots/botsModel";
import type { BotsStore } from "~/bots/botsStore";
import { usePreviewPanelInlineSize } from "~/hooks/usePreviewPanelInlineSize";
import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { usePanelAnimationSettings } from "~/panelAnimations";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import { formatRelativeTimeLabel } from "~/timestampFormat";
import { PreviewPanelShell } from "../preview/PreviewPanelShell";
import { RightPanelSheet } from "../RightPanelSheet";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { botThreadRef, openBotRun, useBotRunPaneStore, type ShownRun } from "./botRunPane";
import { RunList, RunTranscript, useBotActivity, useNow } from "./BotRuns";

const RUNS_LISTED = 30;

/**
 * A bot conversation's right pane: a run's transcript, or the bot's runs to pick one from.
 * It opens and closes per conversation, as a thread's right panel does.
 */
export function BotRunPane({
  store,
  conversation,
  sheet,
  workspaceLayoutElement,
  layoutControls,
}: {
  store: BotsStore | null;
  conversation: ConversationRef;
  sheet: boolean;
  workspaceLayoutElement: HTMLElement | null;
  /** The page's panel toggles, which move into the pane's bar while it is open beside the chat. */
  layoutControls: ReactNode;
}) {
  const gt = useGT();
  const threadRef = botThreadRef(conversation);
  const open = useRightPanelStore(
    (s) => selectThreadRightPanelState(s.byThreadKey, threadRef).isOpen,
  );
  const { active: animated, durationMs } = usePanelAnimationSettings();
  const inlineSize = usePreviewPanelInlineSize({
    container: workspaceLayoutElement,
    widthStorageKey: `garage:run-pane-width:${conversationKey(conversation)}`,
  });
  const close = () => useRightPanelStore.getState().close(threadRef);
  const body = open ? (
    <BotRunPaneBody
      store={store}
      conversation={conversation}
      trailing={
        sheet ? (
          <Button size="icon-xs" variant="ghost" onClick={close} aria-label={gt`Close`}>
            <XIcon />
          </Button>
        ) : (
          layoutControls
        )
      }
      ownsTitleBar={!sheet}
    />
  ) : null;
  if (!sheet) {
    return (
      <PreviewPanelShell
        workspaceArea
        mode="inline"
        open={open}
        inlineSize={inlineSize}
        workspaceFocusKey={`panel:${conversationKey(conversation)}`}
      >
        {body}
      </PreviewPanelShell>
    );
  }
  return (
    <RightPanelSheet animationDurationMs={animated ? durationMs : 0} open={open} onClose={close}>
      <PreviewPanelShell mode="sheet" inlineSize={inlineSize}>
        {body}
      </PreviewPanelShell>
    </RightPanelSheet>
  );
}

function BotRunPaneBody({
  store,
  conversation,
  trailing,
  ownsTitleBar,
}: {
  store: BotsStore | null;
  conversation: ConversationRef;
  trailing: ReactNode;
  ownsTitleBar: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const now = useNow();
  const run = useBotRunPaneStore((s) => s.shown[conversationKey(conversation)]);
  const back = () => useBotRunPaneStore.getState().setShown(conversation, null);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        className={cn(
          "flex h-(--workspace-topbar-height) min-h-(--workspace-topbar-height) shrink-0 items-center gap-1.5 border-border/65 border-b ps-2 pe-3",
          ownsTitleBar && isElectron && "drag-region wco:pe-(--workspace-native-controls-inset)",
        )}
      >
        {run ? (
          <SharedTooltipTrigger
            label={<T>All runs</T>}
            render={
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={gt`All runs`}
                onClick={back}
                className="[-webkit-app-region:no-drag]"
              >
                <ArrowLeftIcon />
              </Button>
            }
          />
        ) : null}
        <h2 className="flex min-w-0 flex-1 items-baseline gap-2 ps-1 text-sm">
          <span className="min-w-0 truncate font-medium">{run ? run.name : <T>Runs</T>}</span>
          {run?.startedAt ? (
            <span className="shrink-0 text-muted-foreground text-xs">
              {formatRelativeTimeLabel(run.startedAt, now, m)}
            </span>
          ) : null}
        </h2>
        <div className="flex items-center [-webkit-app-region:no-drag]">{trailing}</div>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        {run ? (
          <RunTranscript store={store} botId={conversation.botId} sessionId={run.sessionId} />
        ) : (
          <AllRuns store={store} conversation={conversation} />
        )}
      </ScrollArea>
    </div>
  );
}

function AllRuns({
  store,
  conversation,
}: {
  store: BotsStore | null;
  conversation: ConversationRef;
}) {
  const activity = useBotActivity(store, conversation.botId, RUNS_LISTED);
  if (activity.error !== null) {
    return <p className="px-4 py-3 text-destructive-foreground text-sm">{activity.error}</p>;
  }
  if (activity.data === null) {
    return (
      <p className="px-4 py-3 text-muted-foreground text-sm">
        <T>Loading…</T>
      </p>
    );
  }
  if (activity.data.runs.length === 0) {
    return (
      <p className="px-4 py-3 text-muted-foreground text-sm">
        <T>This bot hasn't run on its own yet.</T>
      </p>
    );
  }
  return (
    <div className="p-2">
      <RunList
        runs={activity.data.runs}
        onOpen={(run: ShownRun) => openBotRun(conversation, run)}
      />
    </div>
  );
}
