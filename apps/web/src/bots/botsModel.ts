import {
  applyDelta,
  BOT_ID_PATTERN,
  type ActivityState,
  type Alert,
  type AlertRule,
  type ApprovalCard,
  type ApprovalOutcome,
  type Bot,
  type BotDetail,
  type Conversation,
  type ConversationContext,
  type DepartmentLayout,
  type EventFrame,
  type Message,
  type ModelProvider,
  type ModelRef,
  type NotifyRule,
  type PaddockStatus,
  type QuestionCard,
  type QuestionOutcome,
} from "@garage/protocol";

import { upsertAlert } from "./alertsModel";

export interface ConversationRef {
  readonly botId: string;
  readonly conversationId: string;
}

/** `streaming` is a draft built from deltas; `sending` and `failed` are ours, not yet echoed. */
export type ShownMessage = Message & {
  readonly status: "final" | "streaming" | "sending" | "failed";
};
export type ShownApproval = ApprovalCard & { readonly outcome: ApprovalOutcome | null };
export type ShownQuestion = QuestionCard & { readonly outcome: QuestionOutcome | null };

interface ConversationView {
  /** Oldest first. */
  readonly messages: ReadonlyArray<ShownMessage>;
  /** `before` for the next older page; null at the start. */
  readonly olderCursor: string | null;
  readonly loading: "latest" | "older" | null;
}

/** `providers` is null until `model.get` answers; a `model` event moves only `current`. */
export interface ShownModel {
  readonly current: ModelRef;
  readonly providers: ReadonlyArray<ModelProvider> | null;
}

/** `since` is when this window saw the turn start. */
export interface ShownActivity {
  readonly state: ActivityState;
  readonly status: string | null;
  readonly since: string | null;
}

export type BotsConnection =
  | { readonly status: "idle" | "connecting" | "open" | "reconnecting" }
  | { readonly status: "refused"; readonly message: string | null };

export interface BotsSnapshot {
  readonly connection: BotsConnection;
  readonly bots: ReadonlyArray<Bot> | null;
  readonly conversations: Readonly<Record<string, ReadonlyArray<Conversation> | null>>;
  /** These six are keyed by `conversationKey`. */
  readonly views: Readonly<Record<string, ConversationView>>;
  readonly approvals: Readonly<Record<string, ReadonlyArray<ShownApproval>>>;
  readonly questions: Readonly<Record<string, ReadonlyArray<ShownQuestion>>>;
  readonly activity: Readonly<Record<string, ShownActivity>>;
  readonly models: Readonly<Record<string, ShownModel>>;
  /** How full each conversation's context is, from the gateway; absent while it doesn't know. */
  readonly contexts: Readonly<Record<string, ConversationContext>>;
  /** The departments, the same on every device. Null until `departments.get` answers. */
  readonly layout: DepartmentLayout | null;
  readonly rules: ReadonlyArray<NotifyRule> | null;
  /** The gateway's welcome lists feature `alerts`. Older gateways have no lab alerts. */
  readonly alertsAvailable: boolean;
  /** Null until `alerts.list` and `alert.rules.get` answer. */
  readonly alerts: ReadonlyArray<Alert> | null;
  readonly alertRules: ReadonlyArray<AlertRule> | null;
  readonly paddock: PaddockStatus | null;
  /** Object URLs of attachment bytes fetched or sent, by attachment id. */
  readonly attachmentUrls: Readonly<Record<string, string>>;
  /** Keyed by "bots", `conversationsLoad(botId)` or `historyLoad(ref)`. */
  readonly loadErrors: Readonly<Record<string, string>>;
}

export const EMPTY_BOTS_SNAPSHOT: BotsSnapshot = {
  connection: { status: "idle" },
  bots: null,
  conversations: {},
  views: {},
  approvals: {},
  questions: {},
  activity: {},
  models: {},
  contexts: {},
  layout: null,
  rules: null,
  alertsAvailable: false,
  alerts: null,
  alertRules: null,
  paddock: null,
  attachmentUrls: {},
  loadErrors: {},
};

export const EMPTY_VIEW: ConversationView = { messages: [], olderCursor: null, loading: null };

