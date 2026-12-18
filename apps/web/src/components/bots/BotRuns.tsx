import type { CronJob, Run, RunMessage, Watcher } from "@garage/protocol";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  BrainIcon,
  CalendarClockIcon,
  ChevronRightIcon,
  RadioTowerIcon,
  WebhookIcon,
  WrenchIcon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { useBotsSnapshot, type BotsStore } from "~/bots/botsStore";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { formatContextWindowTokens } from "~/lib/contextWindow";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { formatRelativeTimeLabel, formatUpcomingTimestamp } from "~/timestampFormat";
import ChatMarkdown from "../ChatMarkdown";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_ROW_CONTENT_CLASS,
} from "../chat/threadDetailsPanelStyles";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { ShownRun } from "./botRunPane";

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Now, to the minute, so relative times stay current without rendering every second. */
export function useNow() {
  return Date.parse(`${useNowMinute()}:00.000Z`);
}

type Read<T> =
  | { readonly data: T; readonly error: null }
  | { readonly data: null; readonly error: string | null };

/** What a bot did on its own: its jobs, recent runs and watchers, read again when a result lands. */
export function useBotActivity(store: BotsStore | null, botId: string, runLimit: number) {
  const connected = useBotsSnapshot(store, (s) => s.connection.status === "open");
  // A scheduled or webhook result means a run just ended.
  const newestResult = useBotsSnapshot(store, (s) => {
    const last = s.bots?.find((bot) => bot.id === botId)?.lastMessage;
    return last && last.source !== "chat" ? last.id : null;
  });
  const [read, setRead] = useState<
    Read<{ jobs: CronJob[]; runs: Run[]; watchers: Watcher[] }> & {
      readonly botId: string;
      // The result the read came after; a newer one reads again.
      readonly asOf: string | null;
    }
  >({ botId, asOf: newestResult, data: null, error: null });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the bot's jobs, runs and watchers from the gateway when shown and when a result lands
  useEffect(() => {
    if (!store || !connected) return;
    let live = true;
    Promise.all([store.cronJobs(botId), store.runs(botId, runLimit), store.watchers(botId)]).then(
      ([jobs, runs, watchers]) =>
        live && setRead({ botId, asOf: newestResult, data: { jobs, runs, watchers }, error: null }),
      (error: unknown) =>
        live && setRead({ botId, asOf: newestResult, data: null, error: errorText(error) }),
    );
    return () => {
      live = false;
    };
  }, [store, connected, botId, runLimit, newestResult]);
  // Keeps the last read on screen while the next one loads.
  return read.botId === botId ? read : { botId, asOf: null, data: null, error: null };
}

export const shownRun = (run: Run): ShownRun | null =>
  run.sessionId
    ? { sessionId: run.sessionId, kind: run.kind, name: run.name, startedAt: run.startedAt }
    : null;

const OK_STATUSES = new Set(["ok", "completed", "success", "delivered"]);

function statusDotClass(status: string | null) {
  if (status === null) return "bg-muted-foreground/40";
  if (status === "running") return "bg-sky-500";
  return OK_STATUSES.has(status) ? "bg-emerald-500" : "bg-destructive";
}

function RowIcon({ icon: Icon, status }: { icon: typeof WebhookIcon; status?: string | null }) {
  return (
    <span className="relative inline-flex size-4 shrink-0 items-center justify-center">
      <Icon className={THREAD_DETAILS_PANEL_ICON_CLASS} />
      {status !== undefined ? (
        <span
          aria-hidden
          className={cn("absolute -right-1 -top-1 size-1.5 rounded-full", statusDotClass(status))}
        />
      ) : null}
    </span>
  );
}

function RowText({ title, detail }: { title: string; detail: string }) {
  return (
    <span className="min-w-0 flex-1">
      <span
        className="block truncate text-sm font-medium text-foreground/80"
        dir={textDirection(title)}
      >
        {title}
      </span>
      <span className="block truncate text-2xs text-muted-foreground">{detail}</span>
    </span>
  );
}

