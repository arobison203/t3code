import type { Conversation } from "@garage/protocol";
import { useNavigate, useParams } from "@tanstack/react-router";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  BotIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  MessageCircleQuestionIcon,
  SettingsIcon,
  ShieldQuestionIcon,
  SquarePenIcon,
} from "lucide-react";
import { useEffect, useState, type CSSProperties, type KeyboardEvent } from "react";

import { conversationKey } from "~/bots/botsModel";
import { useBotsConnectionSettings } from "~/bots/botsSettings";
import { useBotsSnapshot, useBotsStore } from "~/bots/botsStore";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { formatRelativeTime } from "~/timestampFormat";
import { markdownPlainText } from "../chat/timelineMinimapItems";
import { sidebarCardHeightRem } from "../sidebar/SidebarThreadRow";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useSidebarMobile } from "../ui/sidebar";
import { BotsConnectionDialog } from "./BotsConnectionDialog";

const CARD_HEIGHT = `${sidebarCardHeightRem({
  middleFolds: false,
  bottomFolds: false,
  titleLine: "middle",
  reservesWrappedTitle: false,
})}rem`;

function useOpenConversation() {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  return (botId: string, conversationId: string) => {
    if (isMobile) setOpenMobile(false);
    void navigate({ to: "/bots/$botId/$conversationId", params: { botId, conversationId } });
  };
}

