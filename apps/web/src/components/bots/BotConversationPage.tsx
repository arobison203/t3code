import type { Conversation } from "@garage/protocol";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { BotIcon, ChevronDownIcon, SquarePenIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useStore } from "zustand";

import { conversationKey } from "~/bots/botsModel";
import { useAtomValue } from "@effect/atom-react";
import { useBotsConnectionSettings } from "~/bots/botsSettings";
import { useBotsSnapshot, useBotsStore } from "~/bots/botsStore";
import { isElectron } from "~/env";
import { useRightPanelSheetLayout } from "~/hooks/useRightPanelSheetLayout";
import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { resolveShortcutCommand, shortcutLabelForCommand } from "~/keybindings";
import { selectThreadPanelOpen, useRightPanelStore } from "~/rightPanelStore";
import { isRightPanelShortcutBlockedByContextMenu } from "~/shortcuts/rightPanelShortcuts";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { textDirection } from "~/textDirection";
import {
  createChatCanvasStore,
  resolveChatCanvasModel,
  selectCanvasMeasurements,
} from "../chat/canvasStore";
import { ChatCanvas } from "../chat/ChatCanvas";
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from "../chat/composerFocusRedirect";
import {
  PanelLayoutControls,
  ThreadPanelHeaderControl,
  WorkspaceTitlebarControls,
  type PanelLayoutControlsProps,
} from "../chat/PanelLayoutControls";
import { ThreadDetailsCard } from "../chat/ThreadDetailsCard";
import { PageEmptyState } from "../PageEmptyState";
import { Button } from "../ui/button";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { PopoverCreateHandle } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarInset } from "../ui/sidebar";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { BotPresenceAvatar } from "./BotAvatar";
import { BotConversationMenu } from "./BotConversationMenu";
import { BotConversationView } from "./BotConversationView";
import { BotDetailsCard } from "./BotDetailsCard";
import { botThreadRef } from "./botRunPane";
import { BotRunPane, getBotPageShortcutContext, useBotRunPanel } from "./BotRunPane";
import type { RightPanelTabsHandle } from "../RightPanelTabs";
import { BotsSettingsMenu } from "./BotsSettingsMenu";
import { useOpenBotConversation } from "./useOpenBotConversation";

const NO_CONVERSATIONS: ReadonlyArray<Conversation> = [];

