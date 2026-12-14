import {
  RequestError,
  type ApprovalChoice,
  type GarageClient,
  type Op,
  type Params,
  type QuestionAnswer,
  type Result,
} from "@garage/protocol";

import { randomUUID } from "../lib/utils";
import {
  activityFrom,
  applyEvent,
  applyHistoryPage,
  applyPendingCards,
  applyUnread,
  conversationKey,
  conversationsLoad,
  dropTransientState,
  EMPTY_BOTS_SNAPSHOT,
  historyLoad,
  setLoadError,
  setViewLoading,
  upsertMessage,
  type BotsSnapshot,
  type ConversationRef,
  type ConversationView,
  type ShownMessage,
} from "./botsModel";

/** The part of the protocol client the store uses. Tests drive the real one over a fake socket. */
export type BotsClient = Pick<GarageClient, "connect" | "close" | "request" | "on" | "closeReason">;

/** What the Bots pages read and call. */
export interface BotsStore {
  readonly getSnapshot: () => BotsSnapshot;
  /** The first subscriber connects; the connection closes a little after the last one leaves. */
  readonly subscribe: (listener: () => void) => () => void;
  /** Loads the bots and pending cards once per connection the gateway could not resume. */
  readonly ensureBots: () => Promise<void>;
  /** Loads a bot's conversations, on the same terms. A failed load runs again when asked. */
  readonly ensureConversations: (botId: string) => Promise<void>;
  /** Loads a conversation's latest page, on the same terms. */
  readonly ensureHistory: (ref: ConversationRef) => Promise<void>;
  readonly loadOlder: (ref: ConversationRef) => Promise<void>;
  /** Creates a conversation, sends its first message and returns its id. */
  readonly startConversation: (botId: string, text: string) => Promise<string>;
  /** Shows the message at once; the gateway's echo replaces it. */
  readonly send: (ref: ConversationRef, text: string) => void;
  readonly retrySend: (ref: ConversationRef, clientMessageId: string) => void;
  readonly cancelTurn: (ref: ConversationRef) => Promise<void>;
  readonly respondToApproval: (
    ref: ConversationRef,
    approvalId: string,
    choice: ApprovalChoice,
  ) => Promise<void>;
  readonly answerQuestion: (
    ref: ConversationRef,
    questionId: string,
    answer: QuestionAnswer,
  ) => Promise<void>;
  /** Marks read up to `upTo`, the newest message shown, or the conversation's last one. */
  readonly markRead: (ref: ConversationRef, upTo?: string) => void;
  /** Starts over with a new connection, such as after the gateway refused this one. */
  readonly reconnect: () => void;
}

const HISTORY_PAGE = 50;
const CONVERSATION_PAGE = 200;
const EMPTY_VIEW: ConversationView = { messages: [], olderCursor: null, loading: null };
// Moving between pages unmounts one subscriber before the next mounts; keep the socket across it.
const DISCONNECT_GRACE_MS = 5_000;

