import type { Bot } from "@garage/protocol";
import { useParams } from "@tanstack/react-router";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  BellIcon,
  BellOffIcon,
  BotIcon,
  CircleDashedIcon,
  EllipsisIcon,
  MessageCircleQuestionIcon,
  SettingsIcon,
  ShieldQuestionIcon,
  SquarePenIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useState, type KeyboardEvent } from "react";

import { startAlertNotifications } from "~/bots/alertsNotifications";
import type { BotsSnapshot } from "~/bots/botsModel";
import { startBotNotifications } from "~/bots/botsNotifications";
import { useBotsConnectionSettings } from "~/bots/botsSettings";
import { useBotsSnapshot, useBotsStore, type BotsStore } from "~/bots/botsStore";
import { isBotMuted, withBotMuted } from "~/bots/notifyRules";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { formatRelativeTime } from "~/timestampFormat";
import { markdownPlainText } from "../chat/timelineMinimapItems";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { toastManager } from "../ui/toast";
import { BotPresenceAvatar } from "./BotAvatar";
import { BotSettingsDialog } from "./BotSettingsDialog";
import { BotsConnectionDialog } from "./BotsConnectionDialog";
import { BotsSettingsMenu } from "./BotsSettingsMenu";
import { PaddockDot } from "./PaddockDot";
import { useOpenAlertFeed, useOpenBotConversation } from "./useOpenBotConversation";

