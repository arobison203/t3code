import {
  createClient,
  RequestError,
  type Alert,
  type AlertRule,
  type ApprovalChoice,
  type Attachment,
  type AttachmentUpload,
  type BotDetail,
  type DepartmentLayout,
  type GarageClient,
  type Message,
  type ModelRef,
  type Notify,
  type NotifyRule,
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
  botFromDetail,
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
  upsertBot,
  upsertMessage,
  withContext,
  withoutBot,
  withoutConversation,
  type BotsSnapshot,
  type ConversationRef,
  type ShownMessage,
} from "./botsModel";
import { useBotDraftStore } from "./botDraftStore";
import { useBotsConnectionSettings, type BotsConnectionSettings } from "./botsSettings";

const HISTORY_PAGE = 50;
const CONVERSATION_PAGE = 200;
// Moving between pages unmounts one subscriber before the next mounts; keep the socket across it.
const DISCONNECT_GRACE_MS = 5_000;

function toUpload(file: File): Promise<AttachmentUpload> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      resolve({
        name: file.name,
        mimeType: file.type || "application/octet-stream",
        data: dataUrl.slice(dataUrl.indexOf(",") + 1),
      });
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function base64Blob(data: string, mimeType: string): Blob {
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  return new Blob([bytes], { type: mimeType });
}

