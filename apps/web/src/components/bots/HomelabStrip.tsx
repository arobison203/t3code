import { paddockLight, type PaddockLight } from "@garage/protocol";
import { msg, T, useMessages, Var } from "gt-react";
import { ChevronRightIcon, ServerIcon } from "lucide-react";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";

import { homelabRows } from "~/bots/alertsModel";
import { startAlertNotifications } from "~/bots/alertsNotifications";
import { useBotsSnapshot, useBotsStore } from "~/bots/botsStore";
import { cn } from "~/lib/utils";
import { formatRelativeTime } from "~/timestampFormat";
import { useOpenHomelab } from "./useOpenBotConversation";

const RECHECK_MS = 30_000;
const subscribeRecheck = (listener: () => void) => {
  const timer = setInterval(listener, RECHECK_MS);
  return () => clearInterval(timer);
};
const recheckSlot = () => Math.floor(Date.now() / RECHECK_MS);
const MAX_ROWS = 3;

const LIGHT: Record<PaddockLight, string> = {
  green: "bg-success",
  red: "bg-destructive",
  grey: "bg-muted-foreground/50",
};

/** Homelab alerting, across the top of the sidebar: one line when all is clear, the open problems when not. */
export function HomelabStrip() {
  const store = useBotsStore();
  const resolve = useMessages();
  const openFeed = useOpenHomelab();
  const openFromNotification = useEffectEvent((alertId: string) => openFeed(alertId));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the strip is always mounted, so it owns alert notifications and their badge
  useEffect(() => {
    if (!store) return;
    return startAlertNotifications(store, (alertId) => openFromNotification(alertId));
  }, [store]);
  const now = useSyncExternalStore(subscribeRecheck, recheckSlot, recheckSlot) * RECHECK_MS;
  const available = useBotsSnapshot(store, (s) => s.alertsAvailable);
  const paddock = useBotsSnapshot(store, (s) => s.paddock);
  const alerts = useBotsSnapshot(store, (s) => s.alerts) ?? [];
  const rules = useBotsSnapshot(store, (s) => s.alertRules) ?? [];
  if (!store || !available) return null;

  const light = paddockLight(paddock, alerts, rules, now);
  const ago = (iso: string) => {
    const parts = formatRelativeTime(iso, now, resolve);
    if (!parts) return "";
    return parts.suffix === null ? resolve(msg({ context: "relative time" })`now`) : parts.value;
  };

  const rows = homelabRows(alerts, rules);
  const problems = rows.filter((r) => r.tone !== "progress").length;
  const shown = rows.slice(0, MAX_ROWS);

  const status =
    light === "grey"
      ? paddock?.lastSeenAt
        ? resolve(msg`silent ${{ ago: ago(paddock.lastSeenAt) }}`)
        : resolve(msg`never heard from paddock`)
      : problems > 0
        ? resolve(msg`${{ count: problems }} open`)
        : resolve(msg`All clear`);

  return (
    <div className="mx-2 mb-2 overflow-hidden rounded-lg border border-sidebar-border bg-sidebar-control-surface">
      <button
        type="button"
        onClick={() => openFeed()}
        className="flex h-9 w-full cursor-pointer items-center gap-2 px-2.5 text-start outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <ServerIcon aria-hidden className="size-4 shrink-0 text-sidebar-muted-foreground" />
        <span className="font-medium text-sm">
          <T>Homelab</T>
        </span>
        <span aria-hidden className={cn("size-2 shrink-0 rounded-full", LIGHT[light])} />
        <span
          className={cn(
            "ms-auto min-w-0 truncate text-xs",
            light === "red" ? "text-destructive-foreground" : "text-sidebar-muted-foreground",
          )}
        >
          {status}
          {light !== "grey" && paddock?.lastSeenAt && problems === 0
            ? ` · ${ago(paddock.lastSeenAt)}`
            : ""}
        </span>
        <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 text-sidebar-muted-foreground" />
      </button>
      {shown.length > 0 ? (
        <ul className="border-sidebar-border border-t py-1">
          {shown.map(({ alert, tone }) => (
            <li key={alert.id}>
              <button
                type="button"
                onClick={() => openFeed(alert.id)}
                className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1 text-start outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span
                  aria-hidden
                  className={cn(
                    "size-1.5 shrink-0 rounded-full",
                    tone === "ring" && "bg-destructive",
                    tone === "open" && "bg-warning",
                    tone === "progress" && "bg-info",
                  )}
                />
                <span className="min-w-0 flex-1 truncate text-xs">{alert.title}</span>
                <span className="shrink-0 text-2xs text-sidebar-muted-foreground tabular-nums">
                  {alert.flaps > 0 && tone !== "progress" ? `×${alert.flaps} · ` : ""}
                  {ago(alert.openedAt)}
                </span>
              </button>
            </li>
          ))}
          {rows.length > MAX_ROWS ? (
            <li className="px-2.5 py-1 text-2xs text-sidebar-muted-foreground">
              <T>
                and <Var>{rows.length - MAX_ROWS}</Var> more
              </T>
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
