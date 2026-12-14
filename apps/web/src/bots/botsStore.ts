import {
  applyBotsEvent,
  conversationKey,
  EMPTY_BOTS_SNAPSHOT,
  markConversationRead,
  setHistoryLoading,
  type ApprovalChoice,
  type BotId,
  type BotsEvent,
  type BotsSnapshot,
  type ConversationId,
  type ConversationRef,
  type ItemId,
  type QuestionAnswers,
} from "./botsModel";

/**
 * The one thing a gateway client has to provide. Requests are fire-and-forget: the gateway answers
 * through `emit` (a `conversations` or `history` event, an `item` echo, `delta`s), so a reconnect
 * or a reply from another device lands the same way. Only starting a conversation returns a value,
 * because the page has to navigate to it.
 */
export interface BotsTransport {
  /** Connects and delivers events until the returned function runs. */
  readonly open: (emit: (event: BotsEvent) => void) => () => void;
  readonly listConversations: (botId: BotId) => void;
  /** Asks for the page ending just before `before`, or the latest page when it is null. */
  readonly loadHistory: (ref: ConversationRef, before: ItemId | null) => void;
  readonly startConversation: (botId: BotId, text: string) => Promise<ConversationId>;
  readonly send: (ref: ConversationRef, text: string) => void;
  readonly respondToApproval: (
    ref: ConversationRef,
    itemId: ItemId,
    choice: ApprovalChoice,
  ) => void;
  readonly answerQuestion: (ref: ConversationRef, itemId: ItemId, answers: QuestionAnswers) => void;
  readonly markRead: (ref: ConversationRef) => void;
}

/** What the Bots pages read and call. */
export interface BotsStore {
  readonly getSnapshot: () => BotsSnapshot;
  /** The first subscriber opens the connection and the last one closes it. */
  readonly subscribe: (listener: () => void) => () => void;
  /** Loads a bot's conversation list once per connection. */
  readonly ensureConversations: (botId: BotId) => void;
  /** Loads a conversation's latest page once per connection. */
  readonly ensureHistory: (ref: ConversationRef) => void;
  readonly loadOlder: (ref: ConversationRef) => void;
  readonly startConversation: (botId: BotId, text: string) => Promise<ConversationId>;
  readonly send: (ref: ConversationRef, text: string) => void;
  readonly respondToApproval: (
    ref: ConversationRef,
    itemId: ItemId,
    choice: ApprovalChoice,
  ) => void;
  readonly answerQuestion: (ref: ConversationRef, itemId: ItemId, answers: QuestionAnswers) => void;
  readonly markRead: (ref: ConversationRef) => void;
}

export function createBotsStore(transport: BotsTransport): BotsStore {
  let snapshot = EMPTY_BOTS_SNAPSHOT;
  const listeners = new Set<() => void>();
  let stop: (() => void) | null = null;
  // What this connection has asked for. Data from an earlier connection stays on screen until the
  // refetch replaces it.
  const requested = new Set<string>();

  const set = (next: BotsSnapshot) => {
    if (next === snapshot) return;
    snapshot = next;
    for (const listener of listeners) listener();
  };

  const emit = (event: BotsEvent) => {
    if (listeners.size === 0) return;
    if (event.type === "connection") requested.clear();
    set(applyBotsEvent(snapshot, event));
  };

  const connected = () => snapshot.connection.status === "connected";

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      if (listeners.size === 1) stop = transport.open(emit);
      return () => {
        if (!listeners.delete(listener) || listeners.size > 0) return;
        stop?.();
        stop = null;
        requested.clear();
        snapshot = EMPTY_BOTS_SNAPSHOT;
      };
    },
    ensureConversations: (botId) => {
      const key = `conversations:${botId}`;
      if (!connected() || requested.has(key)) return;
      requested.add(key);
      if (!snapshot.conversations[botId]) {
        set({ ...snapshot, conversations: { ...snapshot.conversations, [botId]: null } });
      }
      transport.listConversations(botId);
    },
    ensureHistory: (ref) => {
      const key = `history:${conversationKey(ref)}`;
      if (!connected() || requested.has(key)) return;
      requested.add(key);
      set(setHistoryLoading(snapshot, ref, "latest"));
      transport.loadHistory(ref, null);
    },
    loadOlder: (ref) => {
      const history = snapshot.histories[conversationKey(ref)];
      if (!connected() || !history || !history.hasOlder || history.loading !== null) return;
      set(setHistoryLoading(snapshot, ref, "older"));
      transport.loadHistory(ref, history.items[0]?.id ?? null);
    },
    startConversation: (botId, text) => transport.startConversation(botId, text),
    send: (ref, text) => transport.send(ref, text),
    respondToApproval: (ref, itemId, choice) => transport.respondToApproval(ref, itemId, choice),
    answerQuestion: (ref, itemId, answers) => transport.answerQuestion(ref, itemId, answers),
    markRead: (ref) => {
      const next = markConversationRead(snapshot, ref);
      if (next === snapshot) return;
      set(next);
      transport.markRead(ref);
    },
  };
}