export type BotNotification = { readonly message: Message; readonly notify: Notify };
export type AlertNotification = { readonly alert: Alert; readonly notify: Notify };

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
  const notifyListeners = new Set<(notification: BotNotification) => void>();
  const alertNotifyListeners = new Set<(notification: AlertNotification) => void>();
  // Files of sends not yet stored, by clientMessageId, so a retry sends them again.
  const pendingUploads = new Map<string, ReadonlyArray<AttachmentUpload>>();
  const attachmentLoads = new Map<string, Promise<string>>();
  const botDeletedListeners = new Set<(botId: string) => void>();
  const conversationDeletedListeners = new Set<(ref: ConversationRef) => void>();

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
    const uploads = pendingUploads.get(clientMessageId) ?? [];
    request("message.send", {
      ...ref,
      clientMessageId,
      text: message.text,
      ...(uploads.length > 0 ? { attachments: [...uploads] } : {}),
    }).then(
      (result) => {
        pendingUploads.delete(clientMessageId);
        // The stored copies get new ids; their bytes are the ones already shown.
        const urls = Object.fromEntries(
          result.message.attachments.flatMap((attachment, index) => {
            const url = snapshot.attachmentUrls[message.attachments[index]?.id ?? ""];
            return url ? [[attachment.id, url]] : [];
          }),
        );
        update((s) => ({ ...s, attachmentUrls: { ...s.attachmentUrls, ...urls } }));
        setMessage({ ...result.message, status: "final" });
      },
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

  /** Rejects when a file can't be read, before anything is shown. */
  const send = async (ref: ConversationRef, text: string, files: ReadonlyArray<File> = []) => {
    const clientMessageId = randomUUID();
    pendingUploads.set(clientMessageId, await Promise.all(files.map(toUpload)));
    const attachments: Attachment[] = files.map((file, index) => ({
      id: `local:${clientMessageId}:${index}`,
      name: file.name,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
    }));
    const urls = Object.fromEntries(
      attachments.map((attachment, index) => [attachment.id, URL.createObjectURL(files[index]!)]),
    );
    update((s) => ({ ...s, attachmentUrls: { ...s.attachmentUrls, ...urls } }));
    dispatch(ref, {
      id: `local:${clientMessageId}`,
      botId: ref.botId,
      conversationId: ref.conversationId,
      role: "user",
      source: "chat",
      text,
      attachments,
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
      once("rules", async () => {
        const { rules } = await request("notify.rules.get", {});
        update((s) => ({ ...s, rules }));
      }),
      once("layout", async () => {
        const layout = await request("departments.get", {});
        update((s) => ({ ...s, layout }));
      }),
    ]);
  };

  /** Lab alerts, when the gateway has them. */
  const ensureAlerts = async () => {
    if (!snapshot.alertsAvailable) return;
    await Promise.all([
      once("alerts", async () => {
        const { alerts, paddock } = await request("alerts.list", {});
        update((s) => ({ ...s, alerts, paddock }));
      }),
      once("alertRules", async () => {
        const { rules } = await request("alert.rules.get", {});
        update((s) => ({ ...s, alertRules: rules }));
      }),
    ]);
  };

  const setAlertRules = async (rules: ReadonlyArray<AlertRule>) => {
    const previous = snapshot.alertRules;
    update((s) => ({ ...s, alertRules: rules }));
    try {
      const result = await request("alert.rules.set", { rules: [...rules] });
      update((s) => ({ ...s, alertRules: result.rules }));
    } catch (error) {
      update((s) => ({ ...s, alertRules: previous }));
      throw error;
    }
  };

  const setCurrentModel = (ref: ConversationRef, current: ModelRef) =>
    update((s) => {
      const key = conversationKey(ref);
      const providers = s.models[key]?.providers ?? null;
      return { ...s, models: { ...s.models, [key]: { current, providers } } };
    });

  const keepBot = ({ bot }: { bot: BotDetail }) => {
    update((s) => upsertBot(s, botFromDetail(s, bot)));
    return bot;
  };

  /** From our own `bot.delete` and from the event it causes; listeners hear it once. */
  const removeBot = (botId: string) => {
    const shown = snapshot.bots?.some((bot) => bot.id === botId) ?? true;
    const prefix = conversationKey({ botId, conversationId: "" });
    for (const key of requested) {
      if (
        key === conversationsLoad(botId) ||
        key.startsWith(`history:${prefix}`) ||
        key.startsWith(`model:${prefix}`)
      ) {
        requested.delete(key);
      }
    }
    for (const key of markedRead.keys()) if (key.startsWith(prefix)) markedRead.delete(key);
    update((s) => withoutBot(s, botId));
    if (shown) for (const listener of botDeletedListeners) listener(botId);
  };

  /** From our own `conversation.delete` and from the event it causes; listeners hear it once. */
  const removeConversation = (ref: ConversationRef) => {
    const key = conversationKey(ref);
    const shown =
      (snapshot.conversations[ref.botId]?.some((c) => c.id === ref.conversationId) ?? false) ||
      key in snapshot.views;
    requested.delete(historyLoad(ref));
    requested.delete(`model:${key}`);
    markedRead.delete(key);
    useBotDraftStore.getState().setDraft(key, "");
    update((s) => withoutConversation(s, ref));
    if (shown) for (const listener of conversationDeletedListeners) listener(ref);
  };

  const stop = () => {
    client?.close();
    client = null;
    requested.clear();
    markedRead.clear();
    attachmentLoads.clear();
    for (const url of Object.values(snapshot.attachmentUrls)) URL.revokeObjectURL(url);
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
      if (client !== current) return;
      const alertsAvailable = welcome.features.includes("alerts");
      update((s) => (s.alertsAvailable === alertsAvailable ? s : { ...s, alertsAvailable }));
      if (welcome.resumed) return;
      requested.clear();
      markedRead.clear();
      update(dropTransientState);
      void ensureBots();
      void ensureAlerts();
    });
    current.on("event", (frame) => {
      if (client !== current) return;
      if (frame.event === "bot.deleted") {
        removeBot(frame.data.botId);
        return;
      }
      if (frame.event === "conversation.deleted") {
        removeConversation(frame.data);
        return;
      }
      update((s) => applyEvent(s, frame));
      if (frame.event === "message" && frame.data.notify) {
        const notification = { message: frame.data.message, notify: frame.data.notify };
        for (const listener of notifyListeners) listener(notification);
      }
      if (frame.event === "alert" && frame.data.notify) {
        const notification = { alert: frame.data.alert, notify: frame.data.notify };
        for (const listener of alertNotifyListeners) listener(notification);
      }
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
    startConversation: async (botId: string, text: string, files: ReadonlyArray<File>) => {
      const title =
        text.split("\n", 1)[0]!.trim().slice(0, 80) || (files[0]?.name.slice(0, 80) ?? "");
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
      await send(ref, text, files);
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
    ensureModel: (ref: ConversationRef) =>
      once(`model:${conversationKey(ref)}`, async () => {
        const result = await request("model.get", ref);
        update((s) => ({ ...s, models: { ...s.models, [conversationKey(ref)]: result } }));
      }),
    /** Shows the pick at once; the `model` event that follows says what Hermes switched to. */
    setModel: async (ref: ConversationRef, next: ModelRef) => {
      const previous = snapshot.models[conversationKey(ref)]?.current;
      setCurrentModel(ref, next);
      try {
        await request("model.set", { ...ref, ...next });
      } catch (error) {
        if (previous) setCurrentModel(ref, previous);
        throw error;
      }
    },
    setRules: async (rules: ReadonlyArray<NotifyRule>) => {
      const previous = snapshot.rules;
      update((s) => ({ ...s, rules }));
      try {
        const result = await request("notify.rules.set", { rules: [...rules] });
        update((s) => ({ ...s, rules: result.rules }));
      } catch (error) {
        update((s) => ({ ...s, rules: previous }));
        throw error;
      }
    },
    /** Shows the new layout at once; on failure, puts back what the gateway has. */
    setLayout: async (layout: DepartmentLayout) => {
      const previous = snapshot.layout;
      update((s) => ({ ...s, layout }));
      try {
        const saved = await request("departments.set", layout);
        update((s) => ({ ...s, layout: saved }));
      } catch (error) {
        update((s) => ({ ...s, layout: previous }));
        throw error;
      }
    },
    /** The context figures before the conversation's next turn sends them. */
    loadContext: async (ref: ConversationRef) => {
      const { context } = await request("conversation.context", ref);
      update((s) => withContext(s, ref, context));
    },
    // What a bot did on its own. Read when shown; nothing here is kept.
    cronJobs: async (botId: string) => (await request("cron.list", { botId })).jobs,
    runs: async (botId: string, limit = 30) => (await request("runs.list", { botId, limit })).runs,
    watchers: async (botId: string) => (await request("watchers.list", { botId })).watchers,
    runTranscript: async (botId: string, sessionId: string) =>
      (await request("run.transcript", { botId, sessionId })).messages,
    runForMessage: async (ref: ConversationRef, messageId: string) =>
      (await request("run.forMessage", { ...ref, messageId })).sessionId,
    setAlertRules,
    /** "Ring for this…" and "Stop ringing for this": the new rule goes first, so it wins. */
    addAlertRuleFirst: async (rule: AlertRule) => {
      if (!snapshot.alertRules) throw new Error("The alert rules haven't loaded yet.");
      await setAlertRules([rule, ...snapshot.alertRules]);
    },
    /** An object URL for the attachment's bytes, fetched once per connection. */
    attachmentUrl: (attachmentId: string): Promise<string> => {
      const known = snapshot.attachmentUrls[attachmentId];
      if (known) return Promise.resolve(known);
      let load = attachmentLoads.get(attachmentId);
      if (!load) {
        load = request("attachment.get", { attachmentId }).then(({ attachment, data }) => {
          const url = URL.createObjectURL(base64Blob(data, attachment.mimeType));
          update((s) => ({ ...s, attachmentUrls: { ...s.attachmentUrls, [attachmentId]: url } }));
          return url;
        });
        load.catch(() => attachmentLoads.delete(attachmentId));
        attachmentLoads.set(attachmentId, load);
      }
      return load;
    },
    describeBot: async (botId: string) => (await request("bot.describe", { botId })).bot,
    createBot: async (params: Params<"bot.create">) => keepBot(await request("bot.create", params)),
    configureBot: async (params: Params<"bot.configure">) =>
      keepBot(await request("bot.configure", params)),
    setBotAvatar: async (botId: string, avatarDataUrl: string | null) =>
      keepBot(await request("bot.avatar", { botId, avatarDataUrl })),
    deleteBot: async (botId: string) => {
      await request("bot.delete", { botId });
      removeBot(botId);
    },
    deleteConversation: async (ref: ConversationRef) => {
      await request("conversation.delete", ref);
      removeConversation(ref);
    },
    /** Hermes's `/new`. Its reply arrives as a `system` message. */
    resetConversation: async (ref: ConversationRef) => {
      await request("conversation.reset", ref);
    },
    /** Hermes's `/compress`. Its reply arrives as a `system` message. */
    compactConversation: async (ref: ConversationRef) => {
      await request("conversation.compact", ref);
    },
    /** A conversation left its bot's list: deleted here or on another device. */
    onConversationDeleted: (listener: (ref: ConversationRef) => void) => {
      conversationDeletedListeners.add(listener);
      return () => void conversationDeletedListeners.delete(listener);
    },
    /** A bot left the list: deleted here or on another device. */
    onBotDeleted: (listener: (botId: string) => void) => {
      botDeletedListeners.add(listener);
      return () => void botDeletedListeners.delete(listener);
    },
    onNotify: (listener: (notification: BotNotification) => void) => {
      notifyListeners.add(listener);
      return () => void notifyListeners.delete(listener);
    },
    /** An alert that rings now: it just opened and a rule matched. */
    onAlertNotify: (listener: (notification: AlertNotification) => void) => {
      alertNotifyListeners.add(listener);
      return () => void alertNotifyListeners.delete(listener);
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
