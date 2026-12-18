import type { Conversation } from "@garage/protocol";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { BotIcon, ChevronDownIcon, SquarePenIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand";

import { conversationKey } from "~/bots/botsModel";
import { useBotsConnectionSettings } from "~/bots/botsSettings";
import { useBotsSnapshot, useBotsStore } from "~/bots/botsStore";
import { isElectron } from "~/env";
import { useRightPanelSheetLayout } from "~/hooks/useRightPanelSheetLayout";
import {
  selectThreadPanelOpen,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "~/rightPanelStore";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { textDirection } from "~/textDirection";
import {
  createChatCanvasStore,
  resolveChatCanvasModel,
  selectCanvasMeasurements,
} from "../chat/canvasStore";
import { ChatCanvas } from "../chat/ChatCanvas";
import { PanelLayoutControls } from "../chat/PanelLayoutControls";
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
import { BotRunPane } from "./BotRunPane";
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

  // The details card and the run pane, as a thread's are, kept per conversation.
  const [canvasStore] = useState(createChatCanvasStore);
  const [detailsHandle] = useState(PopoverCreateHandle);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const [layoutElement, setLayoutElement] = useState<HTMLDivElement | null>(null);
  const [composerOverlay, setComposerOverlay] = useState<HTMLElement | null>(null);
  const sheet = useRightPanelSheetLayout();
  const paneOpen = useRightPanelStore(
    (s) => selectThreadRightPanelState(s.byThreadKey, threadRef).isOpen,
  );
  const paneInline = settings !== null && paneOpen && !sheet;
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
  const layoutControls = (
    <PanelLayoutControls
      // The card can't sit beside the chat while the pane takes the room, as in threads.
      showThreadPanelControl={settings !== null && !paneInline}
      showTerminalControl={false}
      terminalAvailable={false}
      terminalOpen={false}
      terminalShortcutLabel={null}
      threadPanelOpen={detailsOpen}
      threadPanelPresentation={detailsPresentation}
      threadPanelPopoverHandle={detailsHandle}
      threadPanelShortcutLabel={null}
      onToggleThreadPanel={() =>
        useRightPanelStore.getState().toggleThreadPanel(threadRef, detailsPresentation)
      }
      rightPanelAvailable={settings !== null}
      rightPanelOpen={paneOpen}
      rightPanelShortcutLabel={null}
      onToggleTerminal={() => undefined}
      onToggleRightPanel={() => useRightPanelStore.getState().toggleVisibility(threadRef)}
    />
  );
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
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
          <div ref={headerRef} className="shrink-0">
            <WorkspacePageHeader electron={isElectron} className="relative bg-background">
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
              {paneInline ? null : (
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
            store={store}
            conversation={ref}
            sheet={sheet}
            workspaceLayoutElement={layoutElement}
            layoutControls={layoutControls}
          />
        ) : null}
      </div>
    </SidebarInset>
  );
}
