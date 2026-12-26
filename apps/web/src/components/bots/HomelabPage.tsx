import { ruleFor, sortAlerts, type Alert, type AlertRule } from "@garage/protocol";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  BellOffIcon,
  BellPlusIcon,
  ChevronRightIcon,
  ListOrderedIcon,
  ServerIcon,
} from "lucide-react";
import { useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { setAlertFeedShown } from "~/bots/alertsNotifications";
import { useBotsConnectionSettings } from "~/bots/botsSettings";
import { useBotsSnapshot, useBotsStore, type BotsStore } from "~/bots/botsStore";
import { isElectron } from "~/env";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { PanelLayoutControls } from "../chat/PanelLayoutControls";
import { PageEmptyState } from "../PageEmptyState";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { toastManager } from "../ui/toast";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { AlertRuleDialog, AlertRulesDialog } from "./AlertRules";
import { PaddockDot } from "./PaddockDot";

/** Homelab alerting: what paddock reports, open first. Each card can start a rule that rings for it, or stops it. */
export function HomelabPage() {
  const gt = useGT();
  const [settings] = useBotsConnectionSettings();
  const store = useBotsStore();
  const available = useBotsSnapshot(store, (s) => s.alertsAvailable);
  const [rulesOpen, setRulesOpen] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the notifier the feed is on screen, so a new card needs no OS notification while focused
  useEffect(() => {
    setAlertFeedShown(true);
    return () => setAlertFeedShown(false);
  }, []);

  return (
    <SidebarInset
      {...workspaceAreaProps("conversation", 1, gt`Homelab`)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel={gt`Homelab breadcrumb`} className="flex-1">
            <WorkspaceBreadcrumbItem current className="min-w-10 flex-1">
              <span className="inline-flex min-w-0 max-w-full items-center gap-1">
                {store ? <PaddockDot store={store} /> : null}
                <h2 className="min-w-0">
                  <WorkspaceBreadcrumbText>
                    <T>Homelab</T>
                  </WorkspaceBreadcrumbText>
                </h2>
              </span>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          {available ? (
            <Button variant="ghost" size="sm" onClick={() => setRulesOpen(true)}>
              <ListOrderedIcon />
              <T>Alert rules</T>
            </Button>
          ) : null}
          <div
            className="flex items-center [-webkit-app-region:no-drag]"
            data-workspace-titlebar-controls
          >
            <PanelLayoutControls
              showThreadPanelControl={false}
              showTerminalControl={false}
              showRightPanelControl={false}
              terminalAvailable={false}
              terminalOpen={false}
              terminalShortcutLabel={null}
              threadPanelOpen={false}
              threadPanelPresentation="inline"
              threadPanelShortcutLabel={null}
              onToggleThreadPanel={() => undefined}
              rightPanelAvailable={false}
              rightPanelOpen={false}
              rightPanelShortcutLabel={null}
              onToggleTerminal={() => undefined}
              onToggleRightPanel={() => undefined}
            />
          </div>
        </WorkspacePageHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {settings && store ? (
            <AlertFeed store={store} />
          ) : (
            <div className="flex h-full items-center justify-center px-5">
              <PageEmptyState
                icon={<ServerIcon />}
                title={<T>Connect to garage</T>}
                description={
                  <T>
                    Alerts come through garage. Enter its address and this device's token in Bots,
                    Connection.
                  </T>
                }
              />
            </div>
          )}
        </div>
      </div>
      <AlertRulesDialog open={rulesOpen} onOpenChange={setRulesOpen} />
    </SidebarInset>
  );
}

function AlertFeed({ store }: { store: BotsStore }) {
  const gt = useGT();
  const focused = useSearch({ from: "/_chat/homelab" }).alert;
  const connected = useBotsSnapshot(store, (s) => s.connection.status === "open");
  const available = useBotsSnapshot(store, (s) => s.alertsAvailable);
  const alerts = useBotsSnapshot(store, (s) => s.alerts);
  const rulesLoaded = useBotsSnapshot(store, (s) => s.alertRules !== null);
  const loadError = useBotsSnapshot(store, (s) => s.loadErrors.alerts);
  const [ringFor, setRingFor] = useState<AlertRule | null>(null);

  const stopRinging = (alert: Alert) => {
    void store
      .addAlertRuleFirst(ruleFor(alert, { sound: null, desktop: false, badge: false }))
      .then(
        () =>
          toastManager.add({
            type: "success",
            title: gt`This alert won't ring again`,
            description: gt`A silent rule for it is first in Alert rules.`,
          }),
        (error: unknown) =>
          toastManager.add({
            type: "error",
            title: gt`Could not save the alert rules`,
            description: error instanceof Error ? error.message : gt`An error occurred.`,
          }),
      );
  };

  if (connected && !available) {
    return (
      <div className="flex h-full items-center justify-center px-5">
        <PageEmptyState
          icon={<ServerIcon />}
          title={<T>No homelab alerts here</T>}
          description={<T>This gateway doesn't relay paddock's alerts yet.</T>}
        />
      </div>
    );
  }
  if (alerts === null) {
    return (
      <p className="px-5 py-6 text-center text-muted-foreground text-sm">
        {loadError ? (
          <>
            <T>The alerts didn't load.</T> {loadError}
          </>
        ) : (
          <T>Loading alerts…</T>
        )}
      </p>
    );
  }
  if (alerts.length === 0) {
    return (
      <div className="flex h-full items-center justify-center px-5">
        <PageEmptyState
          icon={<ServerIcon />}
          title={<T>No alerts</T>}
          description={<T>paddock hasn't reported a problem.</T>}
        />
      </div>
    );
  }
  return (
    <>
      <ol className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 py-4">
        {sortAlerts(alerts).map((alert) => (
          <li key={alert.id}>
            <AlertCard
              alert={alert}
              focused={alert.id === focused}
              actionsDisabled={!connected || !rulesLoaded}
              onRingFor={() =>
                setRingFor(ruleFor(alert, { sound: "Klaxon", desktop: true, badge: false }))
              }
              onStopRinging={() => stopRinging(alert)}
            />
          </li>
        ))}
      </ol>
      <AlertRuleDialog rule={ringFor} onOpenChange={(open) => !open && setRingFor(null)} />
    </>
  );
}

function AlertCard({
  alert,
  focused,
  actionsDisabled,
  onRingFor,
  onStopRinging,
}: {
  alert: Alert;
  focused: boolean;
  actionsDisabled: boolean;
  onRingFor: () => void;
  onStopRinging: () => void;
}) {
  const resolve = useMessages();
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00.000Z`);
  // The card a strip row opened shows its detail until toggled.
  const [detailToggled, setDetailToggled] = useState<boolean | null>(null);
  const detailOpen = detailToggled ?? focused;
  const setDetailOpen = setDetailToggled;
  const card = useRef<HTMLElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a row in the Homelab strip opens this card: scroll the page to it
  useEffect(() => {
    if (focused) card.current?.scrollIntoView({ block: "center" });
  }, [focused]);
  // An open deploy-ok is a deploy still in progress, not a problem.
  const deploying = alert.status === "open" && alert.type === "deploy-ok";
  const open = alert.status === "open" && !deploying;
  const opened = formatRelativeTimeLabel(alert.openedAt, resolve, now);
  const resolved = alert.resolvedAt
    ? formatRelativeTimeLabel(alert.resolvedAt, resolve, now)
    : null;

  return (
    <article
      ref={card}
      className={cn(
        "flex flex-col gap-2 rounded-lg border bg-card px-3 py-2.5",
        open && "border-destructive/40",
        focused && "ring-2 ring-ring",
      )}
    >
      <div className="flex min-w-0 items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="font-medium text-sm [overflow-wrap:anywhere]">{alert.title}</h3>
          <p className="truncate font-mono text-muted-foreground text-xs">
            {alert.host} · {alert.subject} · {alert.type}
          </p>
        </div>
        {deploying ? (
          <Badge variant="info" className="shrink-0">
            <T context="an alert's status">deploying</T>
          </Badge>
        ) : open ? (
          <Badge variant={alert.flaps > 0 ? "warning" : "error"} className="shrink-0">
            {alert.flaps > 0 ? (
              <T>
                flapping ×<Var>{alert.flaps}</Var>
              </T>
            ) : (
              <T context="an alert's status">open</T>
            )}
          </Badge>
        ) : (
          <Badge variant="secondary" className="shrink-0">
            <T context="an alert's status">resolved</T>
          </Badge>
        )}
      </div>
      <p className="text-muted-foreground text-xs">
        {resolved ? (
          <T>
            Opened <Var>{opened}</Var>, resolved <Var>{resolved}</Var>
          </T>
        ) : (
          <T>
            Opened <Var>{opened}</Var>
          </T>
        )}
      </p>
      {alert.detail ? (
        <div className="flex flex-col gap-1">
          <button
            type="button"
            aria-expanded={detailOpen}
            className="inline-flex cursor-pointer items-center gap-1 self-start rounded-sm text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            onClick={() => setDetailOpen(!detailOpen)}
          >
            <ChevronRightIcon
              aria-hidden
              className={cn("size-3.5 transition-transform", detailOpen && "rotate-90")}
            />
            <T>Details</T>
          </button>
          {detailOpen ? (
            <pre className="max-h-80 overflow-auto rounded-md bg-muted px-2.5 py-2 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">
              {alert.detail}
            </pre>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-1.5">
        <Button size="xs" variant="outline" disabled={actionsDisabled} onClick={onRingFor}>
          <BellPlusIcon />
          <T>Ring for this…</T>
        </Button>
        {alert.rang ? (
          <Button size="xs" variant="ghost" disabled={actionsDisabled} onClick={onStopRinging}>
            <BellOffIcon />
            <T>Stop ringing for this</T>
          </Button>
        ) : null}
      </div>
    </article>
  );
}
