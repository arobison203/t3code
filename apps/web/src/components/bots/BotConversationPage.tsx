import type { Conversation } from "@garage/protocol";
import { T, useGT, Var } from "gt-react";
import { BotIcon, ChevronDownIcon, SettingsIcon, SquarePenIcon } from "lucide-react";
import { useState } from "react";

import { useBotsConnectionSettings } from "~/bots/botsSettings";
import { useBotsSnapshot, useBotsStore } from "~/bots/botsStore";
import { isElectron } from "~/env";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { textDirection } from "~/textDirection";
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
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarInset } from "../ui/sidebar";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { BotAvatar } from "./BotAvatar";
import { BotConversationView } from "./BotConversationView";
import { BotsConnectionDialog } from "./BotsConnectionDialog";
import { useOpenBotConversation } from "./SidebarBotsBlock";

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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const isNew = conversationId === "new";
  const bot = useBotsSnapshot(store, (s) => s.bots?.find((b) => b.id === botId));
  const botName = bot?.name ?? botId;
  const conversations = useBotsSnapshot(store, (s) => s.conversations[botId]) ?? NO_CONVERSATIONS;
  const title = isNew
    ? gt`New conversation`
    : conversations.find((c) => c.id === conversationId)?.title || gt`Untitled`;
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
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel={gt`Conversation breadcrumb`} className="flex-1">
            <WorkspaceBreadcrumbItem className="shrink">
              <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 text-muted-foreground">
                <BotAvatar bot={bot ?? { id: botId, name: botName }} className="size-4 text-2xs" />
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
                        <MenuRadioItem key={conversation.id} value={conversation.id} closeOnClick>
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
          <SharedTooltipTrigger
            label={gt`Bots connection`}
            render={
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Bots connection`}
                onClick={() => setSettingsOpen(true)}
              >
                <SettingsIcon />
              </Button>
            }
          />
        </WorkspacePageHeader>
        {settings ? (
          <BotConversationView
            key={`${botId}/${conversationId}`}
            botId={botId}
            conversationId={conversationId}
          />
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
      <BotsConnectionDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </SidebarInset>
  );
}
