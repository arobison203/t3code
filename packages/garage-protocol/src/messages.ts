// Wire types for the garage protocol. PROTOCOL.md is the prose spec.

/** Major protocol version. Breaking changes bump it; additive ones add a feature flag. */
export const PROTOCOL_VERSION = 1;

/** ISO 8601 UTC timestamp, e.g. "2026-12-14T09:30:00.000Z". */
export type Timestamp = string;

// ── Domain objects ─────────────────────────────────────────────────────────

/** A bot is a Hermes profile. `id` is the profile name. */
export interface Bot {
  id: string;
  name: string;
  /** Messages from the bot not yet read, summed over its conversations. */
  unreadCount: number;
  /** The Hermes profile's avatar as a data URL (PNG, JPEG or WebP), or null. */
  avatar: string | null;
  /**
   * Whether the bot's profile is running in Hermes. A `bot` event says when it
   * changes. Absent from an older gateway.
   */
  online?: boolean;
  /** Its most recently updated conversation's `lastMessage`, for list previews. Absent from an older gateway. */
  lastMessage?: Message | null;
  /** Its most recently updated conversation's `updatedAt`, or null with none. Absent from an older gateway. */
  updatedAt?: Timestamp | null;
}

/** `^[a-z][a-z0-9-]{0,31}$`: what `bot.create` takes as an `id`. */
export const BOT_ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

/** A skill or toolset, and whether the bot has it. */
export interface BotSwitch {
  name: string;
  enabled: boolean;
}

/** A skill in the package that a bot doesn't have yet; switching it on in `bot.configure` installs it. */
export interface SkillOffer {
  name: string;
  /** Its category, e.g. `productivity`; may be empty. */
  category: string;
  description: string;
}

/** A bot's settings, as `bot.describe` reads them from its Hermes profile. */
export interface BotDetail {
  id: string;
  /** `display_name` in the profile's `profile.yaml`, else the id title-cased. */
  name: string;
  description: string;
  /** `SOUL.md`. */
  soul: string;
  /** A data URL (PNG, JPEG or WebP), or null. */
  avatar: string | null;
  /** The bot's default model, or null when the profile sets none. */
  model: ModelRef | null;
  /** Installed skills. */
  skills: BotSwitch[];
  /** The package's optional skills this bot doesn't have. Absent from a gateway older than it. */
  availableSkills?: SkillOffer[];
  /** Toolsets in garage chats (Hermes's `platform_toolsets.garage`). */
  toolsets: BotSwitch[];
  /** Hindsight: `memory.provider` in `config.yaml`, and `bank_id` in `hindsight/config.json`. */
  memory: { enabled: boolean; bank: string | null };
  /**
   * The MCP servers the host offers (T3 Code, Plane, GitHub, ...). On, the bot's
   * `mcp_servers.<name>` is the server's proxy at the bot's own path. `editable`
   * is false when the bot's entry was set by hand. Absent from an older gateway.
   */
  servers?: BotServer[];
  /** The `t3` entry of `servers`, for clients from before it. */
  t3?: { enabled: boolean; editable: boolean };
}

/** One MCP server a bot can switch on. */
export interface BotServer {
  name: string;
  description: string;
  enabled: boolean;
  editable: boolean;
}

/** The most bytes an avatar may decode to (Hermes's limit). */
export const MAX_AVATAR_BYTES = 2_000_000;

export const ACTIVITY_STATES = ["idle", "working"] as const;
export type ActivityState = (typeof ACTIVITY_STATES)[number];

export interface Conversation {
  id: string;
  botId: string;
  title: string;
  /** The bot's home conversation: where scheduled results go. It can't be deleted. Absent from an older gateway. */
  home?: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  /**
   * The newest message that isn't a turn's work (see `unreadCount`), for list
   * previews. A `conversation` event carries it whenever it changes.
   */
  lastMessage: Message | null;
  /**
   * The bot's replies after `lastReadMessageId`. A chat turn's messages are its
   * work until it ends; then its last one is the reply and counts. Work and
   * `system` notices never count.
   */
  unreadCount: number;
  lastReadMessageId: string | null;
  activity: ActivityState;
}

