# garage protocol, v1

Pre-release: v1 changes in place until a client ships.

The wire contract between the gateway (`gateway/`, a Hermes channel plugin) and its clients: the Bots section in the T3 fork now, the phone app later. The types are in [`src/messages.ts`](src/messages.ts) and the client is [`src/client.ts`](src/client.ts).

The package ships TypeScript source with no build step, like T3's own workspace packages. The phone app depends on it as `"@garage/protocol": "link:../protocol"`; the T3 fork carries a copy as a workspace package. It needs a bundler that compiles TypeScript in dependencies (Vite, Metro) and `allowImportingTsExtensions` in the consumer's tsconfig. Plain Node can't import it from `node_modules`.

## Transport

- `ws://` over the WireGuard mesh. The URL carries no secrets. Suggested path: `/v1`.
- A device may hold several connections at once, for example two windows. Each gets every event.
- Text frames, one JSON object each, of at most 16 MiB.
- One connection serves every bot. Each bot is a Hermes profile, and its `id` is the profile name.

## Frames

Every frame has a `type`:

| `type` | Direction | Purpose |
|---|---|---|
| `hello` | client to server | First frame. Carries the token |
| `welcome` | server to client | Handshake accepted |
| `bye` | server to client | Sent just before the server closes the socket |
| `request` | client to server | `{id, op, params}` |
| `response` | server to client | `{id, op, ok: true, result}` or `{id, op, ok: false, error: {code, message}}` |
| `event` | server to client | `{seq, event, data}` |

Request `id`s are chosen by the client and unique per connection. Responses echo `id` and `op`. A response can arrive before or after the events its request caused.

## Handshake and auth

1. The client opens the socket and sends `hello`: `protocols` (the major versions it speaks), `token`, `client: {name, version}`, and optionally `features` and `resume: {stream, seq}`.
2. The server checks the token. Tokens are per device, so the token identifies the device.
3. On success, the server sends `welcome` with the chosen `protocol`, `device`, `stream`, `seq`, `resumed` and `features`.

**Tokens**, as Maus does it: on the gateway's host, `sudo garage-gateway pair <name>` prints a six-digit token for that device. Type it into the device's token box. The gateway keeps only its hash. `garage-gateway devices` lists devices and `garage-gateway revoke <name>` unpairs one.

**No token** is allowed for the workstation's presence service only: that connection may `ping` and `presence.report`, gets no events, and any other op is `forbidden`.

The server sends nothing before `welcome` and accepts no `request` before `hello`.

If the handshake fails, the server sends `bye` and then closes the socket:

| `bye.code` | Close code | `retry` |
|---|---|---|
| `unauthorized` | 4001 | false |
| `unsupported_protocol` | 4002 | false |
| `bad_hello` | 4003 | false |
| `handshake_timeout` (no `hello` within 10 s) | 4004 | true |
| `shutdown` | 4005 | true |

A client never reconnects after `retry: false`, or after close codes 4001 to 4003.

## Events, ordering and resume

- Every event carries `seq`, an integer that rises by exactly 1 per event within a `stream`.
- One stream covers every bot and every conversation, and every device gets every event. Unread changes and messages sent from one device reach the others this way.
- `stream` is an opaque id. The server changes it whenever it cannot guarantee continuity, for example after a restart without a persisted event log.
- The server keeps a replay buffer of recent events. Its size is the server's choice. Minutes to hours is enough.

On reconnect, the client sends `resume: {stream, seq}`, where `seq` is the last event it processed. Then:

- **The server still has every event after `seq` in that stream:** `welcome.resumed = true`, then those events in order, then live events.
- **Otherwise:** `welcome.resumed = false`, and `welcome.seq` is the current head. The client drops transient state (drafts, activity) and refetches what it shows: `bots.list`, `conversations.list`, `cards.list`, and the open conversation's `history.get`.

Clients drop events with `seq` at or below the last one they processed. A gap (`seq` > last + 1) means something was lost: the client closes the socket and resumes. The bundled client does all of this. Persist `client.resumePoint` to resume across app restarts.

## Liveness

Browsers can't send WebSocket ping frames, so the client sends the `ping` op every 20 s. If no frame of any kind arrives between two pings, it reconnects. The server may close a connection that has been silent for 60 s.

