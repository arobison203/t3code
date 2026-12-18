import { useAtomValue } from "@effect/atom-react";
import type { ReactNode, Ref } from "react";

import type { ConversationRef } from "~/bots/botsModel";
import type { BotsStore } from "~/bots/botsStore";
import { isElectron } from "~/env";
import { usePreviewPanelInlineSize } from "~/hooks/usePreviewPanelInlineSize";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { usePanelAnimationSettings, usePanelPresence } from "~/panelAnimations";
import {
  selectThreadRightPanelState,
  useRightPanelStore,
  type RightPanelSurface,
} from "~/rightPanelStore";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { RightPanelSheet } from "../RightPanelSheet";
import { RightPanelTabs, type RightPanelTabsHandle } from "../RightPanelTabs";
import { ScrollArea } from "../ui/scroll-area";
import { botThreadRef } from "./botRunPane";
import { RunTranscript } from "./BotRuns";

const NO_PENDING_SURFACES = new Set<string>();
const NO_PREVIEW_SESSIONS = {};
const NO_DESKTOP_STATE = {};
const NO_TERMINAL_LABELS = new Map<string, string>();

export function getBotPageShortcutContext() {
  return {
    terminalFocus: isTerminalFocused(),
    terminalOpen: false,
    previewFocus: false,
    previewOpen: false,
    modelPickerOpen: false,
    isWeb: !isElectron,
    isDesktop: isElectron,
  };
}

/**
 * A conversation's right panel state. It stays present while it animates closed, so the page's
 * titlebar controls stay with it, as a thread's do.
 */
export function useBotRunPanel(conversation: ConversationRef) {
  const threadRef = botThreadRef(conversation);
  const panel = useRightPanelStore((s) => selectThreadRightPanelState(s.byThreadKey, threadRef));
  const selected = panel.surfaces.find((surface) => surface.id === panel.activeSurfaceId);
  const selectedRun = selected?.kind === "bot-run" ? selected : null;
  const { active: animated, durationMs } = usePanelAnimationSettings();
  const presence = usePanelPresence(
    panel.isOpen && selectedRun !== null,
    { run: selectedRun, surfaces: panel.surfaces },
    animated,
    threadRef.threadId,
    durationMs,
  );
  return {
    threadRef,
    open: panel.isOpen,
    /** A run tab is there to show, so the panel toggle has something to open. */
    available: selectedRun !== null,
    present: presence.present && presence.value?.run != null,
    run: presence.value?.run ?? null,
    surfaces: presence.value?.surfaces ?? panel.surfaces,
    animationDurationMs: animated ? durationMs : 0,
  };
}

export type BotRunPanel = ReturnType<typeof useBotRunPanel>;

/**
 * A bot conversation's right panel: T3's own tabbed panel, holding the runs opened from the
 * conversation as tabs.
 */
export function BotRunPane({
  ref,
  store,
  conversation,
  panel,
  sheet,
  maximized,
  workspaceLayoutElement,
  layoutControls,
}: {
  ref: Ref<RightPanelTabsHandle>;
  store: BotsStore | null;
  conversation: ConversationRef;
  panel: BotRunPanel;
  sheet: boolean;
  maximized: boolean;
  workspaceLayoutElement: HTMLElement | null;
  /** The page's panel toggles, which the sheet carries in its tab bar. */
  layoutControls: ReactNode;
}) {
  const { threadRef, run } = panel;
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const inlineSize = usePreviewPanelInlineSize({
    container: workspaceLayoutElement,
    widthStorageKey: "garage:bot-run-panel-width",
  });
  if (!panel.present || run === null) return null;

  const closeSurfaces = (surfaces: readonly RightPanelSurface[]) =>
    useRightPanelStore.getState().closeSurfaces(
      threadRef,
      surfaces.map((surface) => surface.id),
    );
  const tabs = (
    <RightPanelTabs
      ref={ref}
      mode={sheet ? "sheet" : "inline"}
      open={panel.open}
      {...(sheet ? { layoutControls } : { maximized })}
      keybindings={keybindings}
      getShortcutContext={getBotPageShortcutContext}
      inlineSize={inlineSize}
      surfaces={panel.surfaces}
      environmentId={threadRef.environmentId}
      activeSurfaceId={run.id}
      pendingSurfaceIds={NO_PENDING_SURFACES}
      previewSessions={NO_PREVIEW_SESSIONS}
      desktopByTabId={NO_DESKTOP_STATE}
      terminalLabelsById={NO_TERMINAL_LABELS}
      onActivate={(surface) => useRightPanelStore.getState().activateSurface(threadRef, surface.id)}
      onCloseSurface={(surface) => closeSurfaces([surface])}
      onCloseSelectedSurfaces={closeSurfaces}
      onCloseOtherSurfaces={(surface) =>
        useRightPanelStore.getState().closeOtherSurfaces(threadRef, surface.id)
      }
      onCloseSurfacesToRight={(surface) =>
        useRightPanelStore.getState().closeSurfacesToRight(threadRef, surface.id)
      }
      onCloseAllSurfaces={() => useRightPanelStore.getState().closeAllSurfaces(threadRef)}
      onMoveSurfaces={(surfaceIds, targetId) =>
        useRightPanelStore.getState().moveSurfaces(threadRef, surfaceIds, targetId)
      }
      onCopyFilePath={() => undefined}
      onAddBrowser={() => undefined}
      onAddBrowserInProfile={() => undefined}
      onAddTerminal={() => undefined}
      onAddDiff={() => undefined}
      onAddFiles={() => undefined}
      onAddPullRequest={() => undefined}
      onAddPullRequests={() => undefined}
      onAddDevice={() => undefined}
      browserAvailable={false}
      terminalAvailable={false}
      diffAvailable={false}
      filesAvailable={false}
      pullRequestAvailable={false}
      pullRequestsAvailable={false}
      deviceAvailable={false}
    >
      <ScrollArea className="min-h-0 flex-1">
        <RunTranscript
          key={run.id}
          store={store}
          botId={conversation.botId}
          sessionId={run.sessionId}
        />
      </ScrollArea>
    </RightPanelTabs>
  );
  if (!sheet) return tabs;
  return (
    <RightPanelSheet
      animationDurationMs={panel.animationDurationMs}
      open={panel.open}
      onClose={() => useRightPanelStore.getState().close(threadRef)}
    >
      {tabs}
    </RightPanelSheet>
  );
}
