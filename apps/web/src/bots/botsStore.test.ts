import { describe, expect, it } from "vite-plus/test";

import type { BotsEvent, ConversationItem, ConversationRef } from "./botsModel";
import { createBotsStore, type BotsTransport } from "./botsStore";

const hannah = { botId: "hannah", conversationId: "c1" } satisfies ConversationRef;

function user(id: string, minute: number): ConversationItem {
  return { kind: "user", id, createdAt: at(minute), text: id };
}

function at(minute: number) {
  return new Date(Date.UTC(2026, 11, 1, 9, minute)).toISOString();
}

function setup() {
  const calls: Array<[string, ...unknown[]]> = [];
  let emit: ((event: BotsEvent) => void) | null = null;
  const transport: BotsTransport = {
    open: (next) => {
      emit = next;
      calls.push(["open"]);
      return () => calls.push(["close"]);
    },
    listConversations: (botId) => calls.push(["listConversations", botId]),
    loadHistory: (ref, before) => calls.push(["loadHistory", ref.conversationId, before]),
    startConversation: async () => "new",
    send: (ref, text) => calls.push(["send", ref.conversationId, text]),
    respondToApproval: (ref, itemId, choice) => calls.push(["approve", itemId, choice]),
    answerQuestion: (ref, itemId, answers) => calls.push(["answer", itemId, answers]),
    markRead: (ref) => calls.push(["markRead", ref.conversationId]),
  };
  const store = createBotsStore(transport);
  const unsubscribe = store.subscribe(() => {});
  const gateway = (event: BotsEvent) => emit?.(event);
  gateway({ type: "connection", connection: { status: "connected" } });
  return { store, calls, gateway, unsubscribe };
}

function seedConversation(gateway: (event: BotsEvent) => void, unreadCount = 0) {
  gateway({ type: "bots", bots: [{ id: "hannah", name: "Hannah", unreadCount }] });
  gateway({
    type: "conversations",
    botId: "hannah",
    conversations: [
      { id: "c1", botId: "hannah", title: "Groceries", updatedAt: at(5), unreadCount },
    ],
  });
}