/** One row per bot, above the coding threads. */
export function SidebarBotsBlock() {
  const [settings] = useBotsConnectionSettings();
  const open = useOpenBotConversation();
  const openFromNotification = useEffectEvent((botId: string, conversationId: string) =>
    open(botId, conversationId),
  );
  const openFeed = useOpenAlertFeed();
  const openFeedFromNotification = useEffectEvent(() => openFeed());
  const store = useBotsStore();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const connection = useBotsSnapshot(store, (s) => s.connection);
  const bots = useBotsSnapshot(store, (s) => s.bots);
  const alertsAvailable = useBotsSnapshot(store, (s) => s.alertsAvailable);
  const connected = connection.status === "open";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the gateway for each bot's conversations once per connection
  useEffect(() => {
    if (connected) for (const bot of bots ?? []) void store?.ensureConversations(bot.id);
  }, [store, connected, bots]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- presents the gateway's notifications while the sidebar keeps the connection open
  useEffect(() => {
    if (!store) return;
    return startBotNotifications(store, (ref) =>
      openFromNotification(ref.botId, ref.conversationId),
    );
  }, [store]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- presents lab alerts that ring and keeps their badge while the sidebar keeps the connection open
  useEffect(() => {
    if (!store) return;
    return startAlertNotifications(store, () => openFeedFromNotification());
  }, [store]);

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

  return (
    <>
      <li className="flex h-8 list-none items-center gap-2 ps-2 text-sidebar-muted-foreground text-xs font-medium">
        <span className="min-w-0 truncate">
          <T>Bots</T>
        </span>
        {store && alertsAvailable ? <PaddockDot store={store} onClick={openFeed} /> : null}
        <span aria-hidden className="h-px min-w-2 flex-1 bg-sidebar-border/50" />
        {connection.status !== "open" ? (
          <span className="text-2xs">
            {connection.status === "reconnecting" ? <T>Reconnecting…</T> : <T>Connecting…</T>}
          </span>
        ) : null}
        <BotsSettingsMenu variant="ghost-muted" />
      </li>
      {store ? bots?.map((bot) => <BotRow key={bot.id} store={store} bot={bot} />) : null}
      <BlockDivider />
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

/** What a bot waits on across its conversations, as a primitive so rows re-render only on change. */
function botStatus(s: BotsSnapshot, botId: string): "approval" | "input" | "working" | null {
  const prefix = `${botId}\u0000`;
  const pending = (byKey: Readonly<Record<string, ReadonlyArray<{ readonly outcome: unknown }>>>) =>
    Object.entries(byKey).some(
      ([key, cards]) => key.startsWith(prefix) && cards.some((card) => card.outcome === null),
    );
  if (pending(s.approvals)) return "approval";
  if (pending(s.questions)) return "input";
  return Object.entries(s.activity).some(
    ([key, activity]) => key.startsWith(prefix) && activity.state === "working",
  )
    ? "working"
    : null;
}

function BotRow({ store, bot }: { store: BotsStore; bot: Bot }) {
  const gt = useGT();
  const params = useParams({ strict: false });
  const open = useOpenBotConversation();
  const latest = useBotsSnapshot(store, (s) => s.conversations[bot.id]?.[0]);
  const status = useBotsSnapshot(store, (s) => botStatus(s, bot.id));
  const rules = useBotsSnapshot(store, (s) => s.rules);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const muted = isBotMuted(rules, bot.id);
  const setMuted = (next: boolean) => {
    if (!rules) return;
    void store.setRules(withBotMuted(rules, bot.id, next)).catch((error: unknown) =>
      toastManager.add({
        type: "error",
        title: next
          ? gt`Could not mute ${{ name: bot.name }}`
          : gt`Could not unmute ${{ name: bot.name }}`,
        description: error instanceof Error ? error.message : gt`An error occurred.`,
      }),
    );
  };
  const isActive = params.botId === bot.id;
  // The gateway counts a reply once its turn ends; the count stays hidden while one runs.
  const unread = status === "working" ? 0 : bot.unreadCount;
  const shown =
    status === "working"
      ? {
          label: gt({ context: "thread status" })`Working`,
          Icon: CircleDashedIcon,
          className: "text-info-foreground",
        }
      : status === "approval"
        ? {
            label: gt({ context: "thread status: needs approval" })`Approval`,
            Icon: ShieldQuestionIcon,
            className: "text-warning-foreground",
          }
        : status === "input"
          ? {
              label: gt({ context: "thread status: needs user input" })`Input`,
              Icon: MessageCircleQuestionIcon,
              className: "text-indigo-600 dark:text-indigo-300",
            }
          : null;
  // Before its conversations load, the bot carries its newest preview.
  const last = latest ? latest.lastMessage : bot.lastMessage;
  const updatedAt = latest ? latest.updatedAt : bot.updatedAt;
  const lastText = last ? markdownPlainText(last.text.slice(0, 300)) : "";
  const preview = last?.role === "user" ? gt`You: ${{ text: lastText }}` : lastText;
  const openLatest = () =>
    void store
      .ensureConversations(bot.id)
      .then(() => open(bot.id, store.getSnapshot().conversations[bot.id]?.[0]?.id ?? "new"));
  const handleKeyDown = (event: KeyboardEvent) => {
    if ((event.target as HTMLElement).closest("button")) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openLatest();
    }
  };
  const labels = [
    bot.name,
    bot.online === false ? gt`Offline` : null,
    muted ? gt`Muted` : null,
    shown?.label,
    unread > 0 ? gt`${{ count: unread }} unread` : null,
  ];

  return (
    <li className="list-none py-0.5">
      <div
        role="button"
        tabIndex={0}
        data-sidebar-row={`bot:${bot.id}`}
        aria-label={labels.filter(Boolean).join(", ")}
        aria-current={isActive ? "page" : undefined}
        className={cn(
          "group/sidebar-row relative flex w-full cursor-pointer items-center gap-2.5 rounded-md px-(--sidebar-row-content-inset) py-1.5 text-left outline-none select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          isActive
            ? "bg-sidebar-row-active text-sidebar-foreground light:ring-1 light:ring-inset light:ring-sidebar-border/70"
            : "text-sidebar-foreground hover:bg-sidebar-row-hover",
        )}
        onClick={openLatest}
        onKeyDown={handleKeyDown}
      >
        <BotPresenceAvatar bot={bot} className="size-8 text-sm" dotClassName="ring-sidebar" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex h-5 min-w-0 items-center gap-1.5">
            <span className="flex min-w-0 flex-1 items-center gap-1">
              <span className="min-w-0 truncate text-sm font-medium">{bot.name}</span>
              {muted ? (
                <BellOffIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
              ) : null}
            </span>
            <span className="relative flex h-5 shrink-0 items-center text-xs">
              <span className="flex items-center tabular-nums text-secondary-label group-has-[:focus-visible]/sidebar-row:invisible group-any-hover/sidebar-row:invisible">
                {shown ? (
                  <span
                    className={cn("inline-flex items-center gap-1 font-medium", shown.className)}
                  >
                    <shown.Icon aria-hidden className="size-3.5 shrink-0" />
                    {shown.label}
                  </span>
                ) : updatedAt ? (
                  <CompactTime timestamp={updatedAt} />
                ) : null}
              </span>
              <span className="absolute inset-y-0 right-0 flex items-center opacity-0 has-[:focus-visible]:opacity-100 group-any-hover/sidebar-row:opacity-100">
                <Menu>
                  <MenuTrigger
                    render={
                      <Button
                        size="icon-xs"
                        variant="ghost-muted"
                        className="-me-1"
                        aria-label={gt`${{ name: bot.name }} actions`}
                        onClick={(event) => event.stopPropagation()}
                      />
                    }
                  >
                    <EllipsisIcon />
                  </MenuTrigger>
                  <MenuPopup align="end">
                    <MenuItem onClick={() => open(bot.id, "new")}>
                      <SquarePenIcon />
                      <T>New conversation</T>
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem disabled={rules === null} onClick={() => setMuted(!muted)}>
                      {muted ? <BellIcon /> : <BellOffIcon />}
                      {muted ? <T>Unmute notifications</T> : <T>Mute notifications</T>}
                    </MenuItem>
                    <MenuItem onClick={() => setSettingsOpen(true)}>
                      <SettingsIcon />
                      <T>Bot settings…</T>
                    </MenuItem>
                  </MenuPopup>
                </Menu>
              </span>
            </span>
          </div>
          <div className="flex h-4 min-w-0 items-center gap-2 text-xs">
            <span
              className={cn(
                "min-w-0 flex-1 truncate",
                unread > 0 ? "text-sidebar-foreground" : "text-secondary-label",
              )}
            >
              {preview}
            </span>
            {unread > 0 ? (
              <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-primary px-1 font-medium text-2xs text-primary-foreground tabular-nums">
                {unread > 99 ? "99+" : unread}
              </span>
            ) : null}
          </div>
        </div>
      </div>
      {/* Outside the row, so clicks in the dialog don't bubble to it. */}
      <BotSettingsDialog botId={bot.id} open={settingsOpen} onOpenChange={setSettingsOpen} />
    </li>
  );
}
