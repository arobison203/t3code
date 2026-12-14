import {
  createClient,
  type ClientFrame,
  type RequestFrame,
  type WelcomeFrame,
} from "@garage/protocol";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

// The protocol's own contract fixtures, played by a fake gateway through the real client.
import bye from "../../node_modules/@garage/protocol/fixtures/valid/server/bye.json";
import approvalRequested from "../../node_modules/@garage/protocol/fixtures/valid/server/event.approval.requested.json";
import approvalResolved from "../../node_modules/@garage/protocol/fixtures/valid/server/event.approval.resolved.json";
import messageDelta from "../../node_modules/@garage/protocol/fixtures/valid/server/event.message.delta.json";
import messageDeltaRewrite from "../../node_modules/@garage/protocol/fixtures/valid/server/event.message.delta--rewrite.json";
import messageFinal from "../../node_modules/@garage/protocol/fixtures/valid/server/event.message.json";
import userEcho from "../../node_modules/@garage/protocol/fixtures/valid/server/event.message--user-echo.json";
import unreadEvent from "../../node_modules/@garage/protocol/fixtures/valid/server/event.unread.json";
import botsList from "../../node_modules/@garage/protocol/fixtures/valid/server/response.bots.list.json";
import cardsList from "../../node_modules/@garage/protocol/fixtures/valid/server/response.cards.list.json";
import conversationsList from "../../node_modules/@garage/protocol/fixtures/valid/server/response.conversations.list.json";
import historyGet from "../../node_modules/@garage/protocol/fixtures/valid/server/response.history.get.json";
import welcomeFixture from "../../node_modules/@garage/protocol/fixtures/valid/server/welcome.json";
import { conversationKey, type ConversationRef } from "./botsModel";
import { createBotsStore } from "./botsStore";

const calendar = { botId: "hannah", conversationId: "c_7f3a" } satisfies ConversationRef;
const key = conversationKey(calendar);

class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 0;
  readonly sent: ClientFrame[] = [];
  onopen: ((ev: never) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number; reason: string }) => void) | null = null;
  onerror: ((ev: never) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data) as ClientFrame);
  }
  close(code = 1000) {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.({ code, reason: "" });
  }
}

/** Plays the gateway: accepts the handshake, numbers events and answers requests by op. */
function setup() {
  FakeSocket.all = [];
  let seq = 0;
  const store = createBotsStore(() =>
    createClient({
      url: "ws://gateway.test/v1",
      token: "device-token",
      client: { name: "test", version: "0" },
      WebSocket: FakeSocket,
      pingIntervalMs: 3_600_000,
      backoff: { initialMs: 0, jitter: 0 },
    }),
  );
  const unsubscribe = store.subscribe(() => {});
  const socket = () => FakeSocket.all.at(-1)!;
  const deliver = (frame: object) => socket().onmessage?.({ data: JSON.stringify(frame) });
  const gateway = {
    accept(welcome: Partial<WelcomeFrame> = {}) {
      socket().readyState = 1;
      socket().onopen?.(undefined as never);
      seq = welcome.seq ?? seq;
      deliver({ ...welcomeFixture, seq, ...welcome });
    },
    event(fixture: { event: string; data: object }, data: object = {}) {
      deliver({
        type: "event",
        seq: ++seq,
        event: fixture.event,
        data: { ...fixture.data, ...data },
      });
    },
    requests(op?: string) {
      return socket().sent.filter(
        (frame): frame is RequestFrame => frame.type === "request" && (!op || frame.op === op),
      );
    },
    respond(fixture: { op: string; result: object }, result: object = fixture.result) {
      const request = gateway.requests(fixture.op).at(-1)!;
      deliver({ ...fixture, id: request.id, result });
    },
    drop() {
      socket().close(1006);
    },
  };
  return { store, gateway, unsubscribe, snapshot: () => store.getSnapshot() };
}