export function conversationKey(ref: ConversationRef): string {
  return `${ref.botId}\u0000${ref.conversationId}`;
}

export const conversationsLoad = (botId: string) => `conversations:${botId}`;
export const historyLoad = (ref: ConversationRef) => `history:${conversationKey(ref)}`;

export function setLoadError(snapshot: BotsSnapshot, key: string, error: string | null) {
  if ((snapshot.loadErrors[key] ?? null) === error) return snapshot;
  const { [key]: _cleared, ...rest } = snapshot.loadErrors;
  return { ...snapshot, loadErrors: error === null ? rest : { ...rest, [key]: error } };
}

export function isBotId(id: string): boolean {
  return BOT_ID_PATTERN.test(id);
}

/** The id a display name suggests: "Ops Bot 2" is `ops-bot-2`. Accents drop to their letter, anything
 * else that isn't a letter or digit becomes one dash, and a leading digit or dash is cut. Empty when
 * nothing usable is left. */
export function botIdFromName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^[^a-z]+/, "")
    .slice(0, 32)
    .replace(/-+$/, "");
}

/** A `bot` event or a `bot.*` result. Before `bots.list` answers there is no list to add to. */
export function upsertBot(snapshot: BotsSnapshot, bot: Bot): BotsSnapshot {
  return snapshot.bots ? { ...snapshot, bots: upsertById(snapshot.bots, bot) } : snapshot;
}

/** The list entry for a `bot.*` result, keeping what the list has: unread, presence, preview. */
export function botFromDetail(snapshot: BotsSnapshot, detail: BotDetail): Bot {
  const listed = snapshot.bots?.find((bot) => bot.id === detail.id);
  return { unreadCount: 0, ...listed, id: detail.id, name: detail.name, avatar: detail.avatar };
}

/** Drops a deleted bot and everything kept for its conversations. */
export function withoutBot(snapshot: BotsSnapshot, botId: string): BotsSnapshot {
  const prefix = conversationKey({ botId, conversationId: "" });
  const drop = <T>(byKey: Readonly<Record<string, T>>) =>
    Object.fromEntries(Object.entries(byKey).filter(([key]) => !key.startsWith(prefix)));
  const { [botId]: _conversations, ...conversations } = snapshot.conversations;
  return {
    ...snapshot,
    bots: snapshot.bots?.filter((bot) => bot.id !== botId) ?? null,
    conversations,
    views: drop(snapshot.views),
    approvals: drop(snapshot.approvals),
    questions: drop(snapshot.questions),
    activity: drop(snapshot.activity),
    models: drop(snapshot.models),
    contexts: drop(snapshot.contexts),
    loadErrors: Object.fromEntries(
      Object.entries(snapshot.loadErrors).filter(
        ([key]) => key !== conversationsLoad(botId) && !key.startsWith(`history:${prefix}`),
      ),
    ),
  };
}

/** Drops a deleted conversation and everything kept for it. */
export function withoutConversation(snapshot: BotsSnapshot, ref: ConversationRef): BotsSnapshot {
  const key = conversationKey(ref);
  const drop = <T>(byKey: Readonly<Record<string, T>>) => {
    const { [key]: _dropped, ...rest } = byKey;
    return rest;
  };
  const list = snapshot.conversations[ref.botId];
  const { [historyLoad(ref)]: _error, ...loadErrors } = snapshot.loadErrors;
  return {
    ...snapshot,
    conversations: list
      ? {
          ...snapshot.conversations,
          [ref.botId]: list.filter((c) => c.id !== ref.conversationId),
        }
      : snapshot.conversations,
    views: drop(snapshot.views),
    approvals: drop(snapshot.approvals),
    questions: drop(snapshot.questions),
    activity: drop(snapshot.activity),
    models: drop(snapshot.models),
    contexts: drop(snapshot.contexts),
    loadErrors,
  };
}

/** Null drops the figures: after a compaction the old ones would be wrong. */
export function withContext(
  snapshot: BotsSnapshot,
  ref: ConversationRef,
  context: ConversationContext | null,
): BotsSnapshot {
  const key = conversationKey(ref);
  const { [key]: _old, ...rest } = snapshot.contexts;
  return { ...snapshot, contexts: context ? { ...rest, [key]: context } : rest };
}

