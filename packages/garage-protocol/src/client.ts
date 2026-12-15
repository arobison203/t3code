// A small client for the garage protocol. Works with the browser WebSocket
// and React Native's; no other dependencies.
import { parseServerFrame } from "./codec.ts";
import {
  CloseCode,
  ERROR_CODES,
  EVENT_NAMES,
  PROTOCOL_VERSION,
  type ByeFrame,
  type ErrorCode,
  type EventData,
  type EventFrame,
  type EventName,
  type HelloFrame,
  type Op,
  type Params,
  type RequestFrame,
  type Result,
  type ResumePoint,
  type ServerFrame,
  type WelcomeFrame,
} from "./messages.ts";

/** The subset of the WebSocket API the client uses. */
export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: never) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number; reason: string }) => void) | null;
  onerror: ((ev: never) => void) | null;
}

export type WebSocketConstructor = new (url: string) => WebSocketLike;

export interface ClientOptions {
  url: string;
  token: string;
  client: { name: string; version: string };
  /** Optional capabilities this client understands, sent in `hello`. */
  features?: string[];
  /** Defaults to `globalThis.WebSocket`. */
  WebSocket?: WebSocketConstructor;
  /** Where a previous run left off (persist `client.resumePoint` to get one). */
  resume?: ResumePoint;
  /** Default timeout for a request, including time spent waiting for a connection. */
  requestTimeoutMs?: number;
  /** Time allowed from socket open to `welcome`. */
  handshakeTimeoutMs?: number;
  /** How often to ping while open. No frame at all between two pings drops the connection. */
  pingIntervalMs?: number;
  backoff?: { initialMs?: number; maxMs?: number; jitter?: number };
  /** For tests. Defaults to Math.random. */
  random?: () => number;
}

/**
 * - idle: not started
 * - connecting: socket opening or handshake in progress (first attempt)
 * - open: handshake done; requests flow
 * - reconnecting: lost the connection, waiting to retry or retrying
 * - closed: `close()` was called or the server refused us for good (see `closeReason`)
 */
export type ClientState = "idle" | "connecting" | "open" | "reconnecting" | "closed";

/** Server error codes (unknown ones arrive as "internal") plus the client's own. */
export type RequestErrorCode = ErrorCode | "timeout" | "connection_lost" | "closed";

export class RequestError extends Error {
  readonly code: RequestErrorCode;
  constructor(code: RequestErrorCode, message: string) {
    super(message);
    this.name = "RequestError";
    this.code = code;
  }
}

export interface ClientListeners {
  /** Every successful handshake. When `welcome.resumed` is false, refetch state. */
  ready: (welcome: WelcomeFrame) => void;
  /** Every event this version knows, in seq order, without duplicates. */
  event: (frame: EventFrame) => void;
  state: (state: ClientState) => void;
}

export interface GarageClient {
  readonly state: ClientState;
  /** Set when the server refused the connection for good (state "closed"). */
  readonly closeReason: ByeFrame | null;
  /** Last processed event; persist it to resume after an app restart. */
  readonly resumePoint: ResumePoint | null;
  readonly welcome: WelcomeFrame | null;
  connect(): void;
  close(): void;
  request<O extends Op>(op: O, params: Params<O>, opts?: { timeoutMs?: number }): Promise<Result<O>>;
  on<K extends keyof ClientListeners>(type: K, fn: ClientListeners[K]): () => void;
  /** Subscribe to one event kind. */
  onEvent<E extends EventName>(
    event: E,
    fn: (data: EventData<E>, frame: Extract<EventFrame, { event: E }>) => void,
  ): () => void;
}

interface Pending {
  frame: RequestFrame;
  resolve: (value: unknown) => void;
  reject: (err: RequestError) => void;
  timer: ReturnType<typeof setTimeout>;
  sent: boolean;
}

/** Close codes after which reconnecting with the same token and protocols fails again. */
const FATAL_CLOSE_CODES: ReadonlySet<number> = new Set([
  CloseCode.unauthorized,
  CloseCode.unsupportedProtocol,
  CloseCode.badHello,
]);
const KNOWN_EVENTS: ReadonlySet<string> = new Set(EVENT_NAMES);
const KNOWN_ERRORS: ReadonlySet<string> = new Set(ERROR_CODES);
/** Our own close code when we give up on a socket (timeouts, gaps). */
const ABANDONED = 4000;

