/**
 * The Bots section's view of a Hermes gateway: what the pages render and the events that change it.
 * This is UI vocabulary, not the wire format; a transport maps the gateway protocol onto it.
 */

export type BotId = string;
export type ConversationId = string;
export type ItemId = string;

export interface ConversationRef {
  readonly botId: BotId;
  readonly conversationId: ConversationId;
}

export interface Bot {
  readonly id: BotId;
  readonly name: string;
  readonly unreadCount: number;
}

export interface Conversation {
  readonly id: ConversationId;
  readonly botId: BotId;
  readonly title: string;
  /** ISO timestamp of the latest item. */
  readonly updatedAt: string;
  readonly unreadCount: number;
  readonly preview?: string | undefined;
}

export type ApprovalChoice = "once" | "session" | "always" | "deny";

export interface BotQuestion {
  readonly id: string;
  readonly header: string;
  readonly question: string;
  readonly options: ReadonlyArray<{
    readonly label: string;
    readonly description?: string | undefined;
    readonly value?: string | undefined;
  }>;
  readonly multiSelect: boolean;
  readonly allowCustomAnswer: boolean;
}

export type QuestionAnswers = Readonly<Record<string, string | ReadonlyArray<string>>>;

export type ConversationItem =
  | {
      readonly kind: "user";
      readonly id: ItemId;
      readonly createdAt: string;
      readonly text: string;
    }
  | {
      readonly kind: "assistant";
      readonly id: ItemId;
      readonly createdAt: string;
      readonly text: string;
      readonly streaming: boolean;
      /** Set when a scheduled job delivered this message rather than a chat reply. */
      readonly scheduledJob?: string | undefined;
    }
  | {
      readonly kind: "approval";
      readonly id: ItemId;
      readonly createdAt: string;
      readonly title: string;
      /** The command or action awaiting approval, shown verbatim. */
      readonly detail: string;
      readonly choices: ReadonlyArray<ApprovalChoice>;
      readonly resolution: ApprovalChoice | null;
    }
  | {
      readonly kind: "question";
      readonly id: ItemId;
      readonly createdAt: string;
      readonly questions: ReadonlyArray<BotQuestion>;
      readonly answers: QuestionAnswers | null;
    };

export interface ConversationHistory {
  readonly items: ReadonlyArray<ConversationItem>;
  readonly hasOlder: boolean;
  readonly loading: "latest" | "older" | null;
}

export type BotsConnection =
  | { readonly status: "idle" }
  | { readonly status: "connecting" }
  | { readonly status: "connected" }
  | { readonly status: "error"; readonly message: string };

export interface BotsSnapshot {
  readonly connection: BotsConnection;
  /** Null until the gateway has listed its bots. */
  readonly bots: ReadonlyArray<Bot> | null;
  /** Per bot, null while its list is loading. */
  readonly conversations: Readonly<Record<BotId, ReadonlyArray<Conversation> | null>>;
  /** Keyed by `conversationKey`. */
  readonly histories: Readonly<Record<string, ConversationHistory>>;
}

export type BotsEvent =
  | { readonly type: "connection"; readonly connection: BotsConnection }
  | { readonly type: "bots"; readonly bots: ReadonlyArray<Bot> }
  | { readonly type: "bot"; readonly bot: Bot }
  | {
      readonly type: "conversations";
      readonly botId: BotId;
      readonly conversations: ReadonlyArray<Conversation>;
    }
  | { readonly type: "conversation"; readonly conversation: Conversation }
  | {
      readonly type: "history";
      readonly ref: ConversationRef;
      readonly items: ReadonlyArray<ConversationItem>;
      readonly hasOlder: boolean;
      /** The page ends just before this item; null for the latest page. */
      readonly before: ItemId | null;
    }
  | { readonly type: "item"; readonly ref: ConversationRef; readonly item: ConversationItem }
  | {
      readonly type: "delta";
      readonly ref: ConversationRef;
      readonly itemId: ItemId;
      readonly text: string;
    };

export const EMPTY_BOTS_SNAPSHOT: BotsSnapshot = {
  connection: { status: "idle" },
  bots: null,
  conversations: {},
  histories: {},
};

const EMPTY_HISTORY: ConversationHistory = { items: [], hasOlder: false, loading: null };

export function conversationKey(ref: ConversationRef): string {
  return `${ref.botId}\u0000${ref.conversationId}`;
}

