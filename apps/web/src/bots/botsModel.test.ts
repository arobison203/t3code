import type { Bot, Conversation, EventFrame, Message } from "@garage/protocol";
import { describe, expect, it } from "vite-plus/test";

import {
  applyEvent,
  conversationKey,
  conversationsLoad,
  EMPTY_BOTS_SNAPSHOT,
  EMPTY_VIEW,
  historyLoad,
  botIdFromName,
  isBotId,
  type BotsSnapshot,
} from "./botsModel";

const bot = (id: string, unreadCount = 0): Bot => ({ id, name: id, unreadCount, avatar: null });

const conversation = (botId: string, id: string): Conversation => ({
  id,
  botId,
  title: id,
  createdAt: "2026-12-15T00:00:00.000Z",
  updatedAt: "2026-12-15T00:00:00.000Z",
  lastMessage: null,
  unreadCount: 0,
  lastReadMessageId: null,
  activity: "idle",
});

const event = (frame: Omit<EventFrame, "type" | "seq">) =>
  ({ type: "event", seq: 1, ...frame }) as EventFrame;

describe("bot events", () => {
  it("upserts a created or renamed bot, keeping the list's order", () => {
    const snapshot: BotsSnapshot = { ...EMPTY_BOTS_SNAPSHOT, bots: [bot("hal", 2), bot("ada")] };
    const renamed = applyEvent(
      snapshot,
      event({ event: "bot", data: { bot: { ...bot("hal", 2), name: "HAL 9000" } } }),
    );
    expect(renamed.bots?.map((b) => b.name)).toEqual(["HAL 9000", "ada"]);
    const created = applyEvent(renamed, event({ event: "bot", data: { bot: bot("eve") } }));
    expect(created.bots?.map((b) => b.id)).toEqual(["hal", "ada", "eve"]);
    // Before bots.list answers there is no list; its answer will carry the bot.
    expect(
      applyEvent(EMPTY_BOTS_SNAPSHOT, event({ event: "bot", data: { bot: bot("eve") } })).bots,
    ).toBeNull();
  });

  it("drops a deleted bot with everything kept for its conversations, and only that bot", () => {
    // "al" is a prefix of "alice": keys must match on the whole id.
    const gone = { botId: "al", conversationId: "c1" };
    const kept = { botId: "alice", conversationId: "c1" };
    const card = { outcome: null } as never;
    const snapshot: BotsSnapshot = {
      ...EMPTY_BOTS_SNAPSHOT,
      bots: [bot("al"), bot("alice")],
      conversations: { al: [conversation("al", "c1")], alice: [conversation("alice", "c1")] },
      views: { [conversationKey(gone)]: EMPTY_VIEW, [conversationKey(kept)]: EMPTY_VIEW },
      approvals: { [conversationKey(gone)]: [card], [conversationKey(kept)]: [card] },
      questions: { [conversationKey(gone)]: [card] },
      activity: { [conversationKey(gone)]: { state: "working", status: null, since: null } },
      models: {
        [conversationKey(gone)]: { current: { provider: "p", model: "m" }, providers: null },
      },
      loadErrors: {
        [conversationsLoad("al")]: "x",
        [historyLoad(gone)]: "x",
        [historyLoad(kept)]: "x",
        bots: "x",
      },
    };
    const next = applyEvent(snapshot, event({ event: "bot.deleted", data: { botId: "al" } }));
    expect(next.bots?.map((b) => b.id)).toEqual(["alice"]);
    expect(Object.keys(next.conversations)).toEqual(["alice"]);
    expect(Object.keys(next.views)).toEqual([conversationKey(kept)]);
    expect(Object.keys(next.approvals)).toEqual([conversationKey(kept)]);
    expect(next.questions).toEqual({});
    expect(next.activity).toEqual({});
    expect(next.models).toEqual({});
    expect(Object.keys(next.loadErrors)).toEqual([historyLoad(kept), "bots"]);
  });
});

describe("isBotId", () => {
  it.each([
    ["hal-9000", true],
    ["a".repeat(32), true],
    ["a".repeat(33), false],
    ["9hal", false],
    ["Hal", false],
    ["hal_9000", false],
  ])("%j is %s", (id, valid) => {
    expect(isBotId(id)).toBe(valid);
  });
});