## Ops

All params and results are objects. Optional params may be omitted.

| `op` | Params | Result |
|---|---|---|
| `ping` | `{}` | `{}` |
| `bots.list` | `{}` | `{bots: Bot[]}`. A bot is `{id, name, unreadCount, avatar, online, lastMessage, updatedAt}`. `avatar` is the Hermes profile's avatar as a data URL, or null. `online`: the profile is running in Hermes. `lastMessage` and `updatedAt` are its most recently updated conversation's, or null with none |
| `bot.create` | `id, name, soul?, avatarDataUrl?, model?: {provider, model}` | `{bot: BotDetail}`. See [Bots](#bots) |
| `bot.describe` | `botId` | `{bot: BotDetail}` |
| `bot.configure` | `botId, name?, description?, soul?, model?: {provider, model}, skills?: {[name]: boolean}, toolsets?: {[name]: boolean}, memory?: {enabled, bank?}, servers?: {[name]: boolean}, t3?: {enabled}` | `{bot: BotDetail}` |
| `bot.avatar` | `botId, avatarDataUrl` (null clears) | `{bot: BotDetail}` |
| `bot.delete` | `botId` | `{}` |
| `conversations.list` | `botId, cursor?, limit?` | `{conversations, nextCursor}`, most recently updated first. A conversation is `{id, botId, title, home, createdAt, updatedAt, lastMessage, unreadCount, lastReadMessageId, activity}`; `home` marks the bot's home conversation, where scheduled results go |
| `conversations.create` | `botId, title?` | `{conversation}` |
| `conversation.delete` | `botId, conversationId` | `{}`. Deletes the conversation and its messages for good. `forbidden` for the bot's home conversation, `conflict` while the bot works in it or one of its cards waits |
| `conversation.reset` | `botId, conversationId` | `{}`. Hermes's `/new`: the next turn starts a fresh session. See [Commands](#commands) |
| `conversation.compact` | `botId, conversationId` | `{}`. Hermes's `/compress`: summarizes the conversation's context. See [Commands](#commands) |
| `history.get` | `botId, conversationId, before?, limit?` | `{messages, nextCursor}`. Messages are oldest first. Pass `nextCursor` as `before` to page back. Null means the start |
| `cards.list` | `botId?` | `{approvals, questions}`: every pending card |
| `message.send` | `botId, conversationId, clientMessageId, text, attachments?` | `{message}`: the stored user message. See [Attachments](#attachments) |
| `attachment.get` | `attachmentId` | `{attachment, data}`. `data` is the file, base64 |
| `model.get` | `botId, conversationId` | `{current, providers}`. See [Models](#models) |
| `model.set` | `botId, conversationId, model, provider` | `{}`. Switches this conversation only |
| `turn.cancel` | `botId, conversationId` | `{cancelled}` |
| `approval.respond` | `botId, conversationId, approvalId, choice` | `{applied, outcome}` |
| `question.respond` | `botId, conversationId, questionId, answer` | `{applied, outcome}` |
| `read.mark` | `botId, conversationId, messageId` | `{unreadCount, botUnreadCount}` |
| `notify.rules.get` | `{}` | `{rules}` |
| `notify.rules.set` | `rules` | `{rules}`. Replaces the whole list. An invalid rule is a `bad_request` |
| `departments.get` | `{}` | `{departments, ungrouped}`. See [Departments](#departments) |
| `departments.set` | `departments, ungrouped` | `{departments, ungrouped}`. Replaces the whole layout. An invalid one is a `bad_request` |
| `cron.list` | `botId` | `{jobs}`. See [Runs](#runs) |
| `runs.list` | `botId, jobId?, route?, limit?` | `{runs}`, newest first. With `jobId`, that job's runs; with `route`, that webhook route's; with neither, all of them. Both is a `bad_request`. See [Runs](#runs) |
| `run.transcript` | `botId, sessionId` | `{messages}`, oldest first. A session not in this bot's store is `not_found` |
| `run.forMessage` | `botId, conversationId, messageId` | `{sessionId}`, the run that sent a scheduled or webhook result, or null |
| `watchers.list` | `botId` | `{watchers}`. See [Runs](#runs) |
| `conversation.context` | `botId, conversationId` | `{context}`, or `{context: null}` when nothing is known. See [Runs](#runs) |
| `presence.report` | `idleMs, locked` | `{}`. See [Presence and push](#presence-and-push) |
| `push.key` | `{}` | `{publicKey}`. See [Presence and push](#presence-and-push) |
| `push.register` | `subscription` | `{}`. See [Presence and push](#presence-and-push) |
| `alerts.list` | `limit?` | `{alerts, paddock}`. See [Alerts](#alerts) |
| `alert.rules.get` | `{}` | `{rules}` |
| `alert.rules.set` | `rules` | `{rules}`. Replaces the whole list. An invalid rule is a `bad_request` |

`limit` defaults to 50, with a maximum of 200. Cursors are opaque strings.

Message ids are the gateway's, and one id names one message everywhere: in live events, in `history.get`, and in `read.mark`. A refetch must not turn a message seen live into a duplicate.

`message.send` is idempotent on `clientMessageId` for at least 10 minutes. A retry returns the same `message` and does not start a second turn. Retry with the same id after `connection_lost`.

Error `code`s:

| Code | Meaning |
|---|---|
| `bad_request` | Params failed validation |
| `unknown_op` | The server doesn't know the op |
| `not_found` | Unknown bot, conversation, card or message |
| `forbidden` | This device may not do that, for example answer an approval when `approvals.approvers` is narrowed, or delete a profile that isn't a garage bot |
| `conflict` | A `clientMessageId` was reused for a different message, `bot.create` named a profile that exists, or `bot.configure` changed a server entry set by hand |
| `unavailable` | The bot's profile isn't running, or the gateway can't make bots |
| `internal` | |

The client adds its own codes: `timeout`, `connection_lost` and `closed`.

## Events

| `event` | `data` |
|---|---|
| `bot` | `{bot}`, a `bots.list` row. A bot was made, its settings changed, or it came online or went offline. Upsert by id |
| `bot.deleted` | `{botId}` |
| `message` | `{message, notify}`. A message's complete current state: new, finished streaming, or edited later. Upsert by id. It replaces any draft with that id. `notify`: see [Notifications](#notifications) |
| `message.delta` | `{botId, conversationId, messageId, offset, append}`. Streaming progress, applied as `text = text.slice(0, offset) + append` (`applyDelta`). An unknown `messageId` starts a draft |
| `message.deleted` | `{botId, conversationId, messageId}` |
| `conversation` | `{conversation}`. Created or changed, including its `lastMessage`. Upsert by id. A client keeps a bot's `lastMessage` and `updatedAt` current from these |
| `conversation.deleted` | `{botId, conversationId}`. Drop it and its messages |
| `activity` | `{botId, conversationId, state: "idle"\|"working", status}`. The latest one wins |
| `approval.requested` / `approval.resolved` | `{approval}` / `{…, approvalId, outcome}` |
| `question.requested` / `question.resolved` | `{question}` / `{…, questionId, outcome}` |
| `unread` | `{botId, conversationId, unreadCount, botUnreadCount, lastReadMessageId}` |
| `notify.rules` | `{rules}`. The rules a device just set |
| `departments` | `{departments, ungrouped}`. The layout a device just set, or the layout after a deleted bot left it |
| `context` | `{botId, conversationId, context}`. A conversation's context after a turn ended. See [Runs](#runs) |
| `model` | `{botId, conversationId, current}`. A conversation's model after a `model.set` settled, whether or not it changed |
| `alert` | `{alert, notify}`. An alert opened, changed or resolved. Upsert by id. `notify`: see [Alerts](#alerts) |
| `alert.rules` | `{rules}`. The alert rules a device just set |
| `paddock` | `{paddock}`. paddock reported in, about every 60 s |

A user message is echoed as a `message` event to every device, including the sender. The sender matches it to its own message by `clientMessageId`.

## Bots

A bot is a Hermes profile (`~/.hermes/profiles/<id>`, or `default` for the root) whose `config.yaml` enables the garage plugin. One made by hand or by `bot.create` is listed at once, and served once Hermes picks the profile up.

`BotDetail` is `{id, name, description, soul, avatar, model, skills, availableSkills, toolsets, memory, servers, t3}`:

- `name`: `display_name` in the profile's `profile.yaml`, else the id title-cased. At most 64 characters.
- `soul`: `SOUL.md`. `description`: the profile's description.
- `avatar`: a data URL, or null. PNG, JPEG or WebP of at most 2 MB (`MAX_AVATAR_BYTES`); anything else is a `bad_request`.
- `model`: `{provider, model}`, the bot's default model, or null. A conversation's `model.set` doesn't change it.
- `skills`: `[{name, enabled}]`, every installed skill.
- `availableSkills`: `[{name, category, description}]`, the skills in the package's optional set (Hermes's `optional-skills/`) the bot doesn't have. A catalog stub that would fetch its skill from another repo isn't offered.
- `toolsets`: `[{name, enabled}]`, the toolsets of garage chats (Hermes's `platform_toolsets.garage`, not the CLI's).
- `memory`: `{enabled, bank}`. `enabled` is `memory.provider: hindsight` in `config.yaml`; `bank` is `bank_id` in `hindsight/config.json`, or null.
- `servers`: `[{name, description, enabled, editable}]`, the MCP servers the host offers (T3 Code, Plane, GitHub). `enabled` is the bot's `mcp_servers.<name>` being that server's proxy at the bot's own path (`<proxy>/<id>`). `editable` is false when the bot's entry was set by hand. Absent from an older gateway.
- `t3`: `{enabled, editable}`, the `t3` entry of `servers`, for clients from before it. Absent when the host offers no `t3`.

**`bot.create`** takes an `id` matching `^[a-z][a-z0-9-]{0,31}$` (`BOT_ID_PATTERN`); Hermes refuses a few more (`hermes`, `test`, `tmp`, `root`, `sudo`) as a `bad_request`. An existing profile is a `conflict`. The gateway makes the profile with Hermes's `profiles.create`, copies in the plugins Nix provides, writes `config.yaml` from Nix's defaults with garage enabled and `model` if given, `hindsight/config.json` with the bank named after the bot, `SOUL.md`, the display name and the avatar, and the shared `.env` last. The model isn't checked at create, because Hermes checks a model against the profile's keys. A create that fails partway moves what it made to the trash. Without the defaults from Nix, `bot.create` is `unavailable`.

**`bot.configure`** changes only what it's given. `skills` and `toolsets` switch the named ones and leave the rest; an unknown name is a `bad_request`. A skill from `availableSkills` switched on is installed with Hermes's own installer, from the package; switched off, a skill is disabled (`skills.disabled`), never uninstalled, so the bot keeps any edits it made to it. `memory.enabled` sets or clears `memory.provider`, and `memory.bank` sets the bank. `servers` adds or removes the named `mcp_servers` entries (`t3: {enabled}` is `servers.t3`); the running gateway connects or drops them within a housekeeping tick. A name the host doesn't offer is a `bad_request`, and one whose entry was set by hand is a `conflict`. Hermes checks a `model`; one it refuses is a `bad_request` whose message is Hermes's reason, and then nothing changes. Every param is checked before anything is written.

**`bot.delete`** moves the profile to `~/.hermes/trash/<id>-<UTC time>`; moving it back restores it. The gateway keeps the bot's conversations. `default` and a profile that isn't a garage bot are `forbidden`.

`bot.create`, `bot.configure` and `bot.avatar` emit `bot`; `bot.delete` emits `bot.deleted`, then `departments` if the bot was in the layout.

## Departments

Departments are the owner's groups of bots. The gateway stores one layout, and every device shows the same one.

- `departments` is `[{id, name, bots}]` in display order. The client picks `id`, and it must be unique in the layout. `name` is 1 to 64 characters, trimmed. `bots` is bot ids in display order.
- `ungrouped` is the order of the bots in no department.
- A bot is in at most one place. A bot the layout doesn't name goes at the end of `ungrouped`, so a new bot shows up without a write.
- The gateway doesn't check that a named bot exists, so an offline bot keeps its place. `bot.delete` takes the bot out.
- Before the first `departments.set`, `departments.get` returns `{departments: [], ungrouped: []}`.

## Runs

These ops show what a bot does on its own, and how full a conversation's context is. The gateway reads it from Hermes's stores, with the same functions Hermes's own dashboard uses to inspect one profile, and never writes to them.

- **Jobs.** `cron.list` returns `{id, name, schedule, enabled, state, nextRunAt, lastRunAt, lastStatus, lastError}` from the profile's cron store. `schedule` is the text Hermes shows for the schedule.
- **Runs.** `runs.list` returns `{sessionId, kind, name, jobId, startedAt, endedAt, status, messageCount, toolCalls, tokens}`. `kind` is `cron` or `webhook`. A scheduled run is one execution of its job, and a script-only job's run has no `sessionId`. A webhook run is a Hermes session with source `webhook`, and its `name` is the route.
- **Transcripts.** `run.transcript` returns `{id, role, text, reasoning, toolCalls, toolCallId, toolName, at}`. `role` is `user` for the prompt, `assistant`, or `tool` for a tool's result, which is cut at 4000 characters. `reasoning` is the model's, when the provider returned it. Each of `toolCalls` is `{id, name, arguments}`, with the arguments as the model wrote them.
- **A result's run.** A message a run sent has `runSessionId`. Hermes names the run when it delivers a scheduled result. A webhook result carries no name, so a few seconds after it arrives the gateway looks for a webhook run that started within the hour before it and has the result's text as a reply. When it finds one, the message arrives again with `runSessionId`. A notice the run sent (a memory recall, a restart) is no reply, so it gets none. `run.forMessage` does the same lookup on request. For a scheduled result Hermes didn't name the run of, which is every one from before the gateway kept the name, it takes the last run of the result's job to start before the result. A run it finds is kept on the message.
- **Watchers.** `watchers.list` returns `{name, kind, deliver, enabled, description, createdAt?, event?, lease?}`. `kind` is `static` for a route Nix writes, `dynamic` for one a bot made, or `mcp_event` for an event subscription to T3 or another MCP server, which also has `event` and `lease`. A lease past `expiresAt` has lapsed. Secrets are never sent.
- **Context.** `conversation.context` and the `context` event carry `{used, window, percent, compactAt, compactAtPercent, compactions}`, the figures Hermes's status bar shows, read from the agent holding the conversation. `compactAt` is where Hermes compacts on its own. The gateway sends `context` when a turn ends. Only an agent can measure, and none holds a conversation after a restart or an eviction until its next turn. Until then the gateway answers with the last figures it kept for the Hermes session the conversation is in. A `/new` or a compaction starts another session, so after one there are no figures until the next turn, and the event carries `context: null`.

## Messages

`role` is `user`, `assistant` or `system`. `text` is markdown. `source` says why the message exists, and notification rules match on it:

| `source` | Meaning |
|---|---|
| `chat` | A user message, or a reply to one |
| `cron` | A scheduled job's result. Carries `job: {id, name}`. Either may be null when unknown |
| `proactive` | The bot acting on its own: async delivery, webhook routines |
| `system` | Gateway notices, such as Hermes's busy acks (`⚡ Interrupting…`, `⏳ Queued…`) |

## Attachments

Every message carries `attachments`, each `{id, name, mimeType, size}`, possibly none. `attachment.get` fetches one's bytes. A client renders `image/*` inline and offers anything else as a download.

`message.send` takes `attachments: [{name, mimeType, data}]`, `data` base64, at most 10 MiB decoded in all (`MAX_ATTACHMENT_BYTES`). `text` may then be empty. An `image/*` attachment whose bytes aren't an image is a `bad_request`. Hermes gets each file in its media cache, as it would from any chat platform: images go to the model, and other files arrive as a note with their path.

A bot sends a file as its own message: the file is its one attachment, and `text` is its caption or empty. A file over 10 MiB isn't delivered, and Hermes says so in the conversation.

## Models

`model.get` returns `current: {model, provider}`, the model the conversation's next turn runs, and `providers: [{slug, name, models, totalModels, isCurrent}]`, Hermes's model picker for that conversation.

`model.set` sends Hermes `/model <model> --provider <provider> --session`, so the switch applies to that conversation alone and never to the bot's config. It returns at once. Hermes's reply (the switch, or why it was refused, for example mid-turn) arrives as a `system` message, then a `model` event carries the conversation's model to every device. `model` and `provider` are single words and can't start with `-`.

## Commands

`conversation.reset` and `conversation.compact` send Hermes `/new` and `/compress` in that conversation, as `model.set` sends `/model`. They return at once. Hermes's reply arrives as a `system` message, including its refusal mid-turn. A reset keeps the conversation and its history on the devices; only the bot's context starts over.

## Cards

**Approval** (Hermes exec approval). `id` is Hermes's `request_id`. `options` are Hermes's `(label, choice, style)` rows, in order. Every request starts as Deny-only, so a card may offer only `deny`. `approval.respond` with a choice not in `options` is a `bad_request`. `outcome` values:

- `once`, `session`, `always`, `deny`: the choice that settled the card
- `resolved`: settled some other way (a typed `/approve`) with the choice unknown
- `expired`: `approvals.timeout`, 300 s by default
- `cancelled`: the turn was interrupted or the session closed. Hermes treats both as deny

**Question** (Hermes `clarify`). `id` is Hermes's `clarify_id`. Hermes allows at most 4 `choices` and marks the first with `(Recommended)`. An empty `choices` means an open-ended question. The answer is one of:

- `{kind: "choices", indices}`: exactly one index unless `multiSelect`
- `{kind: "text", text}`: free text ("Other", or the answer to an open-ended question)
- `{kind: "skip"}`

Hermes asks a batch one question at a time. `clarify.timeout` defaults to 90 s.

`applied: false` means the card had already settled. `outcome` then says how. Any device may answer, and every device sees the `*.resolved` event.

## Notifications

The gateway stores one ordered list of rules for every device. Each rule is `{bot?, kind?, job?, sound, desktop, badge}`:

- `bot`: a bot id. Omitted matches any bot.
- `kind`: `cron`, `proactive` or `chat`, matched against the message's `source`. Omitted matches any of them.
- `job`: a scheduled job's name or id. Only with `kind: "cron"`.
- `sound`: a sound name the device resolves to audio, or null.
- `desktop`: show an OS notification. `badge`: count toward the app badge.

The gateway evaluates the rules once per bot message, when it first arrives whole: the `message` event that ends its draft, or its first one if it never streamed. A chat turn's reply is evaluated when the turn ends, in a `message` event that repeats it (or ends its draft, if it is still streaming then). A turn's work never notifies. The first matching rule's `{sound, desktop, badge}` is that event's `notify`. No match means silent: `notify: null`. Every other `message` event, user messages and `system` notices carry null too. Approvals and questions never notify. A device stays quiet when it is showing that conversation in a focused window.

## Presence and push

The rules decide whether a message notifies. Presence decides where.

- **At the desk** (the workstation's last report is under 20 s old, unlocked, and idle less than the gateway's `idleSeconds`, 120 by default): the desktop notifies from the `message` event's `notify`, and the phone gets no push.
- **Away** (anything else, including no report at all): the gateway holds a push for the grace window (`graceSeconds`, 5 by default). It sends it only if the message is still unread and the workstation is still away, to every device that registered a Web Push subscription.

`presence.report` comes from the workstation's presence service, every few seconds and at once when the screen locks or unlocks: `idleMs` is GNOME's system-wide idle time, `locked` the screen lock. Overall activity, not window focus, so switching apps is never away. A report ends when its connection closes.

Push is Web Push (RFC 8030, 8291, 8292). `push.key` returns the gateway's VAPID public key (base64url), the `applicationServerKey` to subscribe with. `push.register` stores the device's subscription, `PushSubscription.toJSON()`: an https `endpoint` and its `p256dh` and `auth` keys. A device has one subscription; registering again replaces it. One the push service calls gone (404, 410) is dropped.

A push's payload (`PushPayload`), encrypted to the subscription, is `{title, body, sound, badge, botId, conversationId, messageId}`: the bot's name, the message text, whether the rule asked for a sound, every bot's unread count when the rule counts toward the badge (else null), and the conversation a tap opens. A rule without `desktop` never pushes: a web push must show a notification. Approvals and questions never push.

`welcome.features` lists `presence` and `alerts`, and `push` unless the gateway has no VAPID key.

## Alerts

System alerts (#124 in the homelab repo) come from paddock, not from a bot: unit failures, silent hosts, paddock's active checks, garage itself unreachable, and deploys. paddock opens and resolves problems and posts them to the gateway; the gateway keeps them, applies the alert rules, and tells every device. An alert is not a bot: it has no conversation and no composer, and it never counts as unread.

An `Alert` is `{id, host, subject, type, status, flaps, title, detail, openedAt, resolvedAt, updatedAt, rang}`:

- `type`: `unit-failed` (`subject` is the unit, without `.service`), `host-silent`, `check-down`, `check-slow` (`subject` is the check, e.g. `hindsight-health`), `garage-unreachable`, `deploy-failed` and `deploy-ok` (`host` is `fleet`, `subject` the short revision).
- `status`: `open` or `resolved`. One alert is one card, updated in place. A deploy is open while its hosts deploy, and a failed one until those hosts deploy cleanly.
- `flaps`: how often it reopened within 30 min of resolving. A flap is the same alert, and never rings.
- `title`: one line. `detail`: plain text, such as the unit's last 20 journal lines or the check's output. Clients show it collapsed.
- `rang`: whether it rang when it opened.

`alerts.list` returns every open alert, then the most recently updated resolved ones, up to `limit` in all (50 by default, at most 200), and `paddock`: `{lastSeenAt, staleAfterS, inventory: {hosts, subjects}}`. paddock reports in about every 60 s; the dot is grey once `lastSeenAt` is older than `staleAfterS`, or null. `inventory` fills the rule editor's pickers.

**Alert rules** are a separate ordered list from the bot rules. Each is `{host?, subject?, type?, sound, desktop, badge}`. `host`, `subject` and `type` are globs: `*` matches any run of characters and `?` one; omitted matches anything. The first matching rule decides. A match rings when its `sound`, `desktop` or `badge` is on; a match with all three off stays silent ("Stop ringing for this"), and so does no match: the alert is in the feed with no notification and no badge.

An alert may ring only when it opens: a new problem, not a flap, and not a resolve. The `alert` event that delivers it then carries the matching rule's `notify`; every other `alert` event carries null. Presence routes it as it routes a message: the desktop at the desk, else a push to every subscription, with no grace window since an alert is never read. A push's payload is `{title: "Paddock", body, sound, badge, alertId}`, where `body` is the alert's `title`, never its detail; tapping it opens the feed. `badge` counts open alerts whose rule counts toward the badge, plus every bot's unread messages.

When the gateway is unreachable, paddock pushes straight to the phones with the gateway's VAPID key and a copy of the alert rules and push subscriptions. Those alerts arrive later with `rang: true` and don't ring again.

`paddock.lastSeenAt`, `alerts.list` and the `alert` events are all clients need for the Paddock dot: grey when stale, red when an open alert rings under the current rules (`paddockLight` in `src/alerts.ts`), else green.

## Unread

`unreadCount` counts the bot's replies after `lastReadMessageId`: `assistant` messages that aren't a turn's work (`Message.work`). While a chat turn runs, every message it sends (tool progress, interim text, the reply as it streams) is work. When the turn ends, its reply (the last message it streamed, else its last message) counts and arrives again in a `message` event with `work: false`; the rest stay work. Hermes may post tool progress after the reply starts, so a client folds a turn by `work`, not by order. A file the bot sends is never work. `system` notices never count: they answer something the owner just did. `cron` and `proactive` messages count when they arrive. A conversation's `lastMessage` skips work too.

A bot's `unreadCount` is the sum over its conversations. `read.mark` marks everything up to and including `messageId` as read and pushes `unread` to every device. A reply that counts pushes `unread` too.

## Versioning and extension

- `protocols` and `protocol` are major versions. A breaking change bumps the major.
- Additive changes need no bump: new optional fields, ops, events, and `features` (`push`, `presence`, `alerts`).
- Receivers ignore unknown fields and unknown events. A server answers an unknown op with `unknown_op`. The client maps an unknown error code to `internal`. Senders send only what this document defines.
- New values of an existing enum (`source`, `role`, an outcome) and events a client must act on are gated: the server sends them only to clients that listed the matching feature in `hello.features`.