type Previewed = { readonly lastMessage?: Message | null; readonly updatedAt?: string | null };

/** The preview moves only forward, or for the same message (a finished stream, an edit). */
function withLatest<T extends Previewed>(
  entry: T,
  lastMessage: Message | null,
  updatedAt: string,
): T {
  const current = entry.updatedAt ?? "";
  const same = lastMessage !== null && entry.lastMessage?.id === lastMessage.id;
  if (!same && current > updatedAt) return entry;
  return { ...entry, lastMessage, updatedAt: current > updatedAt ? current : updatedAt };
}

function withBotLatest(
  snapshot: BotsSnapshot,
  botId: string,
  lastMessage: Message | null,
  updatedAt: string,
): BotsSnapshot {
  if (!snapshot.bots) return snapshot;
  return {
    ...snapshot,
    bots: snapshot.bots.map((bot) =>
      bot.id === botId ? withLatest(bot, lastMessage, updatedAt) : bot,
    ),
  };
}

const newestFirst = (a: Conversation, b: Conversation) => b.updatedAt.localeCompare(a.updatedAt);

/** Seeds activity from conversations, for a turn that started before this window connected. */
export function activityFrom(
  current: BotsSnapshot["activity"],
  conversations: ReadonlyArray<Conversation>,
): BotsSnapshot["activity"] {
  const next = { ...current };
  for (const conversation of conversations) {
    const key = conversationKey({ botId: conversation.botId, conversationId: conversation.id });
    if (next[key]?.state !== conversation.activity) {
      next[key] = activityAfter(next[key], conversation.activity, null);
    }
  }
  return next;
}

function activityAfter(
  previous: ShownActivity | undefined,
  state: ActivityState,
  status: string | null,
): ShownActivity {
  if (state === "idle") return { state, status, since: null };
  const since = previous?.state === "working" ? previous.since : new Date().toISOString();
  return { state, status, since };
}

function upsertById<T extends { readonly id: string }>(
  list: ReadonlyArray<T>,
  next: T,
): ReadonlyArray<T> {
  const index = list.findIndex((entry) => entry.id === next.id);
  return index === -1 ? [...list, next] : list.map((entry, i) => (i === index ? next : entry));
}

/** Also matches by `clientMessageId`, so the gateway's echo replaces our unsent copy. */
export function upsertMessage(
  messages: ReadonlyArray<ShownMessage>,
  message: ShownMessage,
): ReadonlyArray<ShownMessage> {
  const index = messages.findIndex(
    (entry) =>
      entry.id === message.id ||
      (message.clientMessageId !== undefined && entry.clientMessageId === message.clientMessageId),
  );
  if (index === -1) return [...messages, message];
  return messages.map((entry, i) => (i === index ? message : entry));
}

export function updateMessages(
  snapshot: BotsSnapshot,
  ref: ConversationRef,
  change: (messages: ReadonlyArray<ShownMessage>) => ReadonlyArray<ShownMessage>,
): BotsSnapshot {
  const key = conversationKey(ref);
  const view = snapshot.views[key] ?? EMPTY_VIEW;
  return {
    ...snapshot,
    views: { ...snapshot.views, [key]: { ...view, messages: change(view.messages) } },
  };
}

/** Messages for a conversation nobody opened arrive with its first `history.get`. */
function updateOpenView(
  snapshot: BotsSnapshot,
  ref: ConversationRef,
  change: (messages: ReadonlyArray<ShownMessage>) => ReadonlyArray<ShownMessage>,
): BotsSnapshot {
  return snapshot.views[conversationKey(ref)] ? updateMessages(snapshot, ref, change) : snapshot;
}

export function settleCard(
  snapshot: BotsSnapshot,
  kind: "approvals" | "questions",
  ref: ConversationRef,
  id: string,
  outcome: ApprovalOutcome | QuestionOutcome,
): BotsSnapshot {
  const key = conversationKey(ref);
  const list = snapshot[kind][key];
  if (!list) return snapshot;
  return {
    ...snapshot,
    [kind]: {
      ...snapshot[kind],
      [key]: list.map((card) => (card.id === id ? { ...card, outcome } : card)),
    },
  };
}

