import { useNavigate } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { BotIcon, SettingsIcon, SquarePenIcon } from "lucide-react";
import { useState } from "react";

import { useBotsConnectionSettings } from "~/bots/botsSettings";
import { useBotsSnapshot, useBotsStore } from "~/bots/botsStore";
import { isElectron } from "~/env";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { PageEmptyState } from "../PageEmptyState";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarInset } from "../ui/sidebar";
import { toastManager } from "../ui/toast";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { BotConversationView, MessageComposer } from "./BotConversationView";
import { BotsConnectionDialog } from "./BotsConnectionDialog";

/** `conversationId` "new" is a conversation the first message will create. */
export function BotConversationPage({
  botId,
  conversationId,
}: {
  botId: string;
  conversationId: string;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const [settings] = useBotsConnectionSettings();
  const store = useBotsStore();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const isNew = conversationId === "new";
  const botName = useBotsSnapshot(
    store,
    (s) => s.bots?.find((bot) => bot.id === botId)?.name ?? botId,
  );
  const title = useBotsSnapshot(
    store,
    (s) => s.conversations[botId]?.find((c) => c.id === conversationId)?.title,
  );
  const startNew = () =>
    void navigate({ to: "/bots/$botId/$conversationId", params: { botId, conversationId: "new" } });

  return (
    <SidebarInset
      {...workspaceAreaProps("conversation", 1, gt`Conversation`)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron}>
          <WorkspaceBreadcrumb ariaLabel={gt`Conversation breadcrumb`} className="flex-1">
            <WorkspaceBreadcrumbItem className="shrink">
              <SharedTooltipTrigger
                label={
                  <T>
                    New conversation with <Var>{botName}</Var>
                  </T>
                }
                render={
                  <button
                    type="button"
                    aria-label={gt`New conversation with ${{ botName }}`}
                    onClick={startNew}
                    className="inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  />
                }
              >
                <BotIcon aria-hidden className="size-4 shrink-0" />
                <WorkspaceBreadcrumbText>{botName}</WorkspaceBreadcrumbText>
              </SharedTooltipTrigger>
            </WorkspaceBreadcrumbItem>
            <WorkspaceBreadcrumbSeparator>
              <WorkspaceBreadcrumbText>/</WorkspaceBreadcrumbText>
            </WorkspaceBreadcrumbSeparator>
            <WorkspaceBreadcrumbItem current className="min-w-10 flex-1">
              <h2 className="min-w-0">
                <WorkspaceBreadcrumbText>
                  {isNew ? gt`New conversation` : title || gt`Untitled`}
                </WorkspaceBreadcrumbText>
              </h2>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          <SharedTooltipTrigger
            label={gt`New conversation with ${{ botName }}`}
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
        {!settings ? (
          <div className="flex min-h-0 flex-1 items-center justify-center px-5">
            <PageEmptyState
              icon={<BotIcon />}
              title={<T>Connect your bots</T>}
              description={<T>Enter the gateway address and this device's token first.</T>}
            />
          </div>
        ) : isNew ? (
          <NewConversation key={botId} botId={botId} botName={botName} />
        ) : (
          <BotConversationView
            key={`${botId}/${conversationId}`}
            botId={botId}
            conversationId={conversationId}
          />
        )}
      </div>
      <BotsConnectionDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </SidebarInset>
  );
}

function NewConversation({ botId, botName }: { botId: string; botName: string }) {
  const gt = useGT();
  const navigate = useNavigate();
  const store = useBotsStore();
  const connected = useBotsSnapshot(store, (s) => s.connection.status === "open");
  const [starting, setStarting] = useState(false);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="scrollbar-gutter-both flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-5 py-12">
        <PageEmptyState
          icon={<BotIcon />}
          title={
            <T>
              New conversation with <Var>{botName}</Var>
            </T>
          }
          description={<T>Your first message starts it.</T>}
        />
      </div>
      <div className="chat-composer-lane pb-3">
        <MessageComposer
          disabled={!connected || starting || !store}
          placeholder={gt`Message ${{ botName }}`}
          onSend={(text) => {
            if (!store) return;
            setStarting(true);
            return store
              .startConversation(botId, text)
              .then((conversationId) =>
                navigate({
                  to: "/bots/$botId/$conversationId",
                  params: { botId, conversationId },
                  replace: true,
                }),
              )
              .catch((error: unknown) => {
                toastManager.add({
                  type: "error",
                  title: gt`Could not start the conversation`,
                  description: error instanceof Error ? error.message : undefined,
                });
                throw error;
              })
              .finally(() => setStarting(false));
          }}
        />
      </div>
    </div>
  );
}