describe("botIdFromName", () => {
  it.each([
    ["Pip", "pip"],
    ["Ops Bot 2", "ops-bot-2"],
    ["  HAL 9000!  ", "hal-9000"],
    ["Zoë", "zoe"],
    ["9 Lives", "lives"],
    ["---", ""],
    ["a".repeat(40), "a".repeat(32)],
    [`${"a".repeat(31)} b`, "a".repeat(31)],
  ])("%s -> %s", (name, id) => {
    expect(botIdFromName(name)).toBe(id);
    if (id) expect(isBotId(id)).toBe(true);
  });
});

describe("conversation previews", () => {
  const at = (minute: number) => `2026-12-15T00:${String(minute).padStart(2, "0")}:00.000Z`;
  const message = (conversationId: string, id: string, text: string, minute: number): Message => ({
    id,
    botId: "hal",
    conversationId,
    role: "assistant",
    source: "chat",
    text,
    attachments: [],
    createdAt: at(minute),
  });
  const snapshot: BotsSnapshot = {
    ...EMPTY_BOTS_SNAPSHOT,
    bots: [{ ...bot("hal"), lastMessage: null, updatedAt: at(1) }],
    conversations: {
      hal: [
        { ...conversation("hal", "c1"), updatedAt: at(1) },
        { ...conversation("hal", "c2"), updatedAt: at(0) },
      ],
    },
  };
  const send = (s: BotsSnapshot, m: Message) =>
    applyEvent(s, event({ event: "message", data: { message: m, notify: null } }));

  it("leaves previews to conversation events, so a turn's tool progress never shows", () => {
    const progress = send(snapshot, message("c2", "m1", "💻 terminal", 2));
    expect(progress.conversations.hal?.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(progress.bots?.[0]?.lastMessage).toBeNull();
    const reply = {
      ...conversation("hal", "c2"),
      updatedAt: at(2),
      lastMessage: message("c2", "m2", "Done.", 2),
    };
    const ended = applyEvent(
      progress,
      event({ event: "conversation", data: { conversation: reply } }),
    );
    expect(ended.conversations.hal?.[0]?.lastMessage?.text).toBe("Done.");
    expect(ended.bots?.[0]?.lastMessage?.text).toBe("Done.");
  });

  it("moves the bot's preview with conversation events, and only forward", () => {
    const newer = {
      ...conversation("hal", "c2"),
      updatedAt: at(3),
      lastMessage: message("c2", "m3", "newest", 3),
    };
    const next = applyEvent(
      snapshot,
      event({ event: "conversation", data: { conversation: newer } }),
    );
    expect(next.bots?.[0]?.lastMessage?.id).toBe("m3");
    const stale = { ...conversation("hal", "c1"), updatedAt: at(2), lastMessage: null };
    const after = applyEvent(next, event({ event: "conversation", data: { conversation: stale } }));
    expect(after.bots?.[0]?.lastMessage?.id).toBe("m3");
    expect(after.conversations.hal?.map((c) => c.id)).toEqual(["c2", "c1"]);
  });

  it("drops a deleted conversation with everything kept for it, and only that one", () => {
    const gone = { botId: "hal", conversationId: "c1" };
    const kept = { botId: "hal", conversationId: "c2" };
    const card = { outcome: null } as never;
    const withState: BotsSnapshot = {
      ...snapshot,
      views: { [conversationKey(gone)]: EMPTY_VIEW, [conversationKey(kept)]: EMPTY_VIEW },
      approvals: { [conversationKey(gone)]: [card] },
      activity: { [conversationKey(gone)]: { state: "idle", status: null, since: null } },
      loadErrors: { [historyLoad(gone)]: "x", [historyLoad(kept)]: "x" },
    };
    const next = applyEvent(withState, event({ event: "conversation.deleted", data: gone }));
    expect(next.conversations.hal?.map((c) => c.id)).toEqual(["c2"]);
    expect(Object.keys(next.views)).toEqual([conversationKey(kept)]);
    expect(next.approvals).toEqual({});
    expect(next.activity).toEqual({});
    expect(Object.keys(next.loadErrors)).toEqual([historyLoad(kept)]);
  });
});
