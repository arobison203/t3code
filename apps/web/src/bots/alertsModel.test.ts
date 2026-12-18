import type { Alert, AlertRule, EventFrame } from "@garage/protocol";
import { describe, expect, it } from "vite-plus/test";

import { alertBadgeCount, alertRuleSentence, homelabRows, normalizeAlertRule } from "./alertsModel";
import { applyEvent, EMPTY_BOTS_SNAPSHOT, type BotsSnapshot } from "./botsModel";

const alert = (id: string, change: Partial<Alert> = {}): Alert => ({
  id,
  host: "bots",
  subject: "hermes-state",
  type: "unit-failed",
  status: "open",
  flaps: 0,
  title: "hermes-state failed on bots",
  detail: "",
  openedAt: "2026-12-17T00:00:00.000Z",
  resolvedAt: null,
  updatedAt: "2026-12-17T00:00:00.000Z",
  rang: true,
  ...change,
});

const event = (frame: Omit<EventFrame, "type" | "seq">) =>
  ({ type: "event", seq: 1, ...frame }) as EventFrame;

describe("alert events", () => {
  it("upserts by id, keeping the list's order, and waits for alerts.list before keeping any", () => {
    const loaded: BotsSnapshot = { ...EMPTY_BOTS_SNAPSHOT, alerts: [alert("a"), alert("b")] };
    const resolved = applyEvent(
      loaded,
      event({ event: "alert", data: { alert: alert("a", { status: "resolved" }), notify: null } }),
    );
    expect(resolved.alerts?.map((a) => [a.id, a.status])).toEqual([
      ["a", "resolved"],
      ["b", "open"],
    ]);
    const opened = applyEvent(
      resolved,
      event({ event: "alert", data: { alert: alert("c"), notify: null } }),
    );
    expect(opened.alerts?.map((a) => a.id)).toEqual(["c", "a", "b"]);
    expect(
      applyEvent(
        EMPTY_BOTS_SNAPSHOT,
        event({ event: "alert", data: { alert: alert("c"), notify: null } }),
      ).alerts,
    ).toBeNull();
  });

  it("replaces the rules and paddock's status", () => {
    const rules: AlertRule[] = [{ host: "bots", sound: "Klaxon", desktop: true, badge: false }];
    const paddock = {
      lastSeenAt: "2026-12-17T00:00:00.000Z",
      staleAfterS: 300,
      inventory: { hosts: ["bots"], subjects: [] },
    };
    let next = applyEvent(EMPTY_BOTS_SNAPSHOT, event({ event: "alert.rules", data: { rules } }));
    next = applyEvent(next, event({ event: "paddock", data: { paddock } }));
    expect(next.alertRules).toBe(rules);
    expect(next.paddock).toBe(paddock);
  });
});

describe("alertBadgeCount", () => {
  it("counts open alerts whose first matching rule counts toward the badge", () => {
    const rules: AlertRule[] = [
      { subject: "noisy", sound: null, desktop: false, badge: false },
      { host: "bots", sound: null, desktop: false, badge: true },
    ];
    const alerts = [
      alert("a"),
      alert("b", { status: "resolved" }),
      alert("c", { subject: "noisy" }),
      alert("d", { host: "maus" }),
    ];
    expect(alertBadgeCount(alerts, rules)).toBe(1);
    expect(alertBadgeCount(null, rules)).toBe(0);
  });
});

describe("alert rule sentences", () => {
  const ring = { sound: "Klaxon", desktop: true, badge: false };
  it.each<[AlertRule, string]>([
    [
      { host: "bots", subject: "hermes-state", type: "unit-failed", ...ring },
      "Ring when bots · hermes-state · fails, sound Klaxon",
    ],
    [
      { type: "deploy-failed", ...ring },
      "Ring when any host · anything · deploy fails, sound Klaxon",
    ],
    [
      { host: "bots", type: "host-silent", sound: null, desktop: true, badge: false },
      "Ring when bots · anything · goes silent",
    ],
    [
      { subject: "hindsight-health", type: "check-*", sound: null, desktop: false, badge: false },
      "Never ring when any host · hindsight-health · check-*",
    ],
    [{ ...ring }, "Ring when any host · anything · anything, sound Klaxon"],
  ])("%j", (rule, sentence) => {
    expect(alertRuleSentence(rule)).toBe(sentence);
  });
});

describe("normalizeAlertRule", () => {
  it("trims globs and drops empty ones, so they match anything", () => {
    expect(
      normalizeAlertRule({
        host: " web-* ",
        subject: "",
        type: "   ",
        sound: null,
        desktop: true,
        badge: false,
      }),
    ).toEqual({ host: "web-*", sound: null, desktop: true, badge: false });
  });
});

describe("homelabRows", () => {
  it("lists open alerts: ringing first, then the rest, then deploys in progress", () => {
    const rules: AlertRule[] = [{ host: "bots", sound: "Klaxon", desktop: true, badge: false }];
    const rows = homelabRows(
      [
        alert("deploy", { host: "fleet", type: "deploy-ok", openedAt: "2026-12-17T03:00:00.000Z" }),
        alert("quiet", { host: "memory", openedAt: "2026-12-17T02:00:00.000Z" }),
        alert("old-ring", { openedAt: "2026-12-17T00:00:00.000Z" }),
        alert("new-ring", { openedAt: "2026-12-17T01:00:00.000Z" }),
        alert("done", { status: "resolved" }),
      ],
      rules,
    );
    expect(rows.map((r) => [r.alert.id, r.tone])).toEqual([
      ["new-ring", "ring"],
      ["old-ring", "ring"],
      ["quiet", "open"],
      ["deploy", "progress"],
    ]);
  });
});