export function createBotsStore(makeClient: () => BotsClient): BotsStore {
  let snapshot = EMPTY_BOTS_SNAPSHOT;
  const listeners = new Set<() => void>();
  let client: BotsClient | null = null;
  let stopTimer: ReturnType<typeof setTimeout> | null = null;
  // What this connection has loaded. Cleared when the gateway can't resume, so pages refetch.
  const requested = new Set<string>();
  // The message each conversation was last marked read up to, so a count the gateway keeps above
  // zero for a message not shown yet does not send the same read.mark again.
  const markedRead = new Map<string, string>();

  const update = (change: (current: BotsSnapshot) => BotsSnapshot) => {
    const next = change(snapshot);
    if (next === snapshot) return;
    snapshot = next;
    for (const listener of listeners) listener();
  };

  const request = <O extends Op>(op: O, params: Params<O>): Promise<Result<O>> =>
    client
      ? client.request(op, params)
      : Promise.reject(new RequestError("closed", "Not connected to the gateway"));

  /** Runs a load once per connection. A failure is shown, and asking again retries it. */
  const once = (key: string, load: () => Promise<void>): Promise<void> => {
    if (snapshot.connection.status !== "open" || requested.has(key)) return Promise.resolve();
    requested.add(key);
    update((s) => setLoadError(s, key, null));
    return load().catch((error: unknown) => {
      requested.delete(key);
      update((s) => setLoadError(s, key, error instanceof Error ? error.message : String(error)));
    });
  };

  const updateMessages = (
    current: BotsSnapshot,
    ref: ConversationRef,
    change: (messages: ReadonlyArray<ShownMessage>) => ReadonlyArray<ShownMessage>,
  ): BotsSnapshot => {
    const key = conversationKey(ref);
    const view = current.views[key] ?? EMPTY_VIEW;
    return {
      ...current,
      views: { ...current.views, [key]: { ...view, messages: change(view.messages) } },
    };
  };

  const dispatch = (ref: ConversationRef, message: ShownMessage) => {
    const clientMessageId = message.clientMessageId ?? "";
    update((s) =>
      updateMessages(s, ref, (messages) =>
        upsertMessage(messages, { ...message, status: "sending" }),
      ),
    );
    request("message.send", { ...ref, clientMessageId, text: message.text }).then(
      (result) =>
        update((s) =>
          updateMessages(s, ref, (messages) =>
            upsertMessage(messages, { ...result.message, status: "final" }),
          ),
        ),
      () =>
        update((s) =>
          updateMessages(s, ref, (messages) =>
            // The echo may have landed before the request failed; the stored copy wins.
            messages.map((m) =>
              m.clientMessageId === clientMessageId && m.status !== "final"
                ? { ...m, status: "failed" }
                : m,
            ),
          ),
        ),
    );
  };

  const send = (ref: ConversationRef, text: string) => {
    const clientMessageId = randomUUID();
    dispatch(ref, {
      id: `local:${clientMessageId}`,
      botId: ref.botId,
      conversationId: ref.conversationId,
      role: "user",
      source: "chat",
      text,
      createdAt: new Date().toISOString(),
      clientMessageId,
      status: "sending",
    });
  };

  const ensureBots = async () => {
    await Promise.all([
      once("bots", async () => {
        const { bots } = await request("bots.list", {});
        update((s) => ({ ...s, bots }));
      }),
      once("cards", async () => {
        const cards = await request("cards.list", {});
        update((s) => applyPendingCards(s, cards));
      }),
    ]);
  };

  const stop = () => {
    const current = client;
    client = null;
    current?.close();
    requested.clear();
    markedRead.clear();
  };

  const start = () => {
    const current = makeClient();
    client = current;
    current.on("state", (state) => {
      if (client !== current) return;
      update((s) => ({
        ...s,
        connection:
          state === "closed"
            ? { status: "refused", message: current.closeReason?.message ?? null }
            : { status: state },
      }));
    });
    current.on("ready", (welcome) => {
      if (client !== current || welcome.resumed) return;
      requested.clear();
      markedRead.clear();
      update(dropTransientState);
      void ensureBots();
    });
    current.on("event", (frame) => {
      if (client === current) update((s) => applyEvent(s, frame));
    });
    current.connect();
  };

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      if (stopTimer !== null) {
        clearTimeout(stopTimer);
        stopTimer = null;
      } else if (listeners.size === 1) {
        start();
      }
      return () => {
        if (!listeners.delete(listener) || listeners.size > 0) return;
        stopTimer = setTimeout(() => {
          stopTimer = null;
          stop();
          snapshot = EMPTY_BOTS_SNAPSHOT;
        }, DISCONNECT_GRACE_MS);
      };
    },
    ensureBots,
    ensureConversations: (botId) =>
      once(conversationsLoad(botId), async () => {
        if (!snapshot.conversations[botId]) {
          update((s) => ({ ...s, conversations: { ...s.conversations, [botId]: null } }));
        }
        const result = await request("conversations.list", { botId, limit: CONVERSATION_PAGE });
        update((s) => ({
          ...s,
          conversations: { ...s.conversations, [botId]: result.conversations },
          activity: activityFrom(s.activity, result.conversations),
        }));
      }),
    ensureHistory: (ref) =>
      once(historyLoad(ref), async () => {
        const shown = new Set(snapshot.views[conversationKey(ref)]?.messages.map((m) => m.id));
        update((s) => setViewLoading(s, ref, "latest"));
        try {
          const page = await request("history.get", { ...ref, limit: HISTORY_PAGE });
          update((s) => applyHistoryPage(s, ref, page, false, shown));
        } catch (error) {
          update((s) => setViewLoading(s, ref, null));
          throw error;
        }
      }),
    loadOlder: async (ref) => {
      const view = snapshot.views[conversationKey(ref)];
      const cursor = view?.olderCursor;
      if (snapshot.connection.status !== "open" || !cursor || view.loading !== null) return;
      update((s) => setViewLoading(s, ref, "older"));
      try {
        const page = await request("history.get", { ...ref, before: cursor, limit: HISTORY_PAGE });
        update((s) => applyHistoryPage(s, ref, page, true));
      } catch (error) {
        update((s) => setViewLoading(s, ref, null));
        console.warn("[bots] older history failed", error);
      }
    },
    startConversation: async (botId, text) => {
      const title = text.split("\n", 1)[0]!.trim().slice(0, 80);
      const { conversation } = await request("conversations.create", { botId, title });
      const ref = { botId, conversationId: conversation.id };
      // A new conversation has no history to fetch; its first message is on its way.
      requested.add(historyLoad(ref));
      update((s) => {
        const list = s.conversations[botId];
        return {
          ...s,
          conversations: list
            ? {
                ...s.conversations,
                [botId]: [conversation, ...list.filter((c) => c.id !== conversation.id)],
              }
            : s.conversations,
          views: { ...s.views, [conversationKey(ref)]: EMPTY_VIEW },
        };
      });
      send(ref, text);
      return conversation.id;
    },
    send,
    retrySend: (ref, clientMessageId) => {
      const failed = snapshot.views[conversationKey(ref)]?.messages.find(
        (m) => m.clientMessageId === clientMessageId && m.status === "failed",
      );
      if (failed) dispatch(ref, failed);
    },
    cancelTurn: async (ref) => {
      await request("turn.cancel", ref);
    },
    respondToApproval: async (ref, approvalId, choice) => {
      const { outcome } = await request("approval.respond", { ...ref, approvalId, choice });
      update((s) =>
        applyEvent(s, {
          type: "event",
          seq: 0,
          event: "approval.resolved",
          data: { ...ref, approvalId, outcome },
        }),
      );
    },
    answerQuestion: async (ref, questionId, answer) => {
      const { outcome } = await request("question.respond", { ...ref, questionId, answer });
      update((s) =>
        applyEvent(s, {
          type: "event",
          seq: 0,
          event: "question.resolved",
          data: { ...ref, questionId, outcome },
        }),
      );
    },
    markRead: (ref, upTo) => {
      const conversation = snapshot.conversations[ref.botId]?.find(
        (c) => c.id === ref.conversationId,
      );
      if (!conversation || conversation.unreadCount === 0) return;
      const messageId = upTo ?? conversation.lastMessage?.id;
      const key = conversationKey(ref);
      if (!messageId || markedRead.get(key) === messageId) return;
      markedRead.set(key, messageId);
      const botUnread = snapshot.bots?.find((bot) => bot.id === ref.botId)?.unreadCount ?? 0;
      update((s) =>
        applyUnread(s, {
          ...ref,
          unreadCount: 0,
          botUnreadCount: Math.max(0, botUnread - conversation.unreadCount),
        }),
      );
      request("read.mark", { ...ref, messageId }).then(
        (counts) => update((s) => applyUnread(s, { ...ref, ...counts })),
        (error: unknown) => {
          markedRead.delete(key);
          console.warn("[bots] read.mark failed", error);
        },
      );
    },
    reconnect: () => {
      if (!client) return;
      stop();
      update(() => EMPTY_BOTS_SNAPSHOT);
      start();
    },
  };
}