export const ROLES = ["user", "assistant", "system"] as const;
export type Role = (typeof ROLES)[number];

/**
 * Why a message exists. Notification rules match on this (`NOTIFY_KINDS`).
 * - chat: a user message, or the bot's reply to one
 * - cron: a scheduled job's result (Hermes `deliver=<this channel>`)
 * - proactive: the bot reaching out on its own (async delivery, webhook routines)
 * - system: gateway notices (busy acks, errors, restarts)
 */
export const MESSAGE_SOURCES = ["chat", "cron", "proactive", "system"] as const;
export type MessageSource = (typeof MESSAGE_SOURCES)[number];

/** Either may be unknown: live deliveries carry the job id, mirrored history rows only the name. */
export interface CronJobRef {
  id: string | null;
  name: string | null;
}

/** The most one `message.send` may carry, decoded, and the largest file a bot sends. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/** A file on a message. `attachment.get` fetches its bytes. */
export interface Attachment {
  id: string;
  name: string;
  mimeType: string;
  /** Decoded size in bytes. */
  size: number;
}

/** A file sent with `message.send`. */
export interface AttachmentUpload {
  name: string;
  mimeType: string;
  /** Base64. */
  data: string;
}

export interface Message {
  id: string;
  botId: string;
  conversationId: string;
  role: Role;
  /** Markdown. May be empty when the message carries attachments. */
  text: string;
  attachments: Attachment[];
  createdAt: Timestamp;
  source: MessageSource;
  /** Set on user messages sent through `message.send`, echoing the client's id. */
  clientMessageId?: string;
  /** Set when `source` is "cron". */
  job?: CronJobRef;
  /**
   * A chat turn's work (tool progress, interim text), not its reply. Every
   * message a turn sends is work until the turn ends; then its reply arrives
   * again with `work: false`. Hermes may post progress after the reply starts,
   * so order alone doesn't say which is the reply. Absent from an older gateway.
   */
  work?: boolean;
  /**
   * The Hermes session of the run that sent this result. A scheduled result's is known when it
   * arrives; a webhook result's is found shortly after, and the message arrives again with it.
   */
  runSessionId?: string;
}

/** A conversation's or a bot's model. Hermes reports "openrouter" when no provider is configured. */
export interface ModelRef {
  model: string;
  provider: string;
}

/** One provider in a conversation's model picker, as Hermes lists it. */
export interface ModelProvider {
  slug: string;
  name: string;
  /** May be a page of the catalog; `totalModels` is the whole count. */
  models: string[];
  totalModels: number;
  isCurrent: boolean;
}

/** What a notification rule can match. Approvals, questions and system notices never notify. */
export const NOTIFY_KINDS = ["cron", "proactive", "chat"] as const;
export type NotifyKind = (typeof NOTIFY_KINDS)[number];

/** How devices present a message. */
export interface Notify {
  /** A sound name each device resolves to audio, or null for none. */
  sound: string | null;
  /** Show an OS notification. */
  desktop: boolean;
  /** Count toward the app badge. */
  badge: boolean;
}

/**
 * One notification rule. An omitted `bot` or `kind` matches any. `job` matches
 * a scheduled job's name or id, and needs `kind: "cron"`.
 */
export interface NotifyRule extends Notify {
  bot?: string;
  kind?: NotifyKind;
  job?: string;
}

/** One of the owner's groups of bots. `bots` is in display order. */
export interface Department {
  id: string;
  name: string;
  bots: string[];
}

/**
 * How the bot list is laid out, the same on every device. It has the departments in order,
 * then the bots in none. A bot is in at most one place. A bot the layout doesn't name
 * goes at the end of `ungrouped`.
 */
