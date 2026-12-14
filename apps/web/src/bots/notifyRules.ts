import type { Notify, NotifyKind, NotifyRule } from "@garage/protocol";

/** A rule being edited, where a cleared field is undefined. */
export type RuleDraft = Notify & {
  bot?: string | undefined;
  kind?: NotifyKind | undefined;
  job?: string | undefined;
};

/** A bot's mute is a silent rule for everything from it, kept first so it wins. */
export function isMuteRule(rule: NotifyRule, botId: string): boolean {
  return (
    rule.bot === botId &&
    rule.kind === undefined &&
    rule.job === undefined &&
    rule.sound === null &&
    !rule.desktop &&
    !rule.badge
  );
}

export function isBotMuted(rules: ReadonlyArray<NotifyRule> | null, botId: string): boolean {
  return rules?.some((rule) => isMuteRule(rule, botId)) ?? false;
}

export function withBotMuted(
  rules: ReadonlyArray<NotifyRule>,
  botId: string,
  muted: boolean,
): ReadonlyArray<NotifyRule> {
  const rest = rules.filter((rule) => !isMuteRule(rule, botId));
  return muted ? [{ bot: botId, sound: null, desktop: false, badge: false }, ...rest] : rest;
}

/** Drops what the gateway refuses: a job without `kind: "cron"`, and empty fields. */
export function normalizeRule(rule: RuleDraft): NotifyRule {
  const job = rule.kind === "cron" ? rule.job?.trim() : undefined;
  return {
    ...(rule.bot ? { bot: rule.bot } : {}),
    ...(rule.kind ? { kind: rule.kind } : {}),
    ...(job ? { job } : {}),
    sound: rule.sound,
    desktop: rule.desktop,
    badge: rule.badge,
  };
}