function withCard<T extends ConversationRef & { readonly id: string }>(
  byKey: Readonly<Record<string, ReadonlyArray<T>>>,
  card: T,
): Readonly<Record<string, ReadonlyArray<T>>> {
  const key = conversationKey(card);
  return { ...byKey, [key]: upsertById(byKey[key] ?? [], card) };
}

export function applyEvent(snapshot: BotsSnapshot, frame: EventFrame): BotsSnapshot {
  switch (frame.event) {
    case "message": {
      const { message } = frame.data;
      // Previews follow `conversation` events: the gateway's lastMessage skips a turn's work.
      return updateOpenView(snapshot, message, (messages) =>
        upsertMessage(messages, { ...message, status: "final" }),
      );
    }
    case "message.delta": {
      const delta = frame.data;
      return updateOpenView(snapshot, delta, (messages) => {
        const draft = messages.find((entry) => entry.id === delta.messageId);
        if (draft && draft.status !== "streaming") return messages;
        const text = applyDelta(draft?.text ?? "", delta);
        // A delta was missed. The final `message` event carries the whole text.
        if (text === null) return messages;
        return upsertMessage(messages, {
          role: "assistant",
          source: "chat",
          attachments: [],
          createdAt: new Date().toISOString(),
          ...draft,
          id: delta.messageId,
          botId: delta.botId,
          conversationId: delta.conversationId,
          text,
          status: "streaming",
        });
      });
    }
    case "message.deleted":
      return updateOpenView(snapshot, frame.data, (messages) =>
        messages.filter((entry) => entry.id !== frame.data.messageId),
      );
    case "conversation": {
      const { conversation } = frame.data;
      const { botId, lastMessage, updatedAt } = conversation;
      const next = {
        ...withBotLatest(snapshot, botId, lastMessage, updatedAt),
        activity: activityFrom(snapshot.activity, [conversation]),
      };
      const list = next.conversations[botId];
      if (!list) return next;
      return {
        ...next,
        conversations: {
          ...next.conversations,
          [botId]: upsertById(list, conversation).toSorted(newestFirst),
        },
      };
    }
    case "conversation.deleted":
      return withoutConversation(snapshot, frame.data);
    case "activity": {
      const key = conversationKey(frame.data);
      const { state, status } = frame.data;
      return {
        ...snapshot,
        activity: {
          ...snapshot.activity,
          [key]: activityAfter(snapshot.activity[key], state, status),
        },
      };
    }
    case "approval.requested":
      return {
        ...snapshot,
        approvals: withCard(snapshot.approvals, { ...frame.data.approval, outcome: null }),
      };
    case "approval.resolved":
      return settleCard(
        snapshot,
        "approvals",
        frame.data,
        frame.data.approvalId,
        frame.data.outcome,
      );
    case "question.requested":
      return {
        ...snapshot,
        questions: withCard(snapshot.questions, { ...frame.data.question, outcome: null }),
      };
    case "question.resolved":
      return settleCard(
        snapshot,
        "questions",
        frame.data,
        frame.data.questionId,
        frame.data.outcome,
      );
    case "unread":
      return applyUnread(snapshot, frame.data);
    case "notify.rules":
      return { ...snapshot, rules: frame.data.rules };
    case "model": {
      const key = conversationKey(frame.data);
      const providers = snapshot.models[key]?.providers ?? null;
      return {
        ...snapshot,
        models: { ...snapshot.models, [key]: { current: frame.data.current, providers } },
      };
    }
    case "bot":
      return upsertBot(snapshot, frame.data.bot);
    case "bot.deleted":
      return withoutBot(snapshot, frame.data.botId);
    case "alert":
      return { ...snapshot, alerts: upsertAlert(snapshot.alerts, frame.data.alert) };
    case "alert.rules":
      return { ...snapshot, alertRules: frame.data.rules };
    case "paddock":
      return { ...snapshot, paddock: frame.data.paddock };
    case "departments":
      return { ...snapshot, layout: frame.data };
    case "context":
      return withContext(snapshot, frame.data, frame.data.context);
  }
}