export interface DepartmentLayout {
  departments: Department[];
  ungrouped: string[];
}

/** A scheduled job, from Hermes's cron store. Times are ISO 8601, as Hermes stores them. */
export interface CronJob {
  id: string;
  name: string;
  /** How Hermes shows the schedule, such as "every 1h". */
  schedule: string | null;
  enabled: boolean;
  state: string | null;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
}

/** A run the bot did on its own, either a scheduled job's or one a webhook route woke. */
export interface Run {
  /** The run's Hermes session, for `run.transcript`. Null for a script-only job's run, which leaves no session. */
  sessionId: string | null;
  kind: "cron" | "webhook";
  /** The job's name, or the route's. */
  name: string;
  jobId: string | null;
  startedAt: string | null;
  endedAt: string | null;
  /** `running`, `ok`, or Hermes's outcome for a scheduled run (`error`, `cancelled`, ...). */
  status: string;
  messageCount: number;
  toolCalls: number;
  tokens: number;
}

export interface RunToolCall {
  id: string | null;
  name: string | null;
  /** As the model wrote them: JSON text. */
  arguments: string;
}

/** One message of a run, as Hermes stored it. A `tool` message is a tool's result. */
export interface RunMessage {
  id: string;
  role: "user" | "assistant" | "tool";
  text: string;
  /** The model's reasoning before this message, when the provider returned it. */
  reasoning: string | null;
  toolCalls: RunToolCall[];
  toolCallId: string | null;
  toolName: string | null;
  at: string | null;
}

/** Something that wakes the bot. It's a webhook route, static from Nix or dynamic, or an MCP event subscription. */
export interface Watcher {
  name: string;
  kind: "static" | "dynamic" | "mcp_event";
  deliver: string | null;
  enabled: boolean;
  description: string | null;
  createdAt?: string | null;
  event?: { server: string | null; name: string | null } | null;
  /** An MCP event subscription's lease. Past `expiresAt` it has lapsed. */
  lease?: { grantedAt: string | null; expiresAt: string | null } | null;
}

/** How full a conversation's context is, as Hermes's status bar shows it. */
export interface ConversationContext {
  /** Tokens in context now. */
  used: number;
  /** The model's context window. */
  window: number;
  percent: number;
  /** Where Hermes compacts on its own, in tokens and as a share of the window. */
  compactAt: number | null;
  compactAtPercent: number | null;
  /** How many times this conversation has been compacted. */
  compactions: number;
}

export const APPROVAL_CHOICES = ["once", "session", "always", "deny"] as const;
export type ApprovalChoice = (typeof APPROVAL_CHOICES)[number];

export const APPROVAL_STYLES = ["primary", "danger", ""] as const;
export type ApprovalStyle = (typeof APPROVAL_STYLES)[number];

export interface ApprovalOption {
  choice: ApprovalChoice;
  label: string;
  style: ApprovalStyle;
}

/** A Hermes exec approval (`ExecApprovalPrompt`). `id` is its `request_id`. */
export interface ApprovalCard {
  id: string;
  botId: string;
  conversationId: string;
  /** The full command awaiting approval. */
  command: string;
  /** Why Hermes flagged it. */
  description: string;
  /** Hermes's own rendering of the prompt (markdown). */
  text: string;
  /** Allowed answers, in display order. Hermes may offer only "deny". */
  options: ApprovalOption[];
  smartDenied: boolean;
  createdAt: Timestamp;
  expiresAt: Timestamp | null;
}

/** A Hermes `clarify` question. `id` is its `clarify_id`. */
export interface QuestionCard {
  id: string;
  botId: string;
  conversationId: string;
  text: string;
  /** Empty for an open-ended question. */
  choices: string[];
  multiSelect: boolean;
  /** Whether a free-text answer is accepted ("Other"). Always true for open-ended questions. */
  allowText: boolean;
  createdAt: Timestamp;
  expiresAt: Timestamp | null;
}

