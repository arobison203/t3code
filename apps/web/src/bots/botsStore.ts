import {
  createClient,
  RequestError,
  type ApprovalChoice,
  type GarageClient,
  type Op,
  type Params,
  type QuestionAnswer,
  type Result,
} from "@garage/protocol";
import { useSyncExternalStore } from "react";

import { APP_VERSION } from "../branding";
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
  EMPTY_VIEW,
  historyLoad,
  setLoadError,
  setViewLoading,
  settleCard,
  updateMessages,
  upsertMessage,
  type BotsSnapshot,
  type ConversationRef,
  type ShownMessage,
} from "./botsModel";
import { useBotsConnectionSettings, type BotsConnectionSettings } from "./botsSettings";

const HISTORY_PAGE = 50;
const CONVERSATION_PAGE = 200;
// Moving between pages unmounts one subscriber before the next mounts; keep the socket across it.
const DISCONNECT_GRACE_MS = 5_000;

function createBotsStore(settings: BotsConnectionSettings) {
  let snapshot = EMPTY_BOTS_SNAPSHOT;
  const listeners = new Set<() => void>();
  let client: GarageClient | null = null;
  let stopTimer: ReturnType<typeof setTimeout> | null = null;
  // Loads done on this connection. Cleared when the gateway can't resume, so everything refetches.
  const requested = new Set<string>();
  // Per conversation, the message last marked read. The gateway can keep a count above zero for a
  // message not shown yet; without this, every count update would send the same read.mark again.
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

  /** Loads once per connection. A failure is shown, and calling again retries. */
  const once = (key: string, load: () => Promise<void>): Promise<void> => {
    if (snapshot.connection.status !== "open" || requested.has(key)) return Promise.resolve();
    requested.add(key);
    update((s) => setLoadError(s, key, null));
    return load().catch((error: unknown) => {
      requested.delete(key);
      update((s) => setLoadError(s, key, error instanceof Error ? error.message : String(error)));
    });
  };

  const dispatch = (ref: ConversationRef, message: ShownMessage) => {
    const clientMessageId = message.clientMessageId ?? "";
    const setMessage = (next: ShownMessage) =>
      update((s) => updateMessages(s, ref, (messages) => upsertMessage(messages, next)));
    setMessage({ ...message, status: "sending" });
    request("message.send", { ...ref, clientMessageId, text: message.text }).then(
      (result) => setMessage({ ...result.message, status: "final" }),
      () =>
        update((s) =>
          updateMessages(s, ref, (messages) =>
            // The echo can land before the request fails; the stored copy wins.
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
    client?.close();
    client = null;
    requested.clear();
    markedRead.clear();
  };

  const start = () => {
    const current = createClient({
      url: settings.url,
      token: settings.token,
      client: { name: "t3code-bots", version: APP_VERSION },
    });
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
    subscribe: (listener: () => void) => {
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
    ensureConversations: (botId: string) =>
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
    ensureHistory: (ref: ConversationRef) =>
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
    loadOlder: async (ref: ConversationRef) => {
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
    /** Creates a conversation, sends its first message and returns its id. */
    startConversation: async (botId: string, text: string) => {
      const title = text.split("\n", 1)[0]!.trim().slice(0, 80);
      const { conversation } = await request("conversations.create", { botId, title });
      const ref = { botId, conversationId: conversation.id };
      // Nothing to fetch yet, and a fetch could race the first message.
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
    retrySend: (ref: ConversationRef, clientMessageId: string) => {
      const failed = snapshot.views[conversationKey(ref)]?.messages.find(
        (m) => m.clientMessageId === clientMessageId && m.status === "failed",
      );
      if (failed) dispatch(ref, failed);
    },
    cancelTurn: async (ref: ConversationRef) => {
      await request("turn.cancel", ref);
    },
    respondToApproval: async (ref: ConversationRef, approvalId: string, choice: ApprovalChoice) => {
      const { outcome } = await request("approval.respond", { ...ref, approvalId, choice });
      update((s) => settleCard(s, "approvals", ref, approvalId, outcome));
    },
    answerQuestion: async (ref: ConversationRef, questionId: string, answer: QuestionAnswer) => {
      const { outcome } = await request("question.respond", { ...ref, questionId, answer });
      update((s) => settleCard(s, "questions", ref, questionId, outcome));
    },
    /** Marks read up to `upTo` (the newest message shown), else the conversation's last one. */
    markRead: (ref: ConversationRef, upTo: string | undefined) => {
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
    /** After a refusal the client stops for good; this starts a new one. */
    reconnect: () => {
      if (!client) return;
      stop();
      update(() => EMPTY_BOTS_SNAPSHOT);
      start();
    },
  };
}

export type BotsStore = ReturnType<typeof createBotsStore>;

let current: { readonly key: string; readonly store: BotsStore } | null = null;

function storeFor(settings: BotsConnectionSettings): BotsStore {
  const key = JSON.stringify([settings.url, settings.token]);
  if (current?.key !== key) current = { key, store: createBotsStore(settings) };
  return current.store;
}

/** The store for the saved gateway settings, or null until they are entered. */
export function useBotsStore(): BotsStore | null {
  const [settings] = useBotsConnectionSettings();
  return settings ? storeFor(settings) : null;
}

const subscribeNothing = () => () => {};

/**
 * Subscribing keeps the connection open. `select` must return a primitive or a part of the
 * snapshot as is, so a streaming reply re-renders only what reads that conversation.
 */
export function useBotsSnapshot<T>(store: BotsStore | null, select: (snapshot: BotsSnapshot) => T) {
  const read = () => select(store?.getSnapshot() ?? EMPTY_BOTS_SNAPSHOT);
  return useSyncExternalStore(store?.subscribe ?? subscribeNothing, read, read);
}