/** Connected, with Hannah's bots, cards, conversation list and the calendar conversation loaded. */
async function setupLoaded() {
  const harness = setup();
  const { store, gateway } = harness;
  gateway.accept();
  gateway.respond(botsList);
  gateway.respond(cardsList);
  const conversations = store.ensureConversations("hannah");
  gateway.respond(conversationsList);
  const history = store.ensureHistory(calendar);
  gateway.respond(historyGet);
  await Promise.all([conversations, history]);
  return harness;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("createBotsStore", () => {
  it("loads bots and pending cards on connect, then a conversation's history", async () => {
    vi.useFakeTimers();
    const { snapshot, unsubscribe } = await setupLoaded();
    expect(snapshot().connection.status).toBe("open");
    expect(snapshot().bots?.map((bot) => [bot.name, bot.unreadCount])).toEqual([["Hannah", 2]]);
    expect(snapshot().approvals[key]?.map((card) => card.id)).toEqual(["apr_51c0"]);
    expect(snapshot().questions[key]?.map((card) => card.id)).toEqual(["clr_9d2e"]);
    expect(snapshot().views[key]?.messages.map((m) => m.id)).toEqual([
      "m_0000",
      "m_0001",
      "m_0002",
    ]);
    unsubscribe();
    vi.runAllTimers();
    expect(snapshot().connection.status).toBe("idle");
  });

  it("streams a reply from offset deltas and settles it on the final message", async () => {
    const { snapshot, gateway } = await setupLoaded();
    const streamed = { messageId: "m_0009" };
    gateway.event(messageDelta, streamed);
    gateway.event(messageDeltaRewrite, streamed);
    expect(snapshot().views[key]?.messages.at(-1)).toMatchObject({
      id: "m_0009",
      text: "Two things: **dentist at 10:00**",
      status: "streaming",
    });
    // A delta that skips text it never saw is ignored until the final message.
    gateway.event(messageDelta, { messageId: "m_0009", offset: 500 });
    gateway.event(messageFinal, { message: { ...messageFinal.data.message, id: "m_0009" } });
    expect(snapshot().views[key]?.messages.at(-1)).toMatchObject({
      id: "m_0009",
      text: messageFinal.data.message.text,
      status: "final",
    });
    expect(snapshot().views[key]?.messages).toHaveLength(4);
  });

  it("shows a sent message at once and swaps in the gateway's echo without a duplicate", async () => {
    const { store, snapshot, gateway } = await setupLoaded();
    store.send(calendar, "Move the dentist");
    const sent = gateway.requests("message.send").at(-1)!;
    const clientMessageId = sent.op === "message.send" ? sent.params.clientMessageId : "";
    expect(snapshot().views[key]?.messages.at(-1)).toMatchObject({
      text: "Move the dentist",
      status: "sending",
      clientMessageId,
    });
    gateway.event(userEcho, {
      message: {
        ...userEcho.data.message,
        id: "m_0100",
        text: "Move the dentist",
        clientMessageId,
      },
    });
    // The socket drops before the response: the stored echo stays, not a "not sent" copy.
    gateway.drop();
    await Promise.resolve();
    const messages = snapshot().views[key]?.messages ?? [];
    expect(messages.filter((m) => m.clientMessageId === clientMessageId)).toEqual([
      expect.objectContaining({ id: "m_0100", status: "final" }),
    ]);
  });

  it("pages history back by cursor and stops at the start", async () => {
    const { store, snapshot, gateway } = await setupLoaded();
    const older = store.loadOlder(calendar);
    store.loadOlder(calendar);
    const [request] = gateway.requests("history.get").slice(1);
    expect(request?.params).toMatchObject({ before: historyGet.result.nextCursor });
    gateway.respond(historyGet, {
      messages: [{ ...historyGet.result.messages[0], id: "m_old" }, historyGet.result.messages[0]],
      nextCursor: null,
    });
    await older;
    store.loadOlder(calendar);
    expect(gateway.requests("history.get")).toHaveLength(2);
    expect(snapshot().views[key]?.messages.map((m) => m.id)).toEqual([
      "m_old",
      "m_0000",
      "m_0001",
      "m_0002",
    ]);
  });

  it("marks the newest message read and follows the gateway's unread counts", async () => {
    const { store, snapshot, gateway } = await setupLoaded();
    store.markRead(calendar, "m_0002");
    store.markRead(calendar, "m_0002");
    expect(gateway.requests("read.mark").map((r) => r.params)).toEqual([
      { botId: "hannah", conversationId: "c_7f3a", messageId: "m_0002" },
    ]);
    expect(snapshot().conversations.hannah?.[0]?.unreadCount).toBe(0);
    expect(snapshot().bots?.[0]?.unreadCount).toBe(1);
    gateway.event(unreadEvent, { unreadCount: 3, botUnreadCount: 3 });
    expect(snapshot().conversations.hannah?.[0]?.unreadCount).toBe(3);
    expect(snapshot().bots?.[0]?.unreadCount).toBe(3);
    // Still unread up to the same message (the newer one isn't shown yet): don't ask again.
    store.markRead(calendar, "m_0002");
    expect(gateway.requests("read.mark")).toHaveLength(1);
  });

  it("settles a card answered on another device", async () => {
    const { store, snapshot, gateway } = await setupLoaded();
    void store.respondToApproval(calendar, "apr_51c0", "once").catch(() => {});
    expect(gateway.requests("approval.respond").at(-1)?.params).toEqual({
      botId: "hannah",
      conversationId: "c_7f3a",
      approvalId: "apr_51c0",
      choice: "once",
    });
    gateway.event(approvalResolved, { outcome: "resolved" });
    expect(snapshot().approvals[key]?.[0]?.outcome).toBe("resolved");
    gateway.event(approvalRequested, {
      approval: { ...approvalRequested.data.approval, id: "apr_2" },
    });
    expect(snapshot().approvals[key]?.map((card) => [card.id, card.outcome])).toEqual([
      ["apr_51c0", "resolved"],
      ["apr_2", null],
    ]);
  });

  it("stops for good when the gateway refuses the token", () => {
    vi.useFakeTimers();
    const { snapshot } = setup();
    const socket = FakeSocket.all.at(-1)!;
    socket.readyState = 1;
    socket.onopen?.(undefined as never);
    socket.onmessage?.({ data: JSON.stringify(bye) });
    socket.close(4001);
    vi.runAllTimers();
    expect(snapshot().connection).toEqual({ status: "refused", message: bye.message });
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("refetches what it shows only when the gateway cannot resume", async () => {
    vi.useFakeTimers();
    const { store, snapshot, gateway } = await setupLoaded();
    gateway.event(messageDelta, { messageId: "m_draft" });
    gateway.event(messageFinal, { message: { ...messageFinal.data.message, id: "m_gone" } });
    const fetched = () => gateway.requests().filter((r) => r.op !== "ping").length;
    const shownIds = () => snapshot().views[key]?.messages.map((m) => m.id) ?? [];

    gateway.drop();
    vi.runOnlyPendingTimers();
    gateway.accept({ resumed: true });
    store.ensureHistory(calendar);
    expect(fetched()).toBe(0);
    expect(snapshot().views[key]?.messages.some((m) => m.id === "m_draft")).toBe(true);

    gateway.drop();
    vi.runOnlyPendingTimers();
    gateway.accept({ resumed: false, stream: "st_new", seq: 9000 });
    const refetched = store.ensureHistory(calendar);
    expect(gateway.requests().map((r) => r.op)).toEqual(["bots.list", "cards.list", "history.get"]);
    expect(shownIds()).not.toContain("m_draft");
    // The page replaces what was shown, but a message that lands while it is in flight stays.
    gateway.event(messageFinal, { message: { ...messageFinal.data.message, id: "m_live" } });
    gateway.respond(historyGet);
    await refetched;
    expect(shownIds()).toEqual(["m_0000", "m_0001", "m_0002", "m_live"]);
  });
});