/**
 * - choices: indices into `QuestionCard.choices`; exactly one unless `multiSelect`
 * - text: a free-text answer ("Other", or an open-ended question)
 * - skip: decline this question (Hermes stops asking the rest)
 */
export type QuestionAnswer =
  | { kind: "choices"; indices: number[] }
  | { kind: "text"; text: string }
  | { kind: "skip" };

/**
 * How an approval settled. A choice when it is known; "resolved" when it was
 * answered some other way (a typed `/approve`) and the choice is not known;
 * "expired" on timeout; "cancelled" when the turn was interrupted or the
 * session closed (Hermes treats both as deny).
 */
export const APPROVAL_OUTCOMES = [...APPROVAL_CHOICES, "resolved", "expired", "cancelled"] as const;
export type ApprovalOutcome = (typeof APPROVAL_OUTCOMES)[number];
export const QUESTION_OUTCOMES = ["answered", "skipped", "expired", "cancelled"] as const;
export type QuestionOutcome = (typeof QUESTION_OUTCOMES)[number];

// ── Requests (client → server) and their results ───────────────────────────

/** Every operation: its params and its successful result. */
export interface Ops {
  ping: { params: Record<string, never>; result: Record<string, never> };
  "bots.list": { params: Record<string, never>; result: { bots: Bot[] } };
  /**
   * Make a bot: a new Hermes profile with the gateway's default settings and
   * plugins. `id` matches `BOT_ID_PATTERN`; an existing profile is a `conflict`.
   * `unavailable` when the gateway wasn't given the defaults. The model isn't
   * checked until `bot.configure`.
   */
  "bot.create": {
    params: { id: string; name: string; soul?: string; avatarDataUrl?: string; model?: ModelRef };
    result: { bot: BotDetail };
  };
  "bot.describe": { params: { botId: string }; result: { bot: BotDetail } };
  /**
   * Change any of a bot's settings; omitted ones stay. `skills` and `toolsets`
   * switch the named ones only. A skill from `availableSkills` switched on is
   * installed; switching a skill off disables it, never uninstalls it. A model
   * Hermes refuses is a `bad_request` carrying Hermes's reason, and then
   * nothing changes.
   */
  "bot.configure": {
    params: {
      botId: string;
      name?: string;
      description?: string;
      soul?: string;
      model?: ModelRef;
      skills?: Record<string, boolean>;
      toolsets?: Record<string, boolean>;
      memory?: { enabled: boolean; bank?: string };
      servers?: Record<string, boolean>;
      /** `servers.t3`, for clients from before `servers`. */
      t3?: { enabled: boolean };
    };
    result: { bot: BotDetail };
  };
  /** Set the avatar, or clear it with null. */
  "bot.avatar": { params: { botId: string; avatarDataUrl: string | null }; result: { bot: BotDetail } };
  /**
   * Move the bot's profile to the trash (`~/.hermes/trash/<id>-<time>`), from
   * which it can be restored by hand. `forbidden` for `default` and for a
   * profile that isn't a garage bot.
   */
  "bot.delete": { params: { botId: string }; result: Record<string, never> };
  "conversations.list": {
    params: { botId: string; cursor?: string; limit?: number };
    result: { conversations: Conversation[]; nextCursor: string | null };
  };
  "conversations.create": {
    params: { botId: string; title?: string };
    result: { conversation: Conversation };
  };
  /**
   * Delete a conversation and its messages for good. `forbidden` for the bot's
   * home conversation; `conflict` while the bot works in it or a card waits.
   */
  "conversation.delete": { params: { botId: string; conversationId: string }; result: Record<string, never> };
  /**
   * Hermes's `/new`: the conversation's next turn starts from a fresh session.
   * Hermes's reply arrives as a `system` message, as does a refusal mid-turn.
   */
  "conversation.reset": { params: { botId: string; conversationId: string }; result: Record<string, never> };
  /** Hermes's `/compress`: summarize the conversation's context. Replies as `conversation.reset` does. */
  "conversation.compact": { params: { botId: string; conversationId: string }; result: Record<string, never> };
  "history.get": {
    params: { botId: string; conversationId: string; before?: string; limit?: number };
    /** Oldest first. `nextCursor` pages further back; null at the start. */
    result: { messages: Message[]; nextCursor: string | null };
  };
  "cards.list": {
    params: { botId?: string };
    result: { approvals: ApprovalCard[]; questions: QuestionCard[] };
  };
  /** `text` may be empty when `attachments` isn't. */
  "message.send": {
    params: {
      botId: string;
      conversationId: string;
      clientMessageId: string;
      text: string;
      attachments?: AttachmentUpload[];
    };
    result: { message: Message };
  };
  /** `data` is the file, base64. */
  "attachment.get": { params: { attachmentId: string }; result: { attachment: Attachment; data: string } };
  "model.get": {
    params: { botId: string; conversationId: string };
    result: { current: ModelRef; providers: ModelProvider[] };
  };
  /**
   * Switch this conversation's model only, through Hermes's `/model --session`.
   * Hermes's reply follows as a system message, then a `model` event.
   */
  "model.set": {
    params: { botId: string; conversationId: string; model: string; provider: string };
    result: Record<string, never>;
  };
  "turn.cancel": {
    params: { botId: string; conversationId: string };
    result: { cancelled: boolean };
  };
  "approval.respond": {
    params: { botId: string; conversationId: string; approvalId: string; choice: ApprovalChoice };
    /** `applied` is false when the card was already settled; `outcome` is how it settled. */
    result: { applied: boolean; outcome: ApprovalOutcome };
  };
  "question.respond": {
    params: { botId: string; conversationId: string; questionId: string; answer: QuestionAnswer };
    result: { applied: boolean; outcome: QuestionOutcome };
  };
  "read.mark": {
    params: { botId: string; conversationId: string; messageId: string };
    result: { unreadCount: number; botUnreadCount: number };
  };
  "notify.rules.get": { params: Record<string, never>; result: { rules: NotifyRule[] } };
  /** Replaces the whole list. First match wins; no match is silent. */
  "notify.rules.set": { params: { rules: NotifyRule[] }; result: { rules: NotifyRule[] } };
  "departments.get": { params: Record<string, never>; result: DepartmentLayout };
  /** Replaces the whole layout. */
  "departments.set": { params: DepartmentLayout; result: DepartmentLayout };
  "cron.list": { params: { botId: string }; result: { jobs: CronJob[] } };
  /** Runs newest first. With `jobId`, that job's; with `route`, that route's; with neither, all of them. */
  "runs.list": {
    params: { botId: string; jobId?: string; route?: string; limit?: number };
    result: { runs: Run[] };
  };
  /** A run's messages, oldest first. */
  "run.transcript": { params: { botId: string; sessionId: string }; result: { messages: RunMessage[] } };
  /** The run that sent a scheduled or webhook result, or null. */
  "run.forMessage": {
    params: { botId: string; conversationId: string; messageId: string };
    result: { sessionId: string | null };
  };
  "watchers.list": { params: { botId: string }; result: { watchers: Watcher[] } };
  /** Null while no agent holds the conversation, which is after a restart until its next turn. */
  "conversation.context": {
    params: { botId: string; conversationId: string };
    result: { context: ConversationContext | null };
  };
  /**
   * The workstation's presence, from its presence service: GNOME's idle time and
   * screen lock. A report ends when its connection closes. Feature `presence`.
   */
  "presence.report": { params: { idleMs: number; locked: boolean }; result: Record<string, never> };
  /** The gateway's VAPID public key (base64url), the `applicationServerKey` to subscribe with. Feature `push`. */
  "push.key": { params: Record<string, never>; result: { publicKey: string } };
  /** This device's Web Push subscription, replacing its last one. Feature `push`. */
  "push.register": { params: { subscription: PushSubscriptionData }; result: Record<string, never> };
  /**
   * The alert feed: every open alert, then the most recently updated resolved
   * ones, up to `limit` (default 50, at most 200) in all. Feature `alerts`.
   */
  "alerts.list": { params: { limit?: number }; result: { alerts: Alert[]; paddock: PaddockStatus } };
  "alert.rules.get": { params: Record<string, never>; result: { rules: AlertRule[] } };
  /** Replaces the whole list. First match wins; no match is silent. */
  "alert.rules.set": { params: { rules: AlertRule[] }; result: { rules: AlertRule[] } };
}

