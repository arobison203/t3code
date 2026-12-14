import { Link, Outlet, useParams } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { SettingsIcon, SquarePenIcon } from "lucide-react";
import { useEffect, type ReactNode } from "react";

import type { BotsConnection } from "~/bots/botsModel";
import { useBotsSnapshot, useBotsStore } from "~/bots/useBots";
import { isElectron } from "~/env";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { cn } from "~/lib/utils";
import { RelativeTime } from "../RelativeTime";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";

const ROW_CLASS =
  "flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const ACTIVE_ROW_PROPS = { className: "bg-accent text-foreground" };

/** Bots, then the picked bot's conversations, then the page the route shows. */
export function BotsLayout() {
  const gt = useGT();
  const { botId, conversationId } = useParams({ strict: false });
  const store = useBotsStore();
  const connection = useBotsSnapshot(store, (s) => s.connection);
  const botName = useBotsSnapshot(store, (s) => s.bots?.find((bot) => bot.id === botId)?.name);
  const conversationTitle = useBotsSnapshot(
    store,
    (s) => (botId ? s.conversations[botId] : null)?.find((c) => c.id === conversationId)?.title,
  );

  return (
    <SidebarInset
      {...workspaceAreaProps("bots", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b">
          <WorkspaceBreadcrumb ariaLabel={gt`Bots breadcrumb`} className="flex-1">
            <BreadcrumbLevel current={botId === undefined} to="/bots" params={{}}>
              <T>Bots</T>
            </BreadcrumbLevel>
            {botId ? (
              <>
                <WorkspaceBreadcrumbSeparator />
                <BreadcrumbLevel
                  current={conversationId === undefined}
                  to="/bots/$botId"
                  params={{ botId }}
                >
                  {botName ?? botId}
                </BreadcrumbLevel>
              </>
            ) : null}
            {botId && conversationId ? (
              <>
                <WorkspaceBreadcrumbSeparator />
                <BreadcrumbLevel current to="/bots/$botId" params={{ botId }}>
                  {conversationTitle ?? ""}
                </BreadcrumbLevel>
              </>
            ) : null}
          </WorkspaceBreadcrumb>
          <ConnectionStatus connection={store ? connection : null} />
          <SharedTooltipTrigger
            label={gt`Gateway connection`}
            render={
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Gateway connection`}
                render={<Link to="/bots" />}
              >
                <SettingsIcon />
              </Button>
            }
          />
        </WorkspacePageHeader>
        <div className="flex min-h-0 min-w-0 flex-1">
          {store ? (
            <>
              <BotList hidden={botId !== undefined} />
              {botId ? (
                <ConversationList botId={botId} hidden={conversationId !== undefined} />
              ) : null}
            </>
          ) : null}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <Outlet />
          </div>
        </div>
      </div>
    </SidebarInset>
  );
}

function BreadcrumbLevel(props: {
  current: boolean;
  to: "/bots" | "/bots/$botId";
  params: { botId?: string };
  children: ReactNode;
}) {
  return (
    <WorkspaceBreadcrumbItem current={props.current} className="min-w-0">
      {props.current ? (
        <h1 className="min-w-0 truncate">
          <WorkspaceBreadcrumbText>{props.children}</WorkspaceBreadcrumbText>
        </h1>
      ) : (
        <Link
          to={props.to}
          params={props.params}
          className="min-w-0 rounded-sm transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <WorkspaceBreadcrumbText>{props.children}</WorkspaceBreadcrumbText>
        </Link>
      )}
    </WorkspaceBreadcrumbItem>
  );
}

function ConnectionStatus({ connection }: { connection: BotsConnection | null }) {
  const gt = useGT();
  const status = connection?.status ?? "idle";
  const label =
    status === "connected"
      ? gt({ context: "gateway connection status" })`Connected`
      : status === "connecting"
        ? gt({ context: "gateway connection status" })`Connecting…`
        : status === "error"
          ? gt({ context: "gateway connection status" })`Can't connect`
          : gt({ context: "gateway connection status" })`Not set up`;
  const badge = (
    <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground text-xs">
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          status === "connected"
            ? "bg-success"
            : status === "connecting"
              ? "bg-warning"
              : status === "error"
                ? "bg-destructive"
                : "bg-muted-foreground/50",
        )}
      />
      {label}
    </span>
  );
  return connection?.status === "error" ? (
    <SharedTooltipTrigger render={badge} label={connection.message} />
  ) : (
    badge
  );
}

function UnreadBadge({ count }: { count: number }) {
  const gt = useGT();
  if (count === 0) return null;
  return (
    <Badge size="sm" className="ms-auto" aria-label={gt`${{ count }} unread`}>
      {count > 99 ? "99+" : count}
    </Badge>
  );
}

function BotList({ hidden }: { hidden: boolean }) {
  const gt = useGT();
  const store = useBotsStore();
  const bots = useBotsSnapshot(store, (s) => s.bots);
  return (
    <nav
      aria-label={gt`Bots`}
      className={cn(
        "flex w-52 shrink-0 flex-col gap-0.5 overflow-y-auto border-e p-2 max-md:flex-1",
        hidden && "max-lg:hidden",
      )}
    >
      {bots === null ? (
        <div className="flex justify-center py-6 text-muted-foreground">
          <Spinner />
        </div>
      ) : bots.length === 0 ? (
        <p className="px-2 py-1.5 text-muted-foreground text-sm">
          <T>The gateway has no bots.</T>
        </p>
      ) : (
        bots.map((bot) => (
          <Link
            key={bot.id}
            to="/bots/$botId"
            params={{ botId: bot.id }}
            className={ROW_CLASS}
            activeProps={ACTIVE_ROW_PROPS}
          >
            <span
              className={cn(
                "min-w-0 truncate",
                bot.unreadCount > 0 && "font-medium text-foreground",
              )}
            >
              {bot.name}
            </span>
            <UnreadBadge count={bot.unreadCount} />
          </Link>
        ))
      )}
    </nav>
  );
}

function ConversationList({ botId, hidden }: { botId: string; hidden: boolean }) {
  const gt = useGT();
  const store = useBotsStore();
  const connected = useBotsSnapshot(store, (s) => s.connection.status === "connected");
  const conversations = useBotsSnapshot(store, (s) => s.conversations[botId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the gateway for the bot's conversations once per connection
  useEffect(() => {
    if (connected) store?.ensureConversations(botId);
  }, [store, connected, botId]);

  return (
    <nav
      aria-label={gt`Conversations`}
      className={cn(
        "flex w-72 shrink-0 flex-col overflow-y-auto border-e max-md:flex-1",
        hidden && "max-md:hidden",
      )}
    >
      <div className="flex items-center justify-between px-3 pt-2 pb-1">
        <span className="font-medium text-muted-foreground text-xs">
          <T>Conversations</T>
        </span>
        <SharedTooltipTrigger
          label={gt`New conversation`}
          render={
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt`New conversation`}
              render={<Link to="/bots/$botId" params={{ botId }} />}
            >
              <SquarePenIcon />
            </Button>
          }
        />
      </div>
      <div className="flex flex-col gap-0.5 p-2 pt-0">
        {conversations === undefined || conversations === null ? (
          <div className="flex justify-center py-6 text-muted-foreground">
            <Spinner />
          </div>
        ) : conversations.length === 0 ? (
          <p className="px-2 py-1.5 text-muted-foreground text-sm">
            <T>No conversations yet.</T>
          </p>
        ) : (
          conversations.map((conversation) => (
            <Link
              key={conversation.id}
              to="/bots/$botId/$conversationId"
              params={{ botId, conversationId: conversation.id }}
              className={cn(ROW_CLASS, "flex-col items-stretch gap-0.5")}
              activeProps={ACTIVE_ROW_PROPS}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className={cn(
                    "min-w-0 truncate",
                    conversation.unreadCount > 0 && "font-medium text-foreground",
                  )}
                >
                  {conversation.title}
                </span>
                <span className="ms-auto shrink-0 text-xs">
                  <RelativeTime timestamp={conversation.updatedAt} />
                </span>
                <UnreadBadge count={conversation.unreadCount} />
              </span>
              {conversation.preview ? (
                <span className="min-w-0 truncate text-xs">{conversation.preview}</span>
              ) : null}
            </Link>
          ))
        )}
      </div>
    </nav>
  );
}