/** `conversationId` "new" is a conversation the first message will create. */
export function BotConversationPage({
  botId,
  conversationId,
}: {
  botId: string;
  conversationId: string;
}) {
  const gt = useGT();
  const [settings] = useBotsConnectionSettings();
  const store = useBotsStore();
  const open = useOpenBotConversation();
  const navigate = useNavigate();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- leaves the page when its bot is deleted, here or on another device
  useEffect(
    () =>
      store?.onBotDeleted((deleted) => {
        if (deleted === botId) void navigate({ to: "/", replace: true });
      }),
    [store, botId, navigate],
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves to the bot's newest conversation when this one is deleted, here or on another device
  useEffect(
    () =>
      store?.onConversationDeleted((deleted) => {
        if (deleted.botId !== botId || deleted.conversationId !== conversationId) return;
        const newest = store.getSnapshot().conversations[botId]?.[0]?.id ?? "new";
        void navigate({
          to: "/bots/$botId/$conversationId",
          params: { botId, conversationId: newest },
          replace: true,
        });
      }),
    [store, botId, conversationId, navigate],
  );
  const connected = useBotsSnapshot(store, (s) => s.connection.status === "open");
  const isNew = conversationId === "new";
  const ref = { botId, conversationId };
  const key = conversationKey(ref);
  const threadRef = botThreadRef(ref);
  const model = useBotsSnapshot(store, (s) => s.models[key]);
  const context = useBotsSnapshot(store, (s) => s.contexts[key]);
  const bot = useBotsSnapshot(store, (s) => s.bots?.find((b) => b.id === botId));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the gateway for the context figures once per connection; turns send them after that
  useEffect(() => {
    if (connected && !isNew)
      void store?.loadContext({ botId, conversationId }).catch(() => undefined);
  }, [store, connected, isNew, botId, conversationId]);

  // The details card and the right panel, as a thread's are, kept per conversation.
  const [canvasStore] = useState(createChatCanvasStore);
  const [detailsHandle] = useState(PopoverCreateHandle);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const [layoutElement, setLayoutElement] = useState<HTMLDivElement | null>(null);
  const [composerOverlay, setComposerOverlay] = useState<HTMLElement | null>(null);
  const sheet = useRightPanelSheetLayout();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const panel = useBotRunPanel(ref);
  const paneOpen = settings !== null && panel.open && panel.available;
  const paneInline = paneOpen && !sheet;
  // Controls sit over the inline panel's tab bar while it is on screen, closing included.
  const controlsAtRoot = settings !== null && panel.present && !sheet;
  const controlsInSheet = settings !== null && panel.present && sheet && panel.open;
  const [maximizedState, setMaximized] = useState(false);
  const maximized = paneInline && maximizedState;
  if (!paneInline && maximizedState) setMaximized(false);
  const tabsRef = useRef<RightPanelTabsHandle>(null);
  const detailsInlineOpen = useRightPanelStore((s) =>
    selectThreadPanelOpen(s.threadPanelVisibilityByThreadKey, threadRef, "inline"),
  );
  const detailsPresentation = useStore(
    canvasStore,
    (s) =>
      resolveChatCanvasModel({
        measurements: selectCanvasMeasurements(s, paneInline),
        detailsCardMeasurement: s.detailsCardMeasurement,
        threadRef,
        preview: null,
        detailsCardInlineOpen: detailsInlineOpen,
      }).detailsCardMode,
  );
  const detailsOpen = useRightPanelStore((s) =>
    selectThreadPanelOpen(s.threadPanelVisibilityByThreadKey, threadRef, detailsPresentation),
  );
  const toggleThreadPanel = () =>
    useRightPanelStore.getState().toggleThreadPanel(threadRef, detailsPresentation);
  const toggleRightPanel = () => {
    if (paneOpen || panel.available) useRightPanelStore.getState().toggleVisibility(threadRef);
  };
  const toggleMaximized = () => {
    if (paneInline) setMaximized((value) => !value);
  };
  const controlProps = {
    showTerminalControl: false,
    terminalAvailable: false,
    terminalOpen: false,
    terminalShortcutLabel: null,
    threadPanelOpen: detailsOpen,
    threadPanelPresentation: detailsPresentation,
    threadPanelPopoverHandle: detailsHandle,
    threadPanelShortcutLabel: shortcutLabelForCommand(keybindings, "threadPanel.toggle"),
    onToggleThreadPanel: toggleThreadPanel,
    rightPanelAvailable: panel.available,
    rightPanelOpen: paneOpen,
    rightPanelShortcutLabel: shortcutLabelForCommand(keybindings, "rightPanel.toggle"),
    onToggleTerminal: () => undefined,
    onToggleRightPanel: toggleRightPanel,
  } satisfies PanelLayoutControlsProps;
  const layoutControls = (
    <PanelLayoutControls {...controlProps} showThreadPanelControl={settings !== null} />
  );

  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || isCommandPaletteOpen() || settings === null) return;
    const command = resolveShortcutCommand(event, keybindings, {
      context: getBotPageShortcutContext(),
    });
    if (isRightPanelShortcutBlockedByContextMenu(command)) return;
    if (
      (command === "rightPanel.close" || command === "rightPanel.toggle") &&
      document.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) !== null
    )
      return;
    const run =
      command === "rightPanel.close"
        ? paneOpen
          ? () => {
              if (tabsRef.current?.closeSelectedTabs()) return;
              const active = panel.run;
              if (active) useRightPanelStore.getState().closeSurfaces(threadRef, [active.id]);
            }
          : null
        : command === "rightPanel.toggle"
          ? panel.available || paneOpen
            ? toggleRightPanel
            : null
          : command === "rightPanel.toggleMaximized"
            ? paneInline
              ? toggleMaximized
              : null
            : command === "threadPanel.toggle"
              ? toggleThreadPanel
              : null;
    if (run === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) run();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- document keydown listener for the panel shortcuts, as the Pull Requests page has
  useEffect(() => {
    document.addEventListener("keydown", onShortcut);
    return () => document.removeEventListener("keydown", onShortcut);
  }, []);
  const botName = bot?.name ?? botId;
  const conversations = useBotsSnapshot(store, (s) => s.conversations[botId]) ?? NO_CONVERSATIONS;
  const current = conversations.find((c) => c.id === conversationId);
  const title = isNew ? gt`New conversation` : current?.title || gt`Untitled`;
  const startNew = () => open(botId, "new");
  const titleHeading = (
    <h2 className="min-w-0" dir={textDirection(title)}>
      <WorkspaceBreadcrumbText>{title}</WorkspaceBreadcrumbText>
    </h2>
  );

  return (
    <SidebarInset
      {...workspaceAreaProps("conversation", 1, gt`Conversation`)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div
        ref={setLayoutElement}
        className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background"
      >
        {controlsAtRoot ? (
          <WorkspaceTitlebarControls
            showMaximizeControl
            rightPanelOpen={paneOpen}
            animationsActive={panel.animationDurationMs > 0}
            maximized={maximized}
            onToggleMaximized={toggleMaximized}
            maximizeShortcutLabel={shortcutLabelForCommand(
              keybindings,
              "rightPanel.toggleMaximized",
            )}
          >
            <PanelLayoutControls {...controlProps} showThreadPanelControl={!paneInline} />
          </WorkspaceTitlebarControls>
        ) : null}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
          <div ref={headerRef} className="shrink-0">
            <WorkspacePageHeader
              electron={isElectron}
              // Leaves room for the details toggle that stays on the header while the panel is open.
              className={cn("relative bg-background", paneInline && "pr-13")}
            >
              <WorkspaceBreadcrumb ariaLabel={gt`Conversation breadcrumb`} className="flex-1">
                <WorkspaceBreadcrumbItem className="shrink">
                  <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 text-muted-foreground">
                    <BotPresenceAvatar
                      bot={bot ?? { id: botId, name: botName }}
                      className="size-4 text-2xs"
                      dotClassName="size-1.5 ring-1 ring-background"
                    />
                    <WorkspaceBreadcrumbText>{botName}</WorkspaceBreadcrumbText>
                  </span>
                </WorkspaceBreadcrumbItem>
                <WorkspaceBreadcrumbSeparator>
                  <WorkspaceBreadcrumbText>/</WorkspaceBreadcrumbText>
                </WorkspaceBreadcrumbSeparator>
                <WorkspaceBreadcrumbItem current className="min-w-10 flex-1">
                  {conversations.length > 1 || (isNew && conversations.length > 0) ? (
                    <Menu>
                      <MenuTrigger
                        render={
                          <button
                            type="button"
                            aria-label={gt`Switch conversation, ${{ title }}`}
                            className="group/thread-title inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1 rounded-sm text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                          />
                        }
                      >
                        {titleHeading}
                        <ChevronDownIcon
                          aria-hidden
                          className="size-3.5 shrink-0 text-muted-foreground"
                        />
                      </MenuTrigger>
                      <MenuPopup align="start" className="max-w-80">
                        <MenuRadioGroup
                          value={conversationId}
                          onValueChange={(id: string) => open(botId, id)}
                        >
                          {conversations.map((conversation) => (
                            <MenuRadioItem
                              key={conversation.id}
                              value={conversation.id}
                              closeOnClick
                            >
                              <span className="flex min-w-0 flex-1 items-center gap-2">
                                <span className="min-w-0 flex-1 truncate">
                                  {conversation.title || gt`Untitled`}
                                </span>
                                {conversation.unreadCount > 0 ? (
                                  <span
                                    aria-label={gt`Unread`}
                                    className="size-1.5 shrink-0 rounded-full bg-primary"
                                  />
                                ) : null}
                              </span>
                            </MenuRadioItem>
                          ))}
                        </MenuRadioGroup>
                        <MenuSeparator />
                        <MenuItem onClick={startNew}>
                          <SquarePenIcon />
                          <T>New conversation</T>
                        </MenuItem>
                      </MenuPopup>
                    </Menu>
                  ) : (
                    titleHeading
                  )}
                </WorkspaceBreadcrumbItem>
              </WorkspaceBreadcrumb>
              <SharedTooltipTrigger
                label={
                  <T>
                    New conversation with <Var>{botName}</Var>
                  </T>
                }
                render={
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt`New conversation with ${{ botName }}`}
                    onClick={startNew}
                  >
                    <SquarePenIcon />
                  </Button>
                }
              />
              {store && settings && !isNew ? (
                <BotConversationMenu
                  store={store}
                  conversation={{ botId, conversationId }}
                  title={title}
                  // Unknown until the list loads; an older gateway doesn't say, and refuses home itself.
                  home={current === undefined || current.home === true}
                  connected={connected}
                />
              ) : null}
              <BotsSettingsMenu variant="ghost" />
              {paneInline ? <ThreadPanelHeaderControl {...controlProps} /> : null}
              {controlsAtRoot || controlsInSheet ? null : (
                <div
                  className="flex items-center [-webkit-app-region:no-drag]"
                  data-workspace-titlebar-controls
                >
                  {layoutControls}
                </div>
              )}
            </WorkspacePageHeader>
          </div>
          {settings ? (
            <ChatCanvas
              store={canvasStore}
              rightPanelOpen={paneInline}
              threadRef={threadRef}
              preview={null}
              composerOverlayElement={composerOverlay}
            >
              <BotConversationView
                key={`${botId}/${conversationId}`}
                botId={botId}
                conversationId={conversationId}
                onComposerOverlay={setComposerOverlay}
              />
              <ThreadDetailsCard
                threadRef={threadRef}
                anchor={headerRef}
                handle={detailsHandle}
                contentKey={key}
              >
                {(density) => (
                  <BotDetailsCard
                    store={store}
                    conversation={ref}
                    bot={bot ?? { id: botId, name: botName, avatar: null }}
                    model={model}
                    context={context}
                    density={density}
                  />
                )}
              </ThreadDetailsCard>
            </ChatCanvas>
          ) : (
            <div className="flex min-h-0 flex-1 items-center justify-center px-5">
              <PageEmptyState
                icon={<BotIcon />}
                title={<T>Connect your bots</T>}
                description={<T>Enter the gateway address and this device's token first.</T>}
              />
            </div>
          )}
        </div>
        {settings ? (
          <BotRunPane
            ref={tabsRef}
            store={store}
            conversation={ref}
            panel={panel}
            sheet={sheet}
            maximized={maximized}
            workspaceLayoutElement={layoutElement}
            layoutControls={layoutControls}
          />
        ) : null}
      </div>
    </SidebarInset>
  );
}