/** Run a listener. A throw must not break the client, so report it and carry on. */
function safely(fn: () => void): void {
  try {
    fn();
  } catch (err) {
    const report = (globalThis as { reportError?: (e: unknown) => void }).reportError;
    if (report) report(err);
    else console.error(err);
  }
}

export function createClient(options: ClientOptions): GarageClient {
  const found = options.WebSocket ?? (globalThis as { WebSocket?: WebSocketConstructor }).WebSocket;
  if (!found) throw new Error("No WebSocket implementation: pass options.WebSocket");
  const Ctor: WebSocketConstructor = found;
  const requestTimeoutMs = options.requestTimeoutMs ?? 15_000;
  const handshakeTimeoutMs = options.handshakeTimeoutMs ?? 10_000;
  const pingIntervalMs = options.pingIntervalMs ?? 20_000;
  const backoffInitial = options.backoff?.initialMs ?? 500;
  const backoffMax = options.backoff?.maxMs ?? 30_000;
  const jitter = options.backoff?.jitter ?? 0.5;
  const random = options.random ?? Math.random;

  let state: ClientState = "idle";
  let socket: WebSocketLike | null = null;
  let welcome: WelcomeFrame | null = null;
  let closeReason: ByeFrame | null = null;
  let resume: ResumePoint | null = options.resume ?? null;
  let attempt = 0;
  let nextId = 1;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let handshakeTimer: ReturnType<typeof setTimeout> | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let silentSincePing = false;
  const pending = new Map<string, Pending>();
  const listeners: { [K in keyof ClientListeners]: Set<ClientListeners[K]> } = {
    ready: new Set(),
    event: new Set(),
    state: new Set(),
  };

  function setState(next: ClientState): void {
    if (state === next) return;
    state = next;
    for (const fn of listeners.state) safely(() => fn(next));
  }

  function send(frame: HelloFrame | RequestFrame): void {
    socket?.send(JSON.stringify(frame));
  }

  function open(): void {
    let ws: WebSocketLike;
    try {
      ws = new Ctor(options.url);
    } catch {
      scheduleRetry();
      return;
    }
    socket = ws;
    ws.onopen = () => {
      const hello: HelloFrame = {
        type: "hello",
        protocols: [PROTOCOL_VERSION],
        token: options.token,
        client: options.client,
      };
      if (options.features) hello.features = options.features;
      if (resume) hello.resume = resume;
      send(hello);
      handshakeTimer = setTimeout(() => abandon(ws), handshakeTimeoutMs);
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data !== "string") return;
      const frame = parseServerFrame(ev.data);
      if (!frame) return;
      silentSincePing = false;
      onFrame(ws, frame);
    };
    ws.onclose = (ev) => onSocketClosed(ev.code);
    ws.onerror = () => {
      // onclose follows.
    };
  }

  /** Stop listening to `ws` and close it. Don't wait for its close event: on a dead link that can take minutes. */
  function abandon(ws: WebSocketLike): void {
    if (socket !== ws) return;
    detach(ws);
    try {
      ws.close(ABANDONED);
    } catch {
      // Already closed.
    }
    onSocketClosed(ABANDONED);
  }

  function detach(ws: WebSocketLike): void {
    ws.onopen = null;
    ws.onmessage = null;
    ws.onclose = null;
    ws.onerror = null;
  }

  function onFrame(ws: WebSocketLike, frame: ServerFrame): void {
    switch (frame.type) {
      case "welcome":
        onWelcome(frame);
        return;
      case "bye":
        if (!frame.retry) closeReason = frame;
        return;
      case "response": {
        const p = pending.get(frame.id);
        if (!p) return;
        settle(frame.id);
        if (frame.ok) p.resolve(frame.result);
        else {
          const code = KNOWN_ERRORS.has(frame.error.code) ? frame.error.code : "internal";
          p.reject(new RequestError(code, frame.error.message));
        }
        return;
      }
      case "event":
        onEvent(ws, frame);
        return;
    }
  }

  function onWelcome(frame: WelcomeFrame): void {
    clearTimer("handshake");
    welcome = frame;
    attempt = 0;
    if (!frame.resumed || !resume || resume.stream !== frame.stream) {
      resume = { stream: frame.stream, seq: frame.seq };
    }
    for (const p of pending.values()) {
      if (!p.sent) {
        p.sent = true;
        send(p.frame);
      }
    }
    startPing();
    setState("open");
    for (const fn of listeners.ready) safely(() => fn(frame));
  }

  function onEvent(ws: WebSocketLike, frame: EventFrame): void {
    if (!welcome || !resume) return;
    if (frame.seq <= resume.seq) return; // duplicate (replay overlap)
    if (frame.seq !== resume.seq + 1) {
      abandon(ws); // gap: reconnect and resume from the last event we have
      return;
    }
    resume = { stream: resume.stream, seq: frame.seq };
    // Unknown events still use up a seq; they just have no listeners here.
    if (!KNOWN_EVENTS.has(frame.event)) return;
    for (const fn of listeners.event) safely(() => fn(frame));
  }

  function onSocketClosed(code: number): void {
    if (socket) detach(socket);
    socket = null;
    welcome = null;
    clearTimer("handshake");
    stopPing();
    for (const [id, p] of pending) {
      if (p.sent) {
        settle(id);
        p.reject(new RequestError("connection_lost", "Connection lost before a response"));
      }
    }
    if (state === "closed") return;
    if (closeReason || FATAL_CLOSE_CODES.has(code)) {
      shutdown();
      return;
    }
    scheduleRetry();
  }

  function scheduleRetry(): void {
    const base = Math.min(backoffMax, backoffInitial * 2 ** attempt);
    const delay = Math.round(base * (1 - jitter * random()));
    attempt++;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      open();
    }, delay);
    setState("reconnecting");
  }

  function startPing(): void {
    stopPing();
    pingTimer = setInterval(() => {
      // Any frame since the last ping proves the connection is alive.
      if (silentSincePing) {
        if (socket) abandon(socket);
        return;
      }
      silentSincePing = true;
      request("ping", {}, { timeoutMs: pingIntervalMs * 2 }).catch(() => {});
    }, pingIntervalMs);
  }

  function stopPing(): void {
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = null;
    silentSincePing = false;
  }

  function clearTimer(which: "handshake" | "retry"): void {
    if (which === "handshake" && handshakeTimer) {
      clearTimeout(handshakeTimer);
      handshakeTimer = null;
    }
    if (which === "retry" && retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function settle(id: string): void {
    const p = pending.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    pending.delete(id);
  }

  function shutdown(): void {
    clearTimer("retry");
    clearTimer("handshake");
    stopPing();
    const ws = socket;
    socket = null;
    welcome = null;
    if (ws) {
      detach(ws);
      ws.close(CloseCode.normal, "client closed");
    }
    for (const [id, p] of pending) {
      settle(id);
      p.reject(new RequestError("closed", "Client closed"));
    }
    setState("closed");
  }

  function request<O extends Op>(op: O, params: Params<O>, opts?: { timeoutMs?: number }): Promise<Result<O>> {
    if (state === "closed") return Promise.reject(new RequestError("closed", "Client closed"));
    const id = `r${nextId++}`;
    const frame = { type: "request", id, op, params } as RequestFrame;
    return new Promise<Result<O>>((resolve, reject) => {
      const timer = setTimeout(() => {
        settle(id);
        reject(new RequestError("timeout", `${op} timed out`));
      }, opts?.timeoutMs ?? requestTimeoutMs);
      const p: Pending = { frame, resolve: resolve as (v: unknown) => void, reject, timer, sent: false };
      pending.set(id, p);
      if (state === "open") {
        p.sent = true;
        send(frame);
      }
    });
  }

  function on<K extends keyof ClientListeners>(type: K, fn: ClientListeners[K]): () => void {
    const set = listeners[type] as Set<ClientListeners[K]>;
    set.add(fn);
    return () => {
      set.delete(fn);
    };
  }

  return {
    get state() {
      return state;
    },
    get closeReason() {
      return closeReason;
    },
    get resumePoint() {
      return resume;
    },
    get welcome() {
      return welcome;
    },
    connect() {
      if (state !== "idle") return;
      setState("connecting");
      open();
    },
    close: shutdown,
    request,
    on,
    onEvent(event, fn) {
      return on("event", (frame) => {
        if (frame.event === event) fn(frame.data as never, frame as never);
      });
    },
  };
}