/** Bot conversations, newest first, listed above the coding threads. */
export function SidebarBotsBlock() {
  const gt = useGT();
  const [settings] = useBotsConnectionSettings();
  const store = useBotsStore();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const connection = useBotsSnapshot(store, (s) => s.connection);
  const bots = useBotsSnapshot(store, (s) => s.bots);
  const conversationsByBot = useBotsSnapshot(store, (s) => s.conversations);
  const open = useOpenConversation();
  const connected = connection.status === "open";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the gateway for each bot's conversations once per connection
  useEffect(() => {
    if (connected) for (const bot of bots ?? []) void store?.ensureConversations(bot.id);
  }, [store, connected, bots]);

  const dialog = <BotsConnectionDialog open={settingsOpen} onOpenChange={setSettingsOpen} />;
  if (!settings || connection.status === "refused") {
    return (
      <>
        <li className="list-none py-0.5">
          <div className="flex flex-col gap-2 rounded-md border border-dashed border-sidebar-border px-(--sidebar-row-content-inset) py-(--sidebar-content-inset)">
            <div className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-sidebar-foreground">
              <BotIcon aria-hidden className="size-4 shrink-0 text-icon-muted" />
              {settings ? <T>Bots can't connect</T> : <T>Connect your bots</T>}
            </div>
            <p className="text-secondary-label text-xs">
              {settings ? (
                <>
                  <T>The gateway refused this device.</T>{" "}
                  {connection.status === "refused" ? connection.message : null}
                </>
              ) : (
                <T>Chat with your Hermes bots next to your threads.</T>
              )}
            </p>
            <div className="flex gap-1.5">
              <Button size="xs" variant="outline" onClick={() => setSettingsOpen(true)}>
                {settings ? <T>Connection settings</T> : <T>Connect</T>}
              </Button>
              {settings ? (
                <Button size="xs" variant="ghost" onClick={() => store?.reconnect()}>
                  <T>Try again</T>
                </Button>
              ) : null}
            </div>
          </div>
        </li>
        <BlockDivider />
        {dialog}
      </>
    );
  }

  const botName = new Map(bots?.map((bot) => [bot.id, bot.name]));
  const conversations = Object.values(conversationsByBot)
    .flatMap((list) => list ?? [])
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return (
    <>
      <li className="group/bots-header flex h-8 list-none items-center gap-2 ps-2 text-sidebar-muted-foreground text-xs font-medium">
        <span className="min-w-0 truncate">
          <T>Bots</T>
        </span>
        <span aria-hidden className="h-px min-w-2 flex-1 bg-sidebar-border/50" />
        {connection.status !== "open" ? (
          <span className="text-2xs">
            {connection.status === "reconnecting" ? <T>Reconnecting…</T> : <T>Connecting…</T>}
          </span>
        ) : null}
        <span className="flex items-center">
          {bots && bots.length > 0 ? (
            <Menu>
              <SharedTooltipTrigger
                label={gt`New conversation`}
                render={
                  <MenuTrigger
                    render={
                      <Button
                        size="icon-xs"
                        variant="ghost-muted"
                        aria-label={gt`New conversation`}
                      />
                    }
                  >
                    <SquarePenIcon />
                  </MenuTrigger>
                }
              />
              <MenuPopup align="end">
                {bots.map((bot) => (
                  <MenuItem key={bot.id} onClick={() => open(bot.id, "new")}>
                    <BotIcon />
                    {bot.name}
                  </MenuItem>
                ))}
              </MenuPopup>
            </Menu>
          ) : null}
          <SharedTooltipTrigger
            label={gt`Bots connection`}
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Bots connection`}
                onClick={() => setSettingsOpen(true)}
              >
                <SettingsIcon />
              </Button>
            }
          />
        </span>
      </li>
      {conversations.map((conversation) => (
        <BotConversationCard
          key={conversationKey({ botId: conversation.botId, conversationId: conversation.id })}
          conversation={conversation}
          botName={botName.get(conversation.botId) ?? conversation.botId}
          onOpen={open}
        />
      ))}
      <BlockDivider />
      {dialog}
    </>
  );
}

function BlockDivider() {
  return <li aria-hidden className="mx-2.5 my-1.5 h-px list-none bg-sidebar-border/60" />;
}

function CompactTime({ timestamp }: { timestamp: string }) {
  const nowMinute = useNowMinute();
  const resolve = useMessages();
  const parts = formatRelativeTime(timestamp, Date.parse(`${nowMinute}:00.000Z`), resolve);
  if (parts === null) return null;
  return parts.suffix === null ? resolve(msg({ context: "relative time" })`now`) : parts.value;
}

function BotConversationCard({
  conversation,
  botName,
  onOpen,
}: {
  conversation: Conversation;
  botName: string;
  onOpen: (botId: string, conversationId: string) => void;
}) {
  const gt = useGT();
  const store = useBotsStore();
  const params = useParams({ strict: false });
  const { botId, id } = conversation;
  const key = conversationKey({ botId, conversationId: id });
  const working = useBotsSnapshot(store, (s) => s.activity[key]?.state === "working");
  const approval = useBotsSnapshot(
    store,
    (s) => s.approvals[key]?.some((card) => card.outcome === null) ?? false,
  );
  const question = useBotsSnapshot(
    store,
    (s) => s.questions[key]?.some((card) => card.outcome === null) ?? false,
  );
  const isActive = params.botId === botId && params.conversationId === id;
  const unread = conversation.unreadCount > 0 && !isActive;
  const status = working
    ? {
        label: gt({ context: "thread status" })`Working`,
        Icon: CircleDashedIcon,
        className: "text-info-foreground",
      }
    : approval
      ? {
          label: gt({ context: "thread status: needs approval" })`Approval`,
          Icon: ShieldQuestionIcon,
          className: "text-warning-foreground",
        }
      : question
        ? {
            label: gt({ context: "thread status: needs user input" })`Input`,
            Icon: MessageCircleQuestionIcon,
            className: "text-indigo-600 dark:text-indigo-300",
          }
        : unread
          ? {
              label: gt({ context: "a bot conversation with unread messages" })`New`,
              Icon: CircleCheckIcon,
              className: "text-success-foreground",
            }
          : null;
  const recede = !isActive && status === null;
  const title = conversation.title || gt`Untitled`;
  const preview = conversation.lastMessage
    ? markdownPlainText(conversation.lastMessage.text.slice(0, 300))
    : "";
  const handleKeyDown = (event: KeyboardEvent) => {
    if ((event.target as HTMLElement).closest("button")) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onOpen(botId, id);
    }
  };

  return (
    <li className="list-none py-0.5">
      <div
        role="button"
        tabIndex={0}
        data-sidebar-row={`bot:${key}`}
        aria-label={status ? `${botName}, ${title}, ${status.label}` : `${botName}, ${title}`}
        aria-current={isActive ? "page" : undefined}
        className={cn(
          "group/sidebar-row relative w-full cursor-pointer overflow-hidden rounded-md text-left outline-none select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          isActive
            ? "bg-sidebar-row-active text-sidebar-foreground light:ring-1 light:ring-inset light:ring-sidebar-border/70"
            : recede
              ? "text-sidebar-muted-foreground/75 hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
              : "bg-transparent text-sidebar-foreground hover:bg-sidebar-row-hover",
        )}
        onClick={() => onOpen(botId, id)}
        onKeyDown={handleKeyDown}
      >
        <div
          className="relative z-10 h-(--sidebar-card-height) px-(--sidebar-row-content-inset) py-(--sidebar-content-inset)"
          style={{ "--sidebar-card-height": CARD_HEIGHT } as CSSProperties}
        >
          <div className="flex h-5 min-w-0 items-center gap-1.5">
            <BotIcon aria-hidden className="size-4 shrink-0 text-icon-muted" />
            <span className="min-w-0 flex-1 truncate text-xs font-medium text-secondary-label">
              {botName}
            </span>
            <span className="relative ml-auto flex h-5 shrink-0 items-stretch justify-end text-xs">
              <span className="pointer-events-none flex items-center self-center tabular-nums text-secondary-label group-has-[:focus-visible]/sidebar-row:absolute group-has-[:focus-visible]/sidebar-row:right-0 group-has-[:focus-visible]/sidebar-row:opacity-0 group-any-hover/sidebar-row:absolute group-any-hover/sidebar-row:right-0 group-any-hover/sidebar-row:opacity-0">
                {status ? (
                  <span
                    className={cn("inline-flex items-center gap-1 font-medium", status.className)}
                  >
                    <status.Icon aria-hidden className="size-4 shrink-0" />
                    {status.label}
                  </span>
                ) : (
                  <CompactTime timestamp={conversation.updatedAt} />
                )}
              </span>
              <span className="pointer-events-none absolute inset-y-0 right-0 flex items-stretch opacity-0 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:static has-[:focus-visible]:opacity-100 group-any-hover/sidebar-row:pointer-events-auto group-any-hover/sidebar-row:static group-any-hover/sidebar-row:opacity-100">
                <SharedTooltipTrigger
                  side="right"
                  label={gt`New conversation with ${{ botName }}`}
                  render={
                    <button
                      type="button"
                      aria-label={gt`New conversation with ${{ botName }}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpen(botId, "new");
                      }}
                      className="-mr-1 inline-flex cursor-pointer items-center rounded-md bg-transparent px-1.5 text-muted-foreground hover:text-foreground"
                    >
                      <SquarePenIcon className="size-3.5" />
                    </button>
                  }
                />
              </span>
            </span>
          </div>
          <div className="mt-1 flex h-5 min-w-0 items-center">
            <span
              className={cn(
                "min-w-0 truncate text-start text-sm",
                recede
                  ? "font-normal text-sidebar-foreground/75 group-hover/sidebar-row:text-sidebar-foreground"
                  : "font-medium text-sidebar-foreground",
              )}
            >
              {title}
            </span>
          </div>
          <div className="mt-0.5 flex min-h-4 min-w-0 items-center text-secondary-label text-xs">
            <span className="min-w-0 truncate">{preview}</span>
          </div>
        </div>
      </div>
    </li>
  );
}
