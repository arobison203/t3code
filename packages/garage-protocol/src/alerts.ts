// Alert rules as the gateway evaluates them (garage_gateway/alerts.py), for
// clients that show what rings: the Paddock dot, and a card's "Stop ringing".

import type { Alert, AlertRule, Notify, PaddockStatus } from "./messages.ts";

/** `*` matches any run of characters, `?` one. Nothing else is special. Case-sensitive. */
export function globMatch(pattern: string, text: string): boolean {
  let p = 0;
  let t = 0;
  let star = -1;
  let mark = 0;
  while (t < text.length) {
    if (p < pattern.length && (pattern[p] === "?" || pattern[p] === text[t])) {
      p++;
      t++;
    } else if (p < pattern.length && pattern[p] === "*") {
      star = p++;
      mark = t;
    } else if (star >= 0) {
      p = star + 1;
      t = ++mark;
    } else {
      return false;
    }
  }
  while (pattern[p] === "*") p++;
  return p === pattern.length;
}

export function alertRuleMatches(rule: AlertRule, alert: Pick<Alert, "host" | "subject" | "type">): boolean {
  return (
    (rule.host === undefined || globMatch(rule.host, alert.host)) &&
    (rule.subject === undefined || globMatch(rule.subject, alert.subject)) &&
    (rule.type === undefined || globMatch(rule.type, alert.type))
  );
}

/** The first matching rule's settings when it rings (anything on), or null: no match, or a silent one. */
export function alertRings(rules: readonly AlertRule[], alert: Pick<Alert, "host" | "subject" | "type">): Notify | null {
  const rule = rules.find((r) => alertRuleMatches(r, alert));
  if (!rule || (rule.sound === null && !rule.desktop && !rule.badge)) return null;
  return { sound: rule.sound, desktop: rule.desktop, badge: rule.badge };
}

export type PaddockLight = "green" | "red" | "grey";

/** The Paddock dot: grey when paddock is stale, red when an open alert rings under the current rules, else green. */
export function paddockLight(
  paddock: PaddockStatus | null,
  alerts: readonly Alert[],
  rules: readonly AlertRule[],
  now: number = Date.now(),
): PaddockLight {
  if (!paddock?.lastSeenAt || now - Date.parse(paddock.lastSeenAt) > paddock.staleAfterS * 1000) return "grey";
  return alerts.some((a) => a.status === "open" && alertRings(rules, a)) ? "red" : "green";
}

/** Open first, then the most recently updated. */
export function sortAlerts(alerts: readonly Alert[]): Alert[] {
  return [...alerts].sort(
    (a, b) => Number(b.status === "open") - Number(a.status === "open") || b.updatedAt.localeCompare(a.updatedAt),
  );
}

/** A rule matching exactly this alert's host, subject and type: what "Ring for this…" and "Stop ringing for this" start from. */
export function ruleFor(alert: Pick<Alert, "host" | "subject" | "type">, notify: Notify): AlertRule {
  return { host: alert.host, subject: alert.subject, type: alert.type, ...notify };
}
