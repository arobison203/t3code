import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";

import { startBotNotifications } from "~/bots/botsNotifications";
import { useBotsSnapshot, useBotsStore } from "~/bots/botsStore";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { useQuietThreadShells } from "~/state/entities";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { SidebarBotsPane } from "./SidebarBotsPane";
import { useOpenBotConversation } from "./useOpenBotConversation";

const TAB_KEY = "garage:sidebar-tab:v1";
const Tab = Schema.Literals(["bots", "threads"]);
/** Two of the sidebar's 13rem minimums side by side. Below that, Bots and Threads are tabs. */
const COLUMNS_REM = 26;

/**
 * Bots and threads share the sidebar: two columns when it's wide enough for both, else two tabs.
 * The width is the sidebar's own, which the user drags, not the screen's.
 */
export function SidebarSplit({ threads }: { threads: ReactNode }) {
  const gt = useGT();
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [columns, setColumns] = useState(false);
  const [tab, setTab] = useLocalStorage(TAB_KEY, "threads" as const, Tab);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the layout follows the sidebar's measured width, which the user resizes
  useEffect(() => {
    if (!element) return;
    const measure = () => {
      const rem = Number.parseFloat(
        getComputedStyle(element.ownerDocument.documentElement).fontSize,
      );
      setColumns(element.clientWidth >= COLUMNS_REM * rem);
    };
    measure();
    return observeResize(element, measure);
  }, [element]);

  return (
    <div ref={setElement} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <BotsBackground />
      {columns ? (
        <div className="flex min-h-0 flex-1">
          <section
            aria-label={gt`Bots`}
            className="flex min-h-0 w-1/2 min-w-0 flex-col border-e border-sidebar-border/60"
          >
            <SidebarBotsPane />
          </section>
          <section aria-label={gt`Threads`} className="flex min-h-0 w-1/2 min-w-0 flex-col">
            {threads}
          </section>
        </div>
      ) : (
        <>
          <SidebarTabs tab={tab} onTabChange={setTab} />
          {/* Both stay mounted, so a tab switch keeps each side's scroll and search. */}
          <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "bots" && "hidden")}>
            <SidebarBotsPane />
          </div>
          <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "threads" && "hidden")}>
            {threads}
          </div>
        </>
      )}
    </div>
  );
}

/** Badges only count. The app never switches tabs by itself. */
function SidebarTabs(props: {
  tab: "bots" | "threads";
  onTabChange: (tab: "bots" | "threads") => void;
}) {
  const gt = useGT();
  const store = useBotsStore();
  const unread = useBotsSnapshot(
    store,
    (s) => s.bots?.reduce((sum, bot) => sum + bot.unreadCount, 0) ?? 0,
  );
  const shells = useQuietThreadShells();
  const waiting = shells.filter((shell) => {
    const status = resolveThreadListStatus(shell);
    return status === "approval" || status === "input";
  }).length;
  return (
    <div className="shrink-0 px-(--sidebar-content-inset) pt-1 pb-1.5">
      <ToggleGroup
        aria-label={gt`Sidebar`}
        className="w-full *:flex-1"
        variant="segmented"
        value={[props.tab]}
        onValueChange={(value) => {
          const next = value[0];
          if (next === "bots" || next === "threads") props.onTabChange(next);
        }}
      >
        <ToggleGroupItem
          value="bots"
          aria-label={unread > 0 ? gt`Bots, ${{ unread }} unread` : gt`Bots`}
        >
          <T>Bots</T>
          <Count value={unread} />
        </ToggleGroupItem>
        <ToggleGroupItem
          value="threads"
          aria-label={waiting > 0 ? gt`Threads, ${{ waiting }} waiting on you` : gt`Threads`}
        >
          <T>Threads</T>
          <Count value={waiting} />
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}

function Count({ value }: { value: number }) {
  if (value <= 0) return null;
  return (
    <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-medium text-2xs text-primary-foreground tabular-nums">
      {value > 99 ? "99+" : value}
    </span>
  );
}

/** What the Bots side did while it rendered inline: load each bot's list once and notify. */
function BotsBackground() {
  const store = useBotsStore();
  const open = useOpenBotConversation();
  const openFromNotification = useEffectEvent((botId: string, conversationId: string) =>
    open(botId, conversationId),
  );
  const connected = useBotsSnapshot(store, (s) => s.connection.status === "open");
  const bots = useBotsSnapshot(store, (s) => s.bots);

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

  return null;
}