function replaceById<T extends { readonly id: string }>(
  list: ReadonlyArray<T>,
  next: T,
  place: "start" | "end",
): ReadonlyArray<T> {
  const index = list.findIndex((entry) => entry.id === next.id);
  if (index === -1) return place === "start" ? [next, ...list] : [...list, next];
  return list.map((entry, i) => (i === index ? next : entry));
}

function sortConversations(list: ReadonlyArray<Conversation>): ReadonlyArray<Conversation> {
  return list.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function withHistory(
  snapshot: BotsSnapshot,
  ref: ConversationRef,
  update: (history: ConversationHistory) => ConversationHistory,
): BotsSnapshot {
  const key = conversationKey(ref);
  const history = snapshot.histories[key];
  if (!history) return snapshot;
  return { ...snapshot, histories: { ...snapshot.histories, [key]: update(history) } };
}

export function applyBotsEvent(snapshot: BotsSnapshot, event: BotsEvent): BotsSnapshot {
  switch (event.type) {
    case "connection":
      return { ...snapshot, connection: event.connection };
    case "bots":
      return { ...snapshot, bots: event.bots };
    case "bot":
      return { ...snapshot, bots: replaceById(snapshot.bots ?? [], event.bot, "end") };
    case "conversations":
      return {
        ...snapshot,
        conversations: {
          ...snapshot.conversations,
          [event.botId]: sortConversations(event.conversations),
        },
      };
    case "conversation": {
      const { botId } = event.conversation;
      const list = snapshot.conversations[botId];
      // A bot whose list was never asked for learns of the conversation when the list loads.
      if (!list) return snapshot;
      return {
        ...snapshot,
        conversations: {
          ...snapshot.conversations,
          [botId]: sortConversations(replaceById(list, event.conversation, "start")),
        },
      };
    }
    case "history": {
      const key = conversationKey(event.ref);
      const current = snapshot.histories[key] ?? EMPTY_HISTORY;
      let items: ReadonlyArray<ConversationItem>;
      if (event.before === null) {
        // The latest page replaces what was loaded, except items that arrived live after it.
        const paged = new Set(event.items.map((item) => item.id));
        const last = event.items.at(-1)?.createdAt ?? "";
        items = [
          ...event.items,
          ...current.items.filter((item) => !paged.has(item.id) && item.createdAt > last),
        ];
      } else {
        const known = new Set(current.items.map((item) => item.id));
        items = [...event.items.filter((item) => !known.has(item.id)), ...current.items];
      }
      return {
        ...snapshot,
        histories: {
          ...snapshot.histories,
          [key]: { items, hasOlder: event.hasOlder, loading: null },
        },
      };
    }
    case "item":
      return withHistory(snapshot, event.ref, (history) => ({
        ...history,
        items: replaceById(history.items, event.item, "end"),
      }));
    case "delta":
      return withHistory(snapshot, event.ref, (history) => ({
        ...history,
        items: history.items.map((item) =>
          item.id === event.itemId && item.kind === "assistant"
            ? { ...item, text: item.text + event.text }
            : item,
        ),
      }));
  }
}

/** Clears a conversation's unread count and takes it off its bot's. */
export function markConversationRead(snapshot: BotsSnapshot, ref: ConversationRef): BotsSnapshot {
  const list = snapshot.conversations[ref.botId];
  const conversation = list?.find((entry) => entry.id === ref.conversationId);
  if (!list || !conversation || conversation.unreadCount === 0) return snapshot;
  const cleared = conversation.unreadCount;
  return {
    ...snapshot,
    bots:
      snapshot.bots?.map((bot) =>
        bot.id === ref.botId
          ? { ...bot, unreadCount: Math.max(0, bot.unreadCount - cleared) }
          : bot,
      ) ?? null,
    conversations: {
      ...snapshot.conversations,
      [ref.botId]: list.map((entry) =>
        entry.id === ref.conversationId ? { ...entry, unreadCount: 0 } : entry,
      ),
    },
  };
}

export function setHistoryLoading(
  snapshot: BotsSnapshot,
  ref: ConversationRef,
  loading: "latest" | "older",
): BotsSnapshot {
  const key = conversationKey(ref);
  const current = snapshot.histories[key] ?? EMPTY_HISTORY;
  return { ...snapshot, histories: { ...snapshot.histories, [key]: { ...current, loading } } };
}