describe("createBotsStore", () => {
  it("opens one connection for all subscribers and closes it after the last leaves", () => {
    const { store, calls, unsubscribe } = setup();
    const second = store.subscribe(() => {});
    unsubscribe();
    expect(calls.filter(([name]) => name === "close")).toHaveLength(0);
    second();
    expect(calls.map(([name]) => name)).toEqual(["open", "close"]);
    expect(store.getSnapshot().connection.status).toBe("idle");
  });

  it("streams a reply into its message and ends it on the final item", () => {
    const { store, gateway } = setup();
    store.ensureHistory(hannah);
    gateway({
      type: "history",
      ref: hannah,
      items: [user("u1", 1)],
      hasOlder: false,
      before: null,
    });
    const reply = {
      kind: "assistant",
      id: "a1",
      createdAt: at(2),
      text: "",
      streaming: true,
    } as const;
    gateway({ type: "item", ref: hannah, item: reply });
    gateway({ type: "delta", ref: hannah, itemId: "a1", text: "Milk, " });
    gateway({ type: "delta", ref: hannah, itemId: "a1", text: "eggs." });
    expect(store.getSnapshot().histories["hannah\u0000c1"]?.items[1]).toMatchObject({
      text: "Milk, eggs.",
      streaming: true,
    });
    gateway({
      type: "item",
      ref: hannah,
      item: { ...reply, text: "Milk, eggs.", streaming: false },
    });
    const items = store.getSnapshot().histories["hannah\u0000c1"]?.items;
    expect(items?.map((item) => item.id)).toEqual(["u1", "a1"]);
    expect(items?.[1]).toMatchObject({ text: "Milk, eggs.", streaming: false });
  });

  it("pages older history once at a time and stops when the gateway has no more", () => {
    const { store, calls, gateway } = setup();
    store.ensureHistory(hannah);
    store.ensureHistory(hannah);
    gateway({
      type: "history",
      ref: hannah,
      items: [user("u3", 3), user("u4", 4)],
      hasOlder: true,
      before: null,
    });
    store.loadOlder(hannah);
    store.loadOlder(hannah);
    // The gateway may repeat an item on a page boundary.
    gateway({
      type: "history",
      ref: hannah,
      items: [user("u1", 1), user("u2", 2), user("u3", 3)],
      hasOlder: false,
      before: "u3",
    });
    store.loadOlder(hannah);
    expect(calls.filter(([name]) => name === "loadHistory")).toEqual([
      ["loadHistory", "c1", null],
      ["loadHistory", "c1", "u3"],
    ]);
    expect(store.getSnapshot().histories["hannah\u0000c1"]?.items.map((item) => item.id)).toEqual([
      "u1",
      "u2",
      "u3",
      "u4",
    ]);
  });

  it("keeps a live item that arrives while the latest page is in flight", () => {
    const { store, gateway } = setup();
    store.ensureHistory(hannah);
    gateway({ type: "item", ref: hannah, item: user("u3", 3) });
    gateway({
      type: "history",
      ref: hannah,
      items: [user("u1", 1), user("u2", 2)],
      hasOlder: false,
      before: null,
    });
    expect(store.getSnapshot().histories["hannah\u0000c1"]?.items.map((item) => item.id)).toEqual([
      "u1",
      "u2",
      "u3",
    ]);
  });

  it("clears a conversation's unread marker and its share of the bot's, then tells the gateway", () => {
    const { store, calls, gateway } = setup();
    gateway({ type: "bots", bots: [{ id: "hannah", name: "Hannah", unreadCount: 3 }] });
    store.ensureConversations("hannah");
    gateway({
      type: "conversations",
      botId: "hannah",
      conversations: [
        { id: "c1", botId: "hannah", title: "Daily brief", updatedAt: at(9), unreadCount: 2 },
        { id: "c2", botId: "hannah", title: "Groceries", updatedAt: at(5), unreadCount: 1 },
      ],
    });
    store.markRead(hannah);
    store.markRead(hannah);
    const snapshot = store.getSnapshot();
    expect(snapshot.bots?.[0]?.unreadCount).toBe(1);
    expect(snapshot.conversations.hannah?.map((c) => c.unreadCount)).toEqual([0, 1]);
    expect(calls.filter(([name]) => name === "markRead")).toEqual([["markRead", "c1"]]);
  });

  it("moves a conversation with a new scheduled result to the top of its bot's list", () => {
    const { store, gateway } = setup();
    seedConversation(gateway);
    store.ensureConversations("hannah");
    gateway({
      type: "conversation",
      conversation: {
        id: "c2",
        botId: "hannah",
        title: "Morning brief",
        updatedAt: at(30),
        unreadCount: 1,
      },
    });
    expect(store.getSnapshot().conversations.hannah?.map((c) => c.id)).toEqual(["c2", "c1"]);
  });

  it("refetches lists and pages after a reconnect without dropping what is shown", () => {
    const { store, calls, gateway } = setup();
    seedConversation(gateway);
    store.ensureConversations("hannah");
    store.ensureHistory(hannah);
    gateway({
      type: "history",
      ref: hannah,
      items: [user("u1", 1)],
      hasOlder: false,
      before: null,
    });
    gateway({ type: "connection", connection: { status: "connecting" } });
    expect(store.getSnapshot().histories["hannah\u0000c1"]?.items).toHaveLength(1);
    store.ensureHistory(hannah);
    gateway({ type: "connection", connection: { status: "connected" } });
    store.ensureConversations("hannah");
    store.ensureHistory(hannah);
    expect(calls.filter(([name]) => name !== "open")).toEqual([
      ["listConversations", "hannah"],
      ["loadHistory", "c1", null],
      ["listConversations", "hannah"],
      ["loadHistory", "c1", null],
    ]);
  });
});
