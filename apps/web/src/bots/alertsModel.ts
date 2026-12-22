import {
  ALERT_TYPES,
  alertRings,
  type Alert,
  type AlertRule,
  type AlertType,
  type Notify,
} from "@garage/protocol";
import { mSource, msg } from "gt-react";

import type { MessageResolver } from "~/i18n/messages";

/** An `alert` event. Before `alerts.list` answers there is no list; its answer will carry the alert. */
export function upsertAlert(
  alerts: ReadonlyArray<Alert> | null,
  alert: Alert,
): ReadonlyArray<Alert> | null {
  if (!alerts) return alerts;
  const index = alerts.findIndex((entry) => entry.id === alert.id);
  return index < 0 ? [alert, ...alerts] : alerts.with(index, alert);
}

/** Open alerts whose rule counts toward the badge under the current rules. */
export function alertBadgeCount(
  alerts: ReadonlyArray<Alert> | null,
  rules: ReadonlyArray<AlertRule> | null,
): number {
  if (!alerts || !rules) return 0;
  return alerts.filter(
    (alert) => alert.status === "open" && alertRings(rules, alert)?.badge === true,
  ).length;
}

/** A rule being edited, where a cleared field is undefined. */
export type AlertRuleDraft = Notify & {
  host?: string | undefined;
  subject?: string | undefined;
  type?: string | undefined;
};

/** Trims the globs and drops empty ones: an omitted field matches anything. */
export function normalizeAlertRule(rule: AlertRuleDraft): AlertRule {
  const host = rule.host?.trim();
  const subject = rule.subject?.trim();
  const type = rule.type?.trim();
  return {
    ...(host ? { host } : {}),
    ...(subject ? { subject } : {}),
    ...(type ? { type } : {}),
    sound: rule.sound,
    desktop: rule.desktop,
    badge: rule.badge,
  };
}

export const isSilentRule = (rule: Notify) => rule.sound === null && !rule.desktop && !rule.badge;

/** What a type does, as the end of "Ring when bots · hermes-state · fails". */
export function alertTypeVerb(type: AlertType, resolve: MessageResolver = mSource): string {
  switch (type) {
    case "unit-failed":
      return resolve(msg({ context: "a systemd unit, in a rule sentence" })`fails`);
    case "host-silent":
      return resolve(msg({ context: "a host, in a rule sentence" })`goes silent`);
    case "check-down":
      return resolve(msg({ context: "a health check, in a rule sentence" })`is down`);
    case "check-slow":
      return resolve(msg({ context: "a health check, in a rule sentence" })`is slow`);
    case "garage-unreachable":
      return resolve(msg({ context: "in a rule sentence" })`can't reach garage`);
    case "deploy-failed":
      return resolve(msg({ context: "in a rule sentence" })`deploy fails`);
    case "deploy-ok":
      return resolve(msg({ context: "in a rule sentence" })`deploys`);
  }
}

const isAlertType = (type: string): type is AlertType =>
  (ALERT_TYPES as ReadonlyArray<string>).includes(type);

/**
 * "Ring when bots · hermes-state · fails, sound Klaxon", or "Never ring when …" for a silent rule.
 * Omitted fields read "any host" and "anything"; a glob type shows as typed.
 */
export function alertRuleSentence(rule: AlertRule, resolve: MessageResolver = mSource): string {
  const host = rule.host ?? resolve(msg({ context: "an alert rule's host, omitted" })`any host`);
  const subject =
    rule.subject ?? resolve(msg({ context: "an alert rule's subject, omitted" })`anything`);
  const what =
    rule.type === undefined
      ? resolve(msg({ context: "an alert rule's type, omitted" })`anything`)
      : isAlertType(rule.type)
        ? alertTypeVerb(rule.type, resolve)
        : rule.type;
  const sound = rule.sound;
  if (isSilentRule(rule))
    return resolve(msg`Never ring when ${{ host }} · ${{ subject }} · ${{ what }}`);
  if (sound !== null) {
    return resolve(msg`Ring when ${{ host }} · ${{ subject }} · ${{ what }}, sound ${{ sound }}`);
  }
  return resolve(msg`Ring when ${{ host }} · ${{ subject }} · ${{ what }}`);
}

/**
 * The Homelab strip's rows: open alerts, ringing ones first, then open ones that don't ring, then
 * deploys still in progress (an open `deploy-ok`). Newest first within each.
 */
export type HomelabTone = "ring" | "open" | "progress";
export function homelabRows(
  alerts: ReadonlyArray<Alert>,
  rules: ReadonlyArray<AlertRule>,
): Array<{ alert: Alert; tone: HomelabTone }> {
  const rank: Record<HomelabTone, number> = { ring: 0, open: 1, progress: 2 };
  return alerts
    .filter((alert) => alert.status === "open")
    .map((alert) => ({
      alert,
      tone: (alert.type === "deploy-ok"
        ? "progress"
        : alertRings(rules, alert)
          ? "ring"
          : "open") as HomelabTone,
    }))
    .sort(
      (a, b) => rank[a.tone] - rank[b.tone] || b.alert.openedAt.localeCompare(a.alert.openedAt),
    );
}
