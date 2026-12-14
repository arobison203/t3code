import {
  applyDelta,
  type ActivityState,
  type ApprovalCard,
  type ApprovalOutcome,
  type Bot,
  type Conversation,
  type EventFrame,
  type Message,
  type QuestionCard,
  type QuestionOutcome,
} from "@garage/protocol";

/** What the Bots pages render, built from the gateway's events and op results. */

export interface ConversationRef {
  readonly botId: string;
  readonly conversationId: string;
}

/**
 * - final: the gateway's stored state
 * - streaming: a draft built from `message.delta`s
 * - sending / failed: a message this window sent, before the gateway echoed it
 */
export type MessageStatus = "final" | "streaming" | "sending" | "failed";
export type ShownMessage = Message & { readonly status: MessageStatus };

export type ShownApproval = ApprovalCard & { readonly outcome: ApprovalOutcome | null };
export type ShownQuestion = QuestionCard & { readonly outcome: QuestionOutcome | null };

export interface ConversationView {
  /** Oldest first. */
  readonly messages: ReadonlyArray<ShownMessage>;
  /** Pass as `before` to page back; null once the start is loaded. */
  readonly olderCursor: string | null;
  readonly loading: "latest" | "older" | null;
}

export interface Activity {
  readonly state: ActivityState;
  readonly status: string | null;
}

export type BotsConnection =
  | { readonly status: "idle" | "connecting" | "open" | "reconnecting" }
  | { readonly status: "refused"; readonly message: string | null };

export interface BotsSnapshot {
  readonly connection: BotsConnection;
  /** Null until `bots.list` answers. */
  readonly bots: ReadonlyArray<Bot> | null;
  /** Per bot, most recently updated first; null while loading. */
  readonly conversations: Readonly<Record<string, ReadonlyArray<Conversation> | null>>;
  /** The rest are keyed by `conversationKey`. */
  readonly views: Readonly<Record<string, ConversationView>>;
  readonly approvals: Readonly<Record<string, ReadonlyArray<ShownApproval>>>;
  readonly questions: Readonly<Record<string, ReadonlyArray<ShownQuestion>>>;
  readonly activity: Readonly<Record<string, Activity>>;
  /** Why a load failed: "bots", `conversationsLoad(botId)` or `historyLoad(ref)`. */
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
  loadErrors: {},
};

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

const keyOf = (data: { botId: string; conversationId: string }) => conversationKey(data);

/** A conversation's own `activity` field, for a turn that started before this window saw it. */
export function activityFrom(
  current: Readonly<Record<string, Activity>>,
  conversations: ReadonlyArray<Conversation>,
): Readonly<Record<string, Activity>> {
  const next = { ...current };
  for (const conversation of conversations) {
    const key = conversationKey({ botId: conversation.botId, conversationId: conversation.id });
    if (next[key]?.state !== conversation.activity) {
      next[key] = { state: conversation.activity, status: null };
    }
  }
  return next;
}

function upsertById<T extends { readonly id: string }>(
  list: ReadonlyArray<T>,
  next: T,
): ReadonlyArray<T> {
  const index = list.findIndex((entry) => entry.id === next.id);
  return index === -1 ? [...list, next] : list.map((entry, i) => (i === index ? next : entry));
}

