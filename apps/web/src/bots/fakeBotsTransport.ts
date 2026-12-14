// oxlint-disable t3code/no-untranslated-copy -- stand-in for gateway-authored bot content, which stays as the bot wrote it.
import type {
  ApprovalChoice,
  Bot,
  BotId,
  BotsEvent,
  Conversation,
  ConversationItem,
  ConversationRef,
  ItemId,
  QuestionAnswers,
} from "./botsModel";
import type { BotsTransport } from "./botsStore";

/**
 * An in-memory stand-in for the Hermes gateway, used until the protocol client lands. It streams
 * replies, asks for an approval when a message mentions running something, asks a question when a
 * message says "ask", and delivers one scheduled result to Hannah shortly after connecting.
 */

const PAGE_SIZE = 20;
const WORD_DELAY_MS = 35;
const SCHEDULED_DELIVERY_MS = 15_000;

type FakeConversation = { -readonly [K in keyof Conversation]: Conversation[K] } & {
  items: ConversationItem[];
};

function minutesAgo(minutes: number) {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function seed() {
  const longChat: ConversationItem[] = Array.from({ length: 64 }, (_, index) => ({
    kind: index % 2 === 0 ? "user" : "assistant",
    id: `long-${index}`,
    createdAt: minutesAgo(3_000 - index * 10),
    text:
      index % 2 === 0
        ? `Question ${index / 2 + 1} about the garden plan.`
        : `Answer ${(index - 1) / 2 + 1}: water the **tomatoes** on even days.`,
    streaming: false,
  })) as ConversationItem[];
  const conversations: FakeConversation[] = [
    {
      id: "brief",
      botId: "hannah",
      title: "Morning brief",
      updatedAt: minutesAgo(90),
      unreadCount: 1,
      preview: "Three meetings today, rain after 3pm.",
      items: [
        {
          kind: "assistant",
          id: "brief-1",
          createdAt: minutesAgo(90),
          scheduledJob: "morning-brief",
          streaming: false,
          text: "## Today\n\n- 09:30 standup\n- 13:00 dentist\n- 16:00 1:1 with Sam\n\nRain after **3pm**, take the umbrella.",
        },
      ],
    },
    {
      id: "groceries",
      botId: "hannah",
      title: "Groceries",
      updatedAt: minutesAgo(400),
      unreadCount: 0,
      preview: "Added oat milk.",
      items: [
        { kind: "user", id: "g-1", createdAt: minutesAgo(401), text: "Add oat milk to the list" },
        {
          kind: "assistant",
          id: "g-2",
          createdAt: minutesAgo(400),
          streaming: false,
          text: "Added oat milk. The list now has:\n\n1. Oat milk\n2. Eggs\n3. Coffee beans",
        },
      ],
    },
    {
      id: "garden",
      botId: "hannah",
      title: "Garden plan",
      updatedAt: longChat.at(-1)!.createdAt,
      unreadCount: 0,
      preview: "Water the tomatoes on even days.",
      items: longChat,
    },
    {
      id: "deploys",
      botId: "otto",
      title: "Homelab deploys",
      updatedAt: minutesAgo(2_000),
      unreadCount: 0,
      items: [
        {
          kind: "assistant",
          id: "d-1",
          createdAt: minutesAgo(2_000),
          streaming: false,
          text: "`nixos-rebuild switch` finished on **vm-bots** in 42s.",
        },
      ],
    },
  ];
  const bots: Array<Omit<Bot, "unreadCount">> = [
    { id: "hannah", name: "Hannah" },
    { id: "otto", name: "Otto" },
  ];
  return { bots, conversations };
}

export function createFakeBotsTransport(): BotsTransport {
  const db = seed();
  let emit: ((event: BotsEvent) => void) | null = null;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let nextId = 0;
  let deliveredScheduled = false;

  const later = (ms: number, run: () => void) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      run();
    }, ms);
    timers.add(timer);
  };
  const send = (event: BotsEvent) => emit?.(event);
  const find = (ref: ConversationRef) =>
    db.conversations.find((c) => c.botId === ref.botId && c.id === ref.conversationId);
  const summary = ({ items: _items, ...conversation }: FakeConversation): Conversation =>
    conversation;
  const bot = (id: BotId): Bot => {
    const base = db.bots.find((entry) => entry.id === id)!;
    const unreadCount = db.conversations
      .filter((c) => c.botId === id)
      .reduce((sum, c) => sum + c.unreadCount, 0);
    return { ...base, unreadCount };
  };
  const id = (prefix: string): ItemId => `${prefix}-${Date.now()}-${nextId++}`;

  const put = (conversation: FakeConversation, item: ConversationItem, unread = false) => {
    const index = conversation.items.findIndex((entry) => entry.id === item.id);
    if (index === -1) conversation.items.push(item);
    else conversation.items[index] = item;
    conversation.updatedAt = item.createdAt;
    if (unread) conversation.unreadCount += 1;
    if (item.kind !== "approval" && item.kind !== "question" && item.text) {
      conversation.preview = item.text.slice(0, 80);
    }
    send({
      type: "item",
      ref: { botId: conversation.botId, conversationId: conversation.id },
      item,
    });
    send({ type: "conversation", conversation: summary(conversation) });
    if (unread) send({ type: "bot", bot: bot(conversation.botId) });
  };

  const stream = (conversation: FakeConversation, text: string) => {
    const ref = { botId: conversation.botId, conversationId: conversation.id };
    const reply = {
      kind: "assistant",
      id: id("reply"),
      createdAt: new Date().toISOString(),
      text: "",
      streaming: true,
    } as const;
    put(conversation, reply);
    const words = text.split(/(?<=\s)/);
    words.forEach((word, index) => {
      later(WORD_DELAY_MS * (index + 1), () => {
        send({ type: "delta", ref, itemId: reply.id, text: word });
      });
    });
    later(WORD_DELAY_MS * (words.length + 1), () => put(conversation, { ...reply, text }));
  };

  const respondTo = (conversation: FakeConversation, text: string) => {
    if (/\b(run|deploy|delete|approve)\b/i.test(text)) {
      put(conversation, {
        kind: "approval",
        id: id("approval"),
        createdAt: new Date().toISOString(),
        title: "Command approval",
        detail: "systemctl --user restart hermes-gateway",
        choices: ["once", "session", "always", "deny"],
        resolution: null,
      });
      return;
    }
    if (/\bask\b/i.test(text)) {
      put(conversation, {
        kind: "question",
        id: id("question"),
        createdAt: new Date().toISOString(),
        answers: null,
        questions: [
          {
            id: "when",
            header: "Reminder",
            question: "When should I remind you?",
            multiSelect: false,
            allowCustomAnswer: true,
            options: [
              { label: "Tonight", description: "At 8pm" },
              { label: "Tomorrow morning", description: "With the morning brief" },
            ],
          },
          {
            id: "where",
            header: "Channels",
            question: "Where should the reminder go?",
            multiSelect: true,
            allowCustomAnswer: false,
            options: [
              { label: "Desktop", description: "T3 Code on the workstation" },
              { label: "Phone", description: "Push notification" },
            ],
          },
        ],
      });
      return;
    }
    stream(
      conversation,
      `You said:\n\n> ${text}\n\nThis reply comes from the **fake gateway**. Try a message with \`run\` for an approval card or \`ask\` for a question card.`,
    );
  };

  return {
    open: (next) => {
      emit = next;
      send({ type: "connection", connection: { status: "connecting" } });
      later(250, () => {
        send({ type: "connection", connection: { status: "connected" } });
        send({ type: "bots", bots: db.bots.map((entry) => bot(entry.id)) });
      });
      if (!deliveredScheduled) {
        later(SCHEDULED_DELIVERY_MS, () => {
          deliveredScheduled = true;
          const brief = db.conversations.find((c) => c.id === "brief")!;
          put(
            brief,
            {
              kind: "assistant",
              id: id("scheduled"),
              createdAt: new Date().toISOString(),
              scheduledJob: "inbox-digest",
              streaming: false,
              text: "**Inbox digest:** 2 invoices due Friday, 1 package out for delivery.",
            },
            true,
          );
        });
      }
      return () => {
        emit = null;
        for (const timer of timers) clearTimeout(timer);
        timers.clear();
      };
    },
    listConversations: (botId) => {
      later(120, () =>
        send({
          type: "conversations",
          botId,
          conversations: db.conversations.filter((c) => c.botId === botId).map(summary),
        }),
      );
    },
    loadHistory: (ref, before) => {
      later(180, () => {
        const items = find(ref)?.items ?? [];
        const end = before === null ? items.length : items.findIndex((i) => i.id === before);
        const start = Math.max(0, end - PAGE_SIZE);
        send({ type: "history", ref, items: items.slice(start, end), hasOlder: start > 0, before });
      });
    },
    startConversation: async (botId, text) => {
      const conversation: FakeConversation = {
        id: id("conversation"),
        botId,
        title: text.slice(0, 48),
        updatedAt: new Date().toISOString(),
        unreadCount: 0,
        items: [],
      };
      db.conversations.push(conversation);
      send({ type: "conversation", conversation: summary(conversation) });
      later(0, () => {
        put(conversation, {
          kind: "user",
          id: id("user"),
          createdAt: new Date().toISOString(),
          text,
        });
        later(300, () => respondTo(conversation, text));
      });
      return conversation.id;
    },
    send: (ref, text) => {
      const conversation = find(ref);
      if (!conversation) return;
      put(conversation, {
        kind: "user",
        id: id("user"),
        createdAt: new Date().toISOString(),
        text,
      });
      later(300, () => respondTo(conversation, text));
    },
    respondToApproval: (ref, itemId, choice: ApprovalChoice) => {
      const conversation = find(ref);
      const item = conversation?.items.find((entry) => entry.id === itemId);
      if (!conversation || item?.kind !== "approval" || item.resolution !== null) return;
      put(conversation, { ...item, resolution: choice });
      later(200, () =>
        stream(
          conversation,
          choice === "deny" ? "Okay, I left it alone." : "Done. The gateway restarted cleanly.",
        ),
      );
    },
    answerQuestion: (ref, itemId, answers: QuestionAnswers) => {
      const conversation = find(ref);
      const item = conversation?.items.find((entry) => entry.id === itemId);
      if (!conversation || item?.kind !== "question" || item.answers !== null) return;
      put(conversation, { ...item, answers });
      const lines = Object.entries(answers).map(
        ([question, answer]) =>
          `- **${question}:** ${typeof answer === "string" ? answer : answer.join(", ")}`,
      );
      later(200, () => stream(conversation, `Got it:\n\n${lines.join("\n")}`));
    },
    markRead: (ref) => {
      const conversation = find(ref);
      if (!conversation || conversation.unreadCount === 0) return;
      conversation.unreadCount = 0;
      send({ type: "conversation", conversation: summary(conversation) });
      send({ type: "bot", bot: bot(ref.botId) });
    },
  };
}