export function applyUnread(
  snapshot: BotsSnapshot,
  unread: ConversationRef & { readonly unreadCount: number; readonly botUnreadCount: number },
): BotsSnapshot {
  const list = snapshot.conversations[unread.botId];
  return {
    ...snapshot,
    bots:
      snapshot.bots?.map((bot) =>
        bot.id === unread.botId ? { ...bot, unreadCount: unread.botUnreadCount } : bot,
      ) ?? null,
    conversations: list
      ? {
          ...snapshot.conversations,
          [unread.botId]: list.map((conversation) =>
            conversation.id === unread.conversationId
              ? { ...conversation, unreadCount: unread.unreadCount }
              : conversation,
          ),
        }
      : snapshot.conversations,
  };
}

/**
 * An older page goes on top. The latest page replaces what was shown when it was asked for:
 * what arrived since stays, and so do our unsent messages the gateway didn't store.
 */
export function applyHistoryPage(
  snapshot: BotsSnapshot,
  ref: ConversationRef,
  page: { readonly messages: ReadonlyArray<Message>; readonly nextCursor: string | null },
  older: boolean,
  shownWhenRequested: ReadonlySet<string> = new Set(),
): BotsSnapshot {
  const key = conversationKey(ref);
  const current = snapshot.views[key]?.messages ?? [];
  const paged = page.messages.map((message): ShownMessage => ({ ...message, status: "final" }));
  const pagedIds = new Set(paged.map((message) => message.id));
  let messages: ReadonlyArray<ShownMessage>;
  if (older) {
    messages = [...paged.filter((m) => !current.some((c) => c.id === m.id)), ...current];
  } else {
    const pagedSends = new Set(paged.flatMap((m) => m.clientMessageId ?? []));
    const kept = current.filter((m) => {
      if (pagedIds.has(m.id)) return false;
      if (m.status === "sending" || m.status === "failed") {
        return m.clientMessageId === undefined || !pagedSends.has(m.clientMessageId);
      }
      return !shownWhenRequested.has(m.id);
    });
    messages = kept.reduce(upsertMessage, paged);
  }
  return {
    ...snapshot,
    views: { ...snapshot.views, [key]: { messages, olderCursor: page.nextCursor, loading: null } },
  };
}

export function setViewLoading(
  snapshot: BotsSnapshot,
  ref: ConversationRef,
  loading: ConversationView["loading"],
): BotsSnapshot {
  const key = conversationKey(ref);
  const view = snapshot.views[key] ?? EMPTY_VIEW;
  return { ...snapshot, views: { ...snapshot.views, [key]: { ...view, loading } } };
}

/** Pending cards replace the pending ones shown. Settled cards stay, with their outcome. */
export function applyPendingCards(
  snapshot: BotsSnapshot,
  cards: {
    readonly approvals: ReadonlyArray<ApprovalCard>;
    readonly questions: ReadonlyArray<QuestionCard>;
  },
): BotsSnapshot {
  const settledOnly = <T extends { readonly outcome: unknown }>(
    byKey: Readonly<Record<string, ReadonlyArray<T>>>,
  ) =>
    Object.fromEntries(
      Object.entries(byKey).map(([key, list]) => [key, list.filter((c) => c.outcome !== null)]),
    );
  return {
    ...snapshot,
    approvals: cards.approvals.reduce<BotsSnapshot["approvals"]>(
      (byKey, card) => withCard(byKey, { ...card, outcome: null }),
      settledOnly(snapshot.approvals),
    ),
    questions: cards.questions.reduce<BotsSnapshot["questions"]>(
      (byKey, card) => withCard(byKey, { ...card, outcome: null }),
      settledOnly(snapshot.questions),
    ),
  };
}

/** After a resume the gateway couldn't honor, drafts and activity may never finish. */
export function dropTransientState(snapshot: BotsSnapshot): BotsSnapshot {
  const views = Object.fromEntries(
    Object.entries(snapshot.views).map(([key, view]) => [
      key,
      { ...view, messages: view.messages.filter((m) => m.status !== "streaming") },
    ]),
  );
  return { ...snapshot, views, activity: {} };
}
