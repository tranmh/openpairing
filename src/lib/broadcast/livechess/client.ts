// Supervised DGT LiveChess 2 WebSocket connection (direct topology: the
// server is on the venue LAN). One LiveChessConnection drives one ACTIVE
// LIVECHESS source: connect → handshake → route `feed` messages to a
// callback → reconnect with capped exponential backoff. The socket is
// injected so the supervisor/state machine is unit-testable without a real
// LiveChess box.
//
// Node 22 ships a stable global WHATWG `WebSocket` client, so no `ws`
// dependency is needed for the outbound connection.
//
// The LiveChess WS API is community-documented and UNVERSIONED. The handshake
// below is best-effort (subscribe to the board feeds); the message-routing and
// supervision are the correct, tested parts. Tune the handshake against a real
// LiveChess build when a recorded session exists (see the fixtures README).

import { isFeedMessage, parseLiveChessMessage, type LiveChessFeedParam } from "./protocol";

export interface SocketLike {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((err: unknown) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
}

export type SocketFactory = (url: string) => SocketLike;

export type LiveChessStatus = "CONNECTING" | "OPEN" | "RECONNECTING" | "CLOSED";

export interface LiveChessConnectionOptions {
  url: string;
  onFeed: (param: LiveChessFeedParam) => void | Promise<void>;
  onStatus?: (status: LiveChessStatus, error: string | null) => void;
  socketFactory: SocketFactory;
  /** Schedule a delayed callback (injectable for tests). Defaults to setTimeout. */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
}

/** Default LiveChess WS endpoint path. */
export const LIVECHESS_WS_PATH = "/api/v1.0";

/**
 * Normalize an arbiter-entered LiveChess address to a ws(s) URL ending in the
 * LiveChess API path. Accepts `host`, `host:port`, `ws://host:port`, or a full
 * `ws(s)://host:port/api/v1.0`. Throws on anything that can't be a ws URL.
 */
export function normalizeLiveChessUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) throw new Error("empty LiveChess address");
  let withScheme = trimmed;
  if (!/^wss?:\/\//i.test(withScheme)) {
    if (/^https?:\/\//i.test(withScheme)) {
      withScheme = withScheme.replace(/^http/i, "ws");
    } else {
      withScheme = `ws://${withScheme}`;
    }
  }
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error(`invalid LiveChess address: ${input}`);
  }
  if (url.protocol !== "ws:" && url.protocol !== "wss:") {
    throw new Error(`LiveChess address must be ws:// or wss://`);
  }
  if (!url.port && url.protocol === "ws:") url.port = "1982"; // LiveChess default
  if (url.pathname === "/" || url.pathname === "") url.pathname = LIVECHESS_WS_PATH;
  return url.toString();
}

export class LiveChessConnection {
  private socket: SocketLike | null = null;
  private stopped = false;
  private attempt = 0;
  private timer: unknown = null;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;

  constructor(private readonly opts: LiveChessConnectionOptions) {
    this.setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    this.baseBackoffMs = opts.baseBackoffMs ?? 2_000;
    this.maxBackoffMs = opts.maxBackoffMs ?? 60_000;
  }

  start(): void {
    this.stopped = false;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== null) {
      this.clearTimer(this.timer);
      this.timer = null;
    }
    if (this.socket) {
      try {
        this.socket.close();
      } catch {
        // ignore close errors during teardown
      }
      this.socket = null;
    }
    this.emit("CLOSED", null);
  }

  private open(): void {
    this.emit(this.attempt === 0 ? "CONNECTING" : "RECONNECTING", null);
    let socket: SocketLike;
    try {
      socket = this.opts.socketFactory(this.opts.url);
    } catch (err) {
      this.scheduleReconnect(message(err));
      return;
    }
    this.socket = socket;

    socket.onopen = () => {
      this.attempt = 0;
      this.emit("OPEN", null);
      this.handshake(socket);
    };
    socket.onmessage = (ev) => {
      void this.handleMessage(ev.data);
    };
    socket.onerror = (err) => {
      this.emit("RECONNECTING", message(err));
    };
    socket.onclose = (ev) => {
      if (this.stopped) return;
      this.scheduleReconnect(ev.reason ? `closed: ${ev.reason}` : `closed (code ${ev.code ?? "?"})`);
    };
  }

  /**
   * Best-effort subscribe. LiveChess streams board feeds after a `subscribe`
   * call; the exact param is venue/version-specific, so we request the board
   * list and subscribe to the room. Unknown calls are ignored by the server.
   */
  private handshake(socket: SocketLike): void {
    try {
      socket.send(JSON.stringify({ id: 1, call: "eboards" }));
      socket.send(JSON.stringify({ id: 2, call: "subscribe", param: { feed: "*" } }));
    } catch (err) {
      this.emit("RECONNECTING", message(err));
    }
  }

  private async handleMessage(data: unknown): Promise<void> {
    const raw = typeof data === "string" ? data : safeText(data);
    if (raw === null) return;
    const msg = parseLiveChessMessage(raw);
    if (!isFeedMessage(msg)) return;
    try {
      await this.opts.onFeed(msg.param);
    } catch (err) {
      // Ingestion errors are surfaced via the source's lastError elsewhere;
      // keep the connection alive.
      this.emit("OPEN", message(err));
    }
  }

  private scheduleReconnect(error: string | null): void {
    if (this.stopped) return;
    this.socket = null;
    const delay = Math.min(this.baseBackoffMs * 2 ** this.attempt, this.maxBackoffMs);
    this.attempt += 1;
    this.emit("RECONNECTING", error);
    this.timer = this.setTimer(() => {
      this.timer = null;
      if (!this.stopped) this.open();
    }, delay);
  }

  private emit(status: LiveChessStatus, error: string | null): void {
    this.opts.onStatus?.(status, error);
  }
}

function message(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object" && "message" in err) return String((err as { message: unknown }).message);
  return String(err);
}

function safeText(data: unknown): string | null {
  try {
    if (data instanceof ArrayBuffer) return new TextDecoder().decode(data);
    if (ArrayBuffer.isView(data)) return new TextDecoder().decode(data as Uint8Array);
    return data == null ? null : String(data);
  } catch {
    return null;
  }
}