function useRunDetail() {
  const gt = useGT();
  const m = useMessages();
  const now = useNow();
  const locale = useFormattingLocale();
  return (run: Run) =>
    [
      run.startedAt ? formatRelativeTimeLabel(run.startedAt, now, m) : null,
      run.kind === "cron" ? gt`Scheduled` : gt`Webhook`,
      OK_STATUSES.has(run.status) ? null : run.status,
      run.toolCalls === 1
        ? gt`1 tool call`
        : run.toolCalls > 1
          ? gt`${{ count: run.toolCalls }} tool calls`
          : null,
      run.tokens > 0
        ? gt`${{ tokens: formatContextWindowTokens(run.tokens, locale) }} tokens`
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
}

/** Runs newest first. A run with no session, such as a script-only job's, can't open. */
export function RunList({
  runs,
  activeSessionId = null,
  onOpen,
}: {
  runs: ReadonlyArray<Run>;
  activeSessionId?: string | null;
  onOpen: (run: ShownRun) => void;
}) {
  const detail = useRunDetail();
  return (
    <ul className="m-0 list-none p-0">
      {runs.map((run, index) => {
        const shown = shownRun(run);
        return (
          <li key={run.sessionId ?? `${run.name}:${run.startedAt ?? index}`}>
            <button
              type="button"
              disabled={shown === null}
              aria-current={shown !== null && shown.sessionId === activeSessionId}
              onClick={() => shown && onOpen(shown)}
              className={cn(
                "group flex w-full items-center rounded-lg py-1.5 enabled:cursor-pointer enabled:hover:bg-black/[0.035] aria-[current=true]:bg-black/[0.035] dark:enabled:hover:bg-white/[0.08] dark:aria-[current=true]:bg-white/[0.08]",
                THREAD_DETAILS_PANEL_ROW_CONTENT_CLASS,
              )}
            >
              <RowIcon
                icon={run.kind === "cron" ? CalendarClockIcon : WebhookIcon}
                status={run.status}
              />
              <RowText title={run.name} detail={detail(run)} />
              {shown ? (
                <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function CronJobList({ jobs }: { jobs: ReadonlyArray<CronJob> }) {
  const gt = useGT();
  const m = useMessages();
  const now = useNow();
  return (
    <ul className="m-0 list-none p-0">
      {jobs.map((job) => {
        const detail = [
          job.enabled ? job.schedule : gt`Paused`,
          job.enabled && job.nextRunAt
            ? gt`next ${{ time: formatUpcomingTimestamp(job.nextRunAt, "locale", now, undefined, m) }}`
            : null,
        ]
          .filter(Boolean)
          .join(" · ");
        const row = (
          <li
            className={cn(
              "flex items-center rounded-lg py-1.5",
              THREAD_DETAILS_PANEL_ROW_CONTENT_CLASS,
              !job.enabled && "opacity-60",
            )}
          />
        );
        return (
          <SharedTooltipTrigger
            key={job.id}
            side="left"
            render={row}
            label={
              <>
                <p className="font-medium">{job.name}</p>
                {job.lastRunAt ? (
                  <p className="text-muted-foreground">
                    <T>
                      Last ran <Var>{formatRelativeTimeLabel(job.lastRunAt, now, m)}</Var>
                      {job.lastStatus ? (
                        <>
                          , <Var>{job.lastStatus}</Var>
                        </>
                      ) : null}
                    </T>
                  </p>
                ) : null}
                {job.lastError ? (
                  <p className="text-destructive-foreground">{job.lastError}</p>
                ) : null}
              </>
            }
          >
            <RowIcon icon={CalendarClockIcon} status={job.lastStatus} />
            <RowText title={job.name} detail={detail} />
          </SharedTooltipTrigger>
        );
      })}
    </ul>
  );
}

export function WatcherList({ watchers }: { watchers: ReadonlyArray<Watcher> }) {
  const gt = useGT();
  const m = useMessages();
  const now = useNow();
  return (
    <ul className="m-0 list-none p-0">
      {watchers.map((watcher) => {
        const expires = watcher.lease?.expiresAt ?? null;
        const lapsed = expires !== null && Date.parse(expires) < now;
        const what =
          watcher.kind === "mcp_event"
            ? [watcher.event?.server, watcher.event?.name].filter(Boolean).join(" · ") ||
              gt`MCP event`
            : watcher.kind === "static"
              ? gt`Webhook route, from Nix`
              : gt`Webhook route`;
        const state = !watcher.enabled
          ? gt`Off`
          : lapsed
            ? gt`Lapsed`
            : expires
              ? gt`renews by ${{ time: formatUpcomingTimestamp(expires, "locale", now, undefined, m) }}`
              : null;
        const detail = [what, state].filter(Boolean).join(" · ");
        return (
          <SharedTooltipTrigger
            key={`${watcher.kind}:${watcher.name}`}
            side="left"
            render={
              <li
                className={cn(
                  "flex items-center rounded-lg py-1.5",
                  THREAD_DETAILS_PANEL_ROW_CONTENT_CLASS,
                  (!watcher.enabled || lapsed) && "opacity-60",
                )}
              />
            }
            label={
              <>
                <p className="font-medium">{watcher.name}</p>
                <p className="text-muted-foreground">{detail}</p>
                {watcher.description ? (
                  <p className="text-muted-foreground">{watcher.description}</p>
                ) : null}
              </>
            }
          >
            <RowIcon icon={watcher.kind === "mcp_event" ? RadioTowerIcon : WebhookIcon} />
            <RowText title={watcher.name} detail={detail} />
          </SharedTooltipTrigger>
        );
      })}
    </ul>
  );
}

/** A run's messages: the prompt, the model's reasoning, each tool call and its result, the reply. */
export function RunTranscript({
  store,
  botId,
  sessionId,
}: {
  store: BotsStore | null;
  botId: string;
  sessionId: string;
}) {
  const connected = useBotsSnapshot(store, (s) => s.connection.status === "open");
  const [read, setRead] = useState<Read<RunMessage[]> & { readonly sessionId: string }>({
    sessionId,
    data: null,
    error: null,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the run's transcript from the gateway when shown
  useEffect(() => {
    if (!store || !connected) return;
    let live = true;
    store.runTranscript(botId, sessionId).then(
      (data) => live && setRead({ sessionId, data, error: null }),
      (error: unknown) => live && setRead({ sessionId, data: null, error: errorText(error) }),
    );
    return () => {
      live = false;
    };
  }, [store, connected, botId, sessionId]);
  const shown = read.sessionId === sessionId ? read : { data: null, error: null };
  if (shown.error !== null) {
    return <p className="px-4 py-3 text-destructive-foreground text-sm">{shown.error}</p>;
  }
  if (shown.data === null) {
    return (
      <p className="px-4 py-3 text-muted-foreground text-sm">
        <T>Loading the run…</T>
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3 px-4 py-3">
      {shown.data.map((message) => (
        <TranscriptMessage key={message.id} message={message} />
      ))}
    </div>
  );
}

function Fold({
  icon: Icon,
  title,
  defaultOpen = false,
  children,
}: {
  icon: typeof WebhookIcon;
  title: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Collapsible defaultOpen={defaultOpen}>
      <CollapsibleTrigger className="group flex w-full min-w-0 items-center gap-1.5 rounded-md text-left text-muted-foreground text-xs hover:text-foreground">
        <Icon className="size-3.5 shrink-0" />
        <span className="min-w-0 truncate">{title}</span>
        <ChevronRightIcon className="size-3 shrink-0 transition-transform group-data-panel-open:rotate-90" />
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="mt-1.5 border-border/65 border-s ps-3">{children}</div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

const PLAIN_TEXT = "whitespace-pre-wrap break-words text-muted-foreground text-xs";
const TOOL_TEXT =
  "max-h-80 overflow-auto whitespace-pre-wrap break-all font-mono text-2xs text-muted-foreground";

function TranscriptMessage({ message }: { message: RunMessage }) {
  const gt = useGT();
  if (message.role === "user") {
    return (
      <Fold icon={CalendarClockIcon} title={gt`Prompt`}>
        <p className={PLAIN_TEXT}>{message.text}</p>
      </Fold>
    );
  }
  if (message.role === "tool") {
    return (
      <Fold icon={WrenchIcon} title={gt`${{ tool: message.toolName ?? gt`Tool` }} result`}>
        <pre className={TOOL_TEXT}>{message.text}</pre>
      </Fold>
    );
  }
  return (
    <>
      {message.reasoning ? (
        <Fold icon={BrainIcon} title={gt`Thinking`} defaultOpen>
          <p className={PLAIN_TEXT}>{message.reasoning}</p>
        </Fold>
      ) : null}
      {message.toolCalls.map((call, index) => (
        <Fold key={call.id ?? index} icon={WrenchIcon} title={call.name ?? gt`Tool call`}>
          <pre className={TOOL_TEXT}>{call.arguments}</pre>
        </Fold>
      ))}
      {message.text ? (
        <div className="text-sm">
          <ChatMarkdown text={message.text} cwd={undefined} lineBreaks />
        </div>
      ) : null}
    </>
  );
}
