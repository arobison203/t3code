import type { Bot, ConversationContext } from "@garage/protocol";
import { T, useGT } from "gt-react";
import { ListIcon, SettingsIcon } from "lucide-react";
import { useState } from "react";

import { conversationKey, type ConversationRef, type ShownModel } from "~/bots/botsModel";
import type { BotsStore } from "~/bots/botsStore";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { formatContextWindowTokens } from "~/lib/contextWindow";
import { useRightPanelStore } from "~/rightPanelStore";
import { ThreadDetailsControl } from "../chat/ThreadDetailsControl";
import { UsageRow } from "../chat/ThreadDetailsUsage";
import { ThreadDetailsSection } from "../chat/ThreadDetailsSection";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { BotAvatar } from "./BotAvatar";
import { botThreadRef, openBotRun, useBotRunPaneStore } from "./botRunPane";
import { BotSettingsDialog } from "./BotSettingsDialog";
import { CronJobList, RunList, useBotActivity, WatcherList } from "./BotRuns";

const RUNS_SHOWN = { full: 6, compact: 3 } as const;

/** What the bot page's Thread Details card shows, at the density the card picks. */
export function BotDetailsCard({
  store,
  conversation,
  bot,
  model,
  context,
  density,
}: {
  store: BotsStore | null;
  conversation: ConversationRef;
  bot: Pick<Bot, "id" | "name" | "avatar">;
  model: ShownModel | undefined;
  context: ConversationContext | undefined;
  density: "full" | "compact" | "essential";
}) {
  const gt = useGT();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const activity = useBotActivity(store, bot.id, RUNS_SHOWN.full);
  const shownSession = useBotRunPaneStore(
    (s) => s.shown[conversationKey(conversation)]?.sessionId ?? null,
  );
  const showAllRuns = () => {
    useBotRunPaneStore.getState().setShown(conversation, null);
    useRightPanelStore.getState().show(botThreadRef(conversation));
  };
  const runs = activity.data?.runs ?? [];
  const jobs = activity.data?.jobs ?? [];
  const watchers = activity.data?.watchers ?? [];

  return (
    <>
      <ThreadDetailsSection headingId="bot-details-bot" title={gt`Bot`} showHeading={false}>
        <div className="flex min-w-0 items-center gap-2.5 px-2.5 py-1">
          <BotAvatar bot={bot} className="size-6 text-xs" />
          <span className="min-w-0 flex-1 truncate font-medium text-sm">{bot.name}</span>
          <SharedTooltipTrigger
            label={<T>Bot settings</T>}
            render={
              <ThreadDetailsControl
                size="icon-xs"
                variant="ghost"
                part="icon"
                aria-label={gt`Bot settings`}
                onClick={() => setSettingsOpen(true)}
              >
                <SettingsIcon className="size-3.5" />
              </ThreadDetailsControl>
            }
          />
          <BotSettingsDialog botId={bot.id} open={settingsOpen} onOpenChange={setSettingsOpen} />
        </div>
        <div className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] gap-x-3 text-xs">
          <ContextRow context={context} />
          {model ? <ModelRow model={model} /> : null}
        </div>
      </ThreadDetailsSection>
      {density !== "essential" ? (
        <ThreadDetailsSection
          headingId="bot-details-runs"
          title={gt`Recent runs`}
          actions={
            <SharedTooltipTrigger
              label={<T>All runs</T>}
              render={
                <ThreadDetailsControl
                  size="icon-xs"
                  variant="ghost"
                  part="icon"
                  aria-label={gt`All runs`}
                  onClick={showAllRuns}
                >
                  <ListIcon className="size-3.5" />
                </ThreadDetailsControl>
              }
            />
          }
        >
          {runs.length > 0 ? (
            <RunList
              runs={runs.slice(0, RUNS_SHOWN[density])}
              activeSessionId={shownSession}
              onOpen={(run) => openBotRun(conversation, run)}
            />
          ) : null}
          {/* Kept last: the card treats a section whose last child is empty as empty. */}
          <p className="px-2.5 py-1 text-2xs text-muted-foreground empty:hidden">
            {activity.error !== null ? (
              activity.error
            ) : activity.data === null ? (
              <T>Loading…</T>
            ) : runs.length === 0 ? (
              <T>No runs yet.</T>
            ) : null}
          </p>
        </ThreadDetailsSection>
      ) : null}
      {density === "full" && jobs.length > 0 ? (
        <ThreadDetailsSection headingId="bot-details-jobs" title={gt`Scheduled`}>
          <CronJobList jobs={jobs} />
        </ThreadDetailsSection>
      ) : null}
      {density === "full" && watchers.length > 0 ? (
        <ThreadDetailsSection headingId="bot-details-watchers" title={gt`Watchers`}>
          <WatcherList watchers={watchers} />
        </ThreadDetailsSection>
      ) : null}
    </>
  );
}

/** The share of the context window in use; the tick is where Hermes compacts on its own. */
function ContextRow({ context }: { context: ConversationContext | undefined }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const label = gt({ context: "context window row label" })`Context`;
  if (!context) {
    return (
      <UsageRow
        label={label}
        fill={null}
        tone={null}
        value={gt`After the next reply`}
        tooltip={
          <span className="text-muted-foreground">
            <T>Hermes reports the context when a turn ends.</T>
          </span>
        }
      />
    );
  }
  const used = Math.round(Math.max(0, Math.min(100, context.percent)));
  const tick =
    context.compactAtPercent !== null &&
    context.compactAtPercent > 0 &&
    context.compactAtPercent < 100
      ? context.compactAtPercent
      : null;
  const usedTokens = formatContextWindowTokens(context.used, locale);
  return (
    <UsageRow
      label={label}
      fill={used}
      tone={used >= 90 ? "error" : used >= 80 ? "warning" : null}
      tick={tick}
      muted
      value={`${usedTokens} / ${formatContextWindowTokens(context.window, locale)}`}
      ariaValue={gt`${{ used }}% used`}
      tooltip={
        <>
          <span className="text-foreground">{gt`Context: ${{ used }}% used`}</span>
          <span className="text-muted-foreground">
            {gt`${{ used: context.used.toLocaleString(locale) }} of ${{ max: context.window.toLocaleString(locale) }} tokens`}
          </span>
          {context.compactAt !== null ? (
            <span className="text-muted-foreground">
              {gt`Compacts on its own at ${{ tokens: formatContextWindowTokens(context.compactAt, locale) }}`}
            </span>
          ) : null}
          <span className="text-muted-foreground">
            {context.compactions === 1
              ? gt`Compacted once`
              : gt`Compacted ${{ count: context.compactions }} times`}
          </span>
        </>
      }
    />
  );
}

function ModelRow({ model }: { model: ShownModel }) {
  const gt = useGT();
  const provider =
    model.providers?.find((entry) => entry.slug === model.current.provider)?.name ??
    model.current.provider;
  return (
    <UsageRow
      label={gt`Model`}
      fill={null}
      tone={null}
      value={model.current.model}
      tooltip={
        <>
          <span className="text-foreground">{model.current.model}</span>
          <span className="text-muted-foreground">{provider}</span>
        </>
      }
    />
  );
}
