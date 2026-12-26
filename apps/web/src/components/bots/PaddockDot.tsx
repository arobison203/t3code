import { paddockLight, type PaddockLight } from "@garage/protocol";
import { useGT, useMessages } from "gt-react";
import { useSyncExternalStore } from "react";

import { homelabRows } from "~/bots/alertsModel";
import { useBotsSnapshot, type BotsStore } from "~/bots/botsStore";
import { cn } from "~/lib/utils";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

// paddock reports in about every 60 s and sends nothing when it stops, so the dot re-checks on a timer.
const RECHECK_MS = 30_000;
const subscribeRecheck = (listener: () => void) => {
  const timer = setInterval(listener, RECHECK_MS);
  return () => clearInterval(timer);
};
const recheckSlot = () => Math.floor(Date.now() / RECHECK_MS);

/** The light and its words, re-evaluated every 30 s. */
function usePaddockLight(store: BotsStore | null): { light: PaddockLight; label: string } {
  const gt = useGT();
  const resolve = useMessages();
  const now = useSyncExternalStore(subscribeRecheck, recheckSlot, recheckSlot) * RECHECK_MS;
  const paddock = useBotsSnapshot(store, (s) => s.paddock);
  const alerts = [...(useBotsSnapshot(store, (s) => s.alerts) ?? [])];
  const rules = [...(useBotsSnapshot(store, (s) => s.alertRules) ?? [])];
  const light = paddockLight(paddock, alerts, rules, now);
  // The same count as the Homelab strip: open problems, not deploys in progress.
  const problems = homelabRows(alerts, rules).filter((row) => row.tone !== "progress").length;
  const label =
    light === "green"
      ? problems > 0
        ? gt`Homelab: ${{ count: problems }} open`
        : gt`Homelab: all clear`
      : light === "red"
        ? gt`Homelab: ${{ count: problems }} open`
        : paddock?.lastSeenAt
          ? gt`Homelab: paddock last heard ${{ ago: formatRelativeTimeLabel(paddock.lastSeenAt, resolve, now) }}`
          : gt`Homelab: never heard from paddock`;
  return { light, label };
}

const LIGHT_CLASSES: Record<PaddockLight, string> = {
  green: "bg-success",
  red: "bg-destructive",
  grey: "bg-muted-foreground/50",
};

/** Homelab status, as reported by paddock. */
export function PaddockDot({
  store,
  onClick,
  className,
}: {
  store: BotsStore;
  onClick?: () => void;
  className?: string;
}) {
  const { light, label } = usePaddockLight(store);
  const dot = (
    <span aria-hidden className={cn("size-2 shrink-0 rounded-full", LIGHT_CLASSES[light])} />
  );
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        onClick ? (
          <button
            type="button"
            aria-label={label}
            className={cn(
              "inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              className,
            )}
            onClick={onClick}
          >
            {dot}
          </button>
        ) : (
          <span
            role="img"
            aria-label={label}
            className={cn("inline-flex size-5 shrink-0 items-center justify-center", className)}
          >
            {dot}
          </span>
        )
      }
    />
  );
}