/** A browser's `PushSubscription.toJSON()`. */
export interface PushSubscriptionData {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** A push's payload, decrypted by the app's service worker. Tapping it opens the conversation, or the alert feed. */
export type PushPayload = MessagePushPayload | AlertPushPayload;

export interface MessagePushPayload {
  title: string;
  body: string;
  /** The rule asked for a sound. */
  sound: boolean;
  /** Every bot's unread count, when the rule counts toward the badge. */
  badge: number | null;
  botId: string;
  conversationId: string;
  messageId: string;
}

/** An alert's push: titled "Paddock", with the alert's title as its body. Never the detail. */
export interface AlertPushPayload {
  title: string;
  body: string;
  sound: boolean;
  /** The badge, when the rule counts toward it. */
  badge: number | null;
  alertId: string;
}

// ── Alerts ─────────────────────────────────────────────────────────────────

/**
 * What a problem is. paddock decides problems; hosts report what happened.
 * - unit-failed: a systemd unit on `host` failed (`subject`: the unit, without `.service`)
 * - host-silent: no heartbeat from `host` in 5 min (15 during a deploy)
 * - check-down / check-slow: an active check paddock runs (`subject`: the check)
 * - garage-unreachable: paddock can't deliver to garage
 * - deploy-failed / deploy-ok: one commit across the fleet (`host` "fleet", `subject` the short revision)
 */
export const ALERT_TYPES = [
  "unit-failed",
  "host-silent",
  "check-down",
  "check-slow",
  "garage-unreachable",
  "deploy-failed",
  "deploy-ok",
] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

export const ALERT_STATUSES = ["open", "resolved"] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

/**
 * A problem paddock opened: one card, updated in place. It can ring only when it
 * opens. A reopen within 30 min of resolving is a flap: the same alert, `flaps`
 * one higher, and it never rings.
 */
export interface Alert {
  /** paddock's id. Upsert by it. */
  id: string;
  host: string;
  subject: string;
  type: AlertType;
  status: AlertStatus;
  flaps: number;
  /** One line, e.g. "hermes-state failed on bots". A push's body. */
  title: string;
  /** Plain text: the unit's last journal lines, the check's output, the deploy's hosts. May be empty. */
  detail: string;
  openedAt: Timestamp;
  resolvedAt: Timestamp | null;
  updatedAt: Timestamp;
  /** Whether it rang when it opened: a rule matched and asked for a sound, desktop or badge. */
  rang: boolean;
}

/**
 * One alert rule. `host`, `subject` and `type` are globs (`*` any run, `?` one
 * character); an omitted one matches anything. A rule whose sound, desktop and
 * badge are all off matches and stays silent: "Stop ringing for this".
 */
export interface AlertRule extends Notify {
  host?: string;
  subject?: string;
  type?: string;
}

/**
 * paddock as garage last heard from it. Stale (`lastSeenAt` older than
 * `staleAfterS`, or null) shows grey. `inventory` fills the rule editor's pickers.
 */
export interface PaddockStatus {
  lastSeenAt: Timestamp | null;
  staleAfterS: number;
  inventory: { hosts: string[]; subjects: string[] };
}

export type Op = keyof Ops;

const opNames: Record<Op, true> = {
  ping: true,
  "bots.list": true,
  "bot.create": true,
  "bot.describe": true,
  "bot.configure": true,
  "bot.avatar": true,
  "bot.delete": true,
  "conversations.list": true,
  "conversations.create": true,
  "conversation.delete": true,
  "conversation.reset": true,
  "conversation.compact": true,
  "history.get": true,
  "cards.list": true,
  "message.send": true,
  "attachment.get": true,
  "model.get": true,
  "model.set": true,
  "turn.cancel": true,
  "approval.respond": true,
  "question.respond": true,
  "read.mark": true,
  "notify.rules.get": true,
  "notify.rules.set": true,
  "departments.get": true,
  "departments.set": true,
  "cron.list": true,
  "runs.list": true,
  "run.transcript": true,
  "run.forMessage": true,
  "watchers.list": true,
  "conversation.context": true,
  "presence.report": true,
  "push.key": true,
  "push.register": true,
  "alerts.list": true,
  "alert.rules.get": true,
  "alert.rules.set": true,
};
export const OPS = Object.keys(opNames) as Op[];
export type Params<O extends Op> = Ops[O]["params"];
export type Result<O extends Op> = Ops[O]["result"];

export type RequestFrame = {
  [O in Op]: { type: "request"; id: string; op: O; params: Params<O> };
}[Op];

export const ERROR_CODES = [
  "bad_request",
  "unknown_op",
  "not_found",
  "forbidden",
  "conflict",
  "unavailable",
  "internal",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ProtocolErrorBody {
  code: ErrorCode;
  message: string;
}

export type ResponseFrame =
  | { [O in Op]: { type: "response"; id: string; op: O; ok: true; result: Result<O> } }[Op]
  | { type: "response"; id: string; op: string; ok: false; error: ProtocolErrorBody };

// ── Events (server → client) ───────────────────────────────────────────────

export interface Events {
  /** A bot was made, its settings changed, or it came online or went offline. Upsert by `bot.id`. */
  bot: { bot: Bot };
  /** A bot was deleted. Drop it and its conversations. */
  "bot.deleted": { botId: string };
  /**
   * A message's complete current state: new, finished streaming, or edited
   * later. Upsert by `message.id`; it replaces any draft with that id.
   * `notify` is set when a bot message first arrives whole and a rule
   * matches; otherwise null (silent).
   */
  message: { message: Message; notify: Notify | null };
  /**
   * Streaming progress on a message not yet final. Apply with `applyDelta`
   * (`text.slice(0, offset) + append`). The first delta for an unknown
   * `messageId` starts a draft. A `message` event with the same id ends it.
   */
  "message.delta": {
    botId: string;
    conversationId: string;
    messageId: string;
    offset: number;
    append: string;
  };
  "message.deleted": { botId: string; conversationId: string; messageId: string };
  /** Conversation created or changed (title, updatedAt, lastMessage). Upsert by id. */
  conversation: { conversation: Conversation };
  /** A conversation was deleted. Drop it and its messages. */
  "conversation.deleted": { botId: string; conversationId: string };
  /** The bot started or finished work in a conversation. `status` is Hermes's live status line. */
  activity: {
    botId: string;
    conversationId: string;
    state: ActivityState;
    status: string | null;
  };
  "approval.requested": { approval: ApprovalCard };
  "approval.resolved": {
    botId: string;
    conversationId: string;
    approvalId: string;
    outcome: ApprovalOutcome;
  };
  "question.requested": { question: QuestionCard };
  "question.resolved": {
    botId: string;
    conversationId: string;
    questionId: string;
    outcome: QuestionOutcome;
  };
  /** Read state changed (new message from the bot, or a device marked read). */
  unread: {
    botId: string;
    conversationId: string;
    unreadCount: number;
    botUnreadCount: number;
    lastReadMessageId: string | null;
  };
  /** A device replaced the notification rules. */
  "notify.rules": { rules: NotifyRule[] };
  /** A device replaced the department layout, or a deleted bot left it. */
  departments: DepartmentLayout;
  /** A conversation's context after a turn ended. Null when nothing is known, as after a compaction. */
  context: { botId: string; conversationId: string; context: ConversationContext | null };
  /** After a `model.set`: the conversation's model now, whether or not the switch took. */
  model: { botId: string; conversationId: string; current: ModelRef };
  /**
   * An alert opened, changed or resolved. Upsert by `alert.id`. `notify` is set
   * when it rings now: it just opened and a rule matched. Otherwise null.
   */
  alert: { alert: Alert; notify: Notify | null };
  /** A device replaced the alert rules. */
  "alert.rules": { rules: AlertRule[] };
  /** paddock reported in (about every 60 s), or its inventory changed. */
  paddock: { paddock: PaddockStatus };
}

export type EventName = keyof Events;

// Written as a record so adding an event to `Events` without listing it here fails to compile.
const eventNames: Record<EventName, true> = {
  bot: true,
  "bot.deleted": true,
  message: true,
  "message.delta": true,
  "message.deleted": true,
  conversation: true,
  "conversation.deleted": true,
  activity: true,
  "approval.requested": true,
  "approval.resolved": true,
  "question.requested": true,
  "question.resolved": true,
  unread: true,
  "notify.rules": true,
  departments: true,
  context: true,
  model: true,
  alert: true,
  "alert.rules": true,
  paddock: true,
};
export const EVENT_NAMES = Object.keys(eventNames) as EventName[];
export type EventData<E extends EventName> = Events[E];

export type EventFrame = {
  [E in EventName]: { type: "event"; seq: number; event: E; data: EventData<E> };
}[EventName];

// ── Handshake ──────────────────────────────────────────────────────────────

/** Where a client left off: the server's stream id and the last event seq it processed. */
export interface ResumePoint {
  stream: string;
  seq: number;
}

export interface HelloFrame {
  type: "hello";
  /** Major versions the client speaks. */
  protocols: number[];
  /**
   * The device's token, from `garage-gateway pair <name>`. Never put it in the URL.
   * Omitted only by the workstation's presence service: such a connection may
   * `ping` and `presence.report`, gets no events, and any other op is `forbidden`.
   */
  token?: string;
  client: { name: string; version: string };
  /**
   * Optional capabilities the client understands. The server sends anything a
   * v1 client could not handle (new enum values, events that need action) only
   * to clients that announced the matching feature.
   */
  features?: string[];
  resume?: ResumePoint;
}

export interface WelcomeFrame {
  type: "welcome";
  protocol: number;
  server: { name: string; version: string };
  /** Device name bound to the token. */
  device: { id: string; name: string };
  /** Current event stream id and its latest seq. */
  stream: string;
  seq: number;
  /** True: events after `resume.seq` follow. False: the client must refetch state. */
  resumed: boolean;
  /** Optional capabilities beyond the base protocol. */
  features: string[];
}

export const BYE_CODES = ["unauthorized", "unsupported_protocol", "bad_hello", "handshake_timeout", "shutdown"] as const;
export type ByeCode = (typeof BYE_CODES)[number];

/** Sent right before the server closes the socket. */
export interface ByeFrame {
  type: "bye";
  code: ByeCode;
  message: string;
  /** False: reconnecting with the same token and protocols will fail again. */
  retry: boolean;
}

export type ClientFrame = HelloFrame | RequestFrame;
export type ServerFrame = WelcomeFrame | ByeFrame | ResponseFrame | EventFrame;

/** WebSocket close codes the server uses (with a matching `bye` frame). */
export const CloseCode = {
  normal: 1000,
  unauthorized: 4001,
  unsupportedProtocol: 4002,
  badHello: 4003,
  handshakeTimeout: 4004,
  shutdown: 4005,
} as const;
