# garage protocol, v1

Pre-release: v1 changes in place until a client ships.

The wire contract between the gateway (`gateway/`, a Hermes channel plugin) and its clients: the Bots section in the T3 fork now, the phone app later. The types are in [`src/messages.ts`](src/messages.ts) and the client is [`src/client.ts`](src/client.ts).

The package ships TypeScript source with no build step, like T3's own workspace packages. Depend on it as `"@garage/protocol": "github:arobison203/garage#<sha>&path:protocol"`. It needs a bundler that compiles TypeScript in dependencies (Vite, Metro) and `allowImportingTsExtensions` in the consumer's tsconfig. Plain Node can't import it from `node_modules`.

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

**Tokens**, as Maus does it: on the gateway's host, `sudo garage-gateway pair <name>` prints a token for that device. Paste it into the device's token box. The gateway keeps only its hash. `garage-gateway devices` lists devices and `garage-gateway revoke <name>` unpairs one.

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
| `bots.list` | `{}` | `{bots: Bot[]}`. A bot is `{id, name, unreadCount, avatar}`. `avatar` is the Hermes profile's avatar as a data URL, or null |
| `conversations.list` | `botId, cursor?, limit?` | `{conversations, nextCursor}`, most recently updated first |
| `conversations.create` | `botId, title?` | `{conversation}` |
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
| `presence.report` | `idleMs, locked` | `{}`. See [Presence and push](#presence-and-push) |
| `push.register` | `token, environment` | `{}`. See [Presence and push](#presence-and-push) |
| `bot.create` | `id, name, soul?, avatarDataUrl?, model?` | `{bot}`, a `BotDetail`. See [Bot settings](#bot-settings) |
| `bot.describe` | `botId` | `{bot}` |
| `bot.configure` | `botId, name?, description?, soul?, model?, skills?, toolsets?, memory?` | `{bot}`. Changes only what is given |
| `bot.avatar` | `botId, avatarDataUrl` | `{bot}`. Null removes the avatar |
| `bot.delete` | `botId` | `{}`. Moves the profile to Hermes's trash |

`limit` defaults to 50, with a maximum of 200. Cursors are opaque strings.

Message ids are the gateway's, and one id names one message everywhere: in live events, in `history.get`, and in `read.mark`. A refetch must not turn a message seen live into a duplicate.

`message.send` is idempotent on `clientMessageId` for at least 10 minutes. A retry returns the same `message` and does not start a second turn. Retry with the same id after `connection_lost`.

Error `code`s:

| Code | Meaning |
|---|---|
| `bad_request` | Params failed validation |
| `unknown_op` | The server doesn't know the op |
| `not_found` | Unknown bot, conversation, card or message |
| `forbidden` | This device may not do that, for example answer an approval when `approvals.approvers` is narrowed |
| `conflict` | A `clientMessageId` was reused for a different message, or `bot.create` named a bot that exists |
| `unavailable` | The bot's profile isn't running, or `bot.create` couldn't set it up |
| `internal` | |

The client adds its own codes: `timeout`, `connection_lost` and `closed`.

## Events

| `event` | `data` |
|---|---|
| `message` | `{message, notify}`. A message's complete current state: new, finished streaming, or edited later. Upsert by id. It replaces any draft with that id. `notify`: see [Notifications](#notifications) |
| `message.delta` | `{botId, conversationId, messageId, offset, append}`. Streaming progress, applied as `text = text.slice(0, offset) + append` (`applyDelta`). An unknown `messageId` starts a draft |
| `message.deleted` | `{botId, conversationId, messageId}` |
| `conversation` | `{conversation}`. Created or changed. Upsert by id |
| `activity` | `{botId, conversationId, state: "idle"\|"working", status}`. The latest one wins |
| `approval.requested` / `approval.resolved` | `{approval}` / `{…, approvalId, outcome}` |
| `question.requested` / `question.resolved` | `{question}` / `{…, questionId, outcome}` |
| `unread` | `{botId, conversationId, unreadCount, botUnreadCount, lastReadMessageId}` |
| `notify.rules` | `{rules}`. The rules a device just set |
| `model` | `{botId, conversationId, current}`. A conversation's model after a `model.set` settled, whether or not it changed |
| `bot` | `{bot}`. A bot was created, or its name or avatar changed. Upsert into the `bots.list` result by id |
| `bot.deleted` | `{botId}`. Drop the bot and its conversations |

A user message is echoed as a `message` event to every device, including the sender. The sender matches it to its own message by `clientMessageId`.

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

## Bot settings

A `BotDetail` is `{id, name, description, soul, avatar, model, skills, toolsets, memory}`:

- `soul`: the profile's SOUL.md.
- `avatar`: as in `bots.list`.
- `model`: `{provider, model}`, the bot's default, or null when its config names none. A conversation can still switch with `model.set`.
- `skills`, `toolsets`: `[{name, enabled}]`. `bot.configure` takes `{[name]: boolean}` for the ones to switch.
- `memory`: `{enabled, bank}`, Hindsight on or off and its bank. `bank` null means the bank named after the bot.

`bot.create` takes an `id` matching `^[a-z][a-z0-9-]{0,31}$` (`BOT_ID_PATTERN`), which becomes the profile name, and a display `name`. Omitted `soul` and `model` come from the gateway's defaults for new bots. An id that exists is a `conflict`. `bot.delete` on the default profile, or on a profile garage didn't create, is `forbidden`.

Every change reaches every device as a `bot` or `bot.deleted` event.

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

The gateway evaluates the rules once per bot message, when it first arrives whole: the `message` event that ends its draft, or its first one if it never streamed. The first matching rule's `{sound, desktop, badge}` is that event's `notify`. No match means silent: `notify: null`. Every other `message` event, user messages and `system` notices carry null too. Approvals and questions never notify. A device stays quiet when it is showing that conversation in a focused window.

## Presence and push

The rules decide whether a message notifies. Presence decides where.

- **At the desk** (the workstation's last report is under 20 s old, unlocked, and idle less than the gateway's `idleSeconds`, 120 by default): the desktop notifies from the `message` event's `notify`, and the phone gets no push.
- **Away** (anything else, including no report at all): the gateway holds a push for the grace window (`graceSeconds`, 5 by default). It sends it only if the message is still unread and the workstation is still away, to every device that registered a Web Push subscription.

`presence.report` comes from the workstation's presence service, every few seconds and at once when the screen locks or unlocks: `idleMs` is GNOME's system-wide idle time, `locked` the screen lock. Overall activity, not window focus, so switching apps is never away. A report ends when its connection closes.

Push is Web Push (RFC 8030, 8291, 8292). `push.key` returns the gateway's VAPID public key (base64url), the `applicationServerKey` to subscribe with. `push.register` stores the device's subscription, `PushSubscription.toJSON()`: an https `endpoint` and its `p256dh` and `auth` keys. A device has one subscription; registering again replaces it. One the push service calls gone (404, 410) is dropped.

A push's payload (`PushPayload`), encrypted to the subscription, is `{title, body, sound, badge, botId, conversationId, messageId}`: the bot's name, the message text, whether the rule asked for a sound, every bot's unread count when the rule counts toward the badge (else null), and the conversation a tap opens. A rule without `desktop` never pushes: a web push must show a notification. Approvals and questions never push.

`welcome.features` lists `presence`, and `push` unless the gateway has no VAPID key.

## Unread

`unreadCount` counts messages with role `assistant` or `system` after `lastReadMessageId`. A bot's `unreadCount` is the sum over its conversations. `read.mark` marks everything up to and including `messageId` as read and pushes `unread` to every device. A new bot message pushes `unread` too.

## Versioning and extension

- `protocols` and `protocol` are major versions. A breaking change bumps the major.
- Additive changes need no bump: new optional fields, ops, events, and `features` (`push`, `presence`).
- Receivers ignore unknown fields and unknown events. A server answers an unknown op with `unknown_op`. The client maps an unknown error code to `internal`. Senders send only what this document defines.
- New values of an existing enum (`source`, `role`, an outcome) and events a client must act on are gated: the server sends them only to clients that listed the matching feature in `hello.features`.