function byUpdatedAt(list: ReadonlyArray<Conversation>): ReadonlyArray<Conversation> {
  return list.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function updateView(
  snapshot: BotsSnapshot,
  key: string,
  update: (view: ConversationView) => ConversationView,
): BotsSnapshot {
  const view = snapshot.views[key];
  // A conversation nobody opened gets its messages from `history.get` when it is.
  if (!view) return snapshot;
  return { ...snapshot, views: { ...snapshot.views, [key]: update(view) } };
}

/** Upserts a message, replacing this window's pending copy when it is the echo of one. */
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

function settle<T extends { readonly id: string; readonly outcome: unknown }>(
  list: ReadonlyArray<T> | undefined,
  id: string,
  outcome: T["outcome"],
): ReadonlyArray<T> | undefined {
  return list?.map((card) => (card.id === id ? { ...card, outcome } : card));
}

export function applyEvent(snapshot: BotsSnapshot, frame: EventFrame): BotsSnapshot {
  switch (frame.event) {
    case "message": {
      const { message } = frame.data;
      return updateView(snapshot, keyOf(message), (view) => ({
        ...view,
        messages: upsertMessage(view.messages, { ...message, status: "final" }),
      }));
    }
    case "message.delta": {
      const delta = frame.data;
      return updateView(snapshot, keyOf(delta), (view) => {
        const draft = view.messages.find((entry) => entry.id === delta.messageId);
        if (draft && draft.status !== "streaming") return view;
        const text = applyDelta(draft?.text ?? "", delta);
        // A missed delta: keep what is shown; the final `message` event carries the whole text.
        if (text === null) return view;
        const next: ShownMessage = draft
          ? { ...draft, text }
          : {
              id: delta.messageId,
              botId: delta.botId,
              conversationId: delta.conversationId,
              role: "assistant",
              source: "chat",
              text,
              createdAt: new Date().toISOString(),
              status: "streaming",
            };
        return { ...view, messages: upsertMessage(view.messages, next) };
      });
    }
    case "message.deleted":
      return updateView(snapshot, keyOf(frame.data), (view) => ({
        ...view,
        messages: view.messages.filter((entry) => entry.id !== frame.data.messageId),
      }));
    case "conversation": {
      const { conversation } = frame.data;
      const activity = activityFrom(snapshot.activity, [conversation]);
      const list = snapshot.conversations[conversation.botId];
      if (!list) return { ...snapshot, activity };
      return {
        ...snapshot,
        activity,
        conversations: {
          ...snapshot.conversations,
          [conversation.botId]: byUpdatedAt(upsertById(list, conversation)),
        },
      };
    }
    case "activity": {
      const { state, status } = frame.data;
      return {
        ...snapshot,
        activity: { ...snapshot.activity, [keyOf(frame.data)]: { state, status } },
      };
    }
    case "approval.requested": {
      const { approval } = frame.data;
      const key = keyOf(approval);
      return {
        ...snapshot,
        approvals: {
          ...snapshot.approvals,
          [key]: upsertById(snapshot.approvals[key] ?? [], { ...approval, outcome: null }),
        },
      };
    }
    case "approval.resolved": {
      const key = keyOf(frame.data);
      const list = settle(snapshot.approvals[key], frame.data.approvalId, frame.data.outcome);
      return list ? { ...snapshot, approvals: { ...snapshot.approvals, [key]: list } } : snapshot;
    }
    case "question.requested": {
      const { question } = frame.data;
      const key = keyOf(question);
      return {
        ...snapshot,
        questions: {
          ...snapshot.questions,
          [key]: upsertById(snapshot.questions[key] ?? [], { ...question, outcome: null }),
        },
      };
    }
    case "question.resolved": {
      const key = keyOf(frame.data);
      const list = settle(snapshot.questions[key], frame.data.questionId, frame.data.outcome);
      return list ? { ...snapshot, questions: { ...snapshot.questions, [key]: list } } : snapshot;
    }
    case "unread":
      return applyUnread(snapshot, frame.data);
  }
}

export function applyUnread(
  snapshot: BotsSnapshot,
  unread: {
    readonly botId: string;
    readonly conversationId: string;
    readonly unreadCount: number;
    readonly botUnreadCount: number;
    readonly lastReadMessageId?: string | null;
  },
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
              ? {
                  ...conversation,
                  unreadCount: unread.unreadCount,
                  ...(unread.lastReadMessageId === undefined
                    ? {}
                    : { lastReadMessageId: unread.lastReadMessageId }),
                }
              : conversation,
          ),
        }
      : snapshot.conversations,
  };
}

/**
 * A page from `history.get`. An older page goes on top. The latest page replaces what was shown
 * when it was asked for, and keeps what arrived since and this window's unsent messages.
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
      // An unsent copy whose send the gateway stored anyway gives way to the stored one.
      if (m.status === "sending" || m.status === "failed") {
        return m.clientMessageId === undefined || !pagedSends.has(m.clientMessageId);
      }
      return !shownWhenRequested.has(m.id);
    });
    messages = kept.reduce(upsertMessage, paged as ReadonlyArray<ShownMessage>);
  }
  return {
    ...snapshot,
    views: {
      ...snapshot.views,
      [key]: { messages, olderCursor: page.nextCursor, loading: null },
    },
  };
}

export function setViewLoading(
  snapshot: BotsSnapshot,
  ref: ConversationRef,
  loading: "latest" | "older" | null,
): BotsSnapshot {
  const key = conversationKey(ref);
  const current = snapshot.views[key] ?? { messages: [], olderCursor: null, loading: null };
  return { ...snapshot, views: { ...snapshot.views, [key]: { ...current, loading } } };
}

/** Pending cards from `cards.list`. Cards this window saw settle stay, with their outcome. */
export function applyPendingCards(
  snapshot: BotsSnapshot,
  cards: {
    readonly approvals: ReadonlyArray<ApprovalCard>;
    readonly questions: ReadonlyArray<QuestionCard>;
  },
): BotsSnapshot {
  const merge = <T extends { readonly id: string; readonly outcome: unknown }>(
    current: Readonly<Record<string, ReadonlyArray<T>>>,
    pending: ReadonlyArray<Omit<T, "outcome"> & { botId: string; conversationId: string }>,
  ) => {
    const next: Record<string, ReadonlyArray<T>> = {};
    for (const [key, list] of Object.entries(current)) {
      const settled = list.filter((card) => card.outcome !== null);
      if (settled.length > 0) next[key] = settled;
    }
    for (const card of pending) {
      const key = keyOf(card);
      next[key] = upsertById(next[key] ?? [], { ...card, outcome: null } as unknown as T);
    }
    return next;
  };
  return {
    ...snapshot,
    approvals: merge(snapshot.approvals, cards.approvals),
    questions: merge(snapshot.questions, cards.questions),
  };
}

/** After a resume the gateway could not honor: drafts and activity may never finish. */
export function dropTransientState(snapshot: BotsSnapshot): BotsSnapshot {
  const views: Record<string, ConversationView> = {};
  for (const [key, view] of Object.entries(snapshot.views)) {
    views[key] = { ...view, messages: view.messages.filter((m) => m.status !== "streaming") };
  }
  return { ...snapshot, views, activity: {} };
}
