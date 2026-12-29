// Reconciles ACTIVE LIVECHESS broadcast sources with live WebSocket
// connections. Driven by the same poller tick that scans PGN_URL sources, so
// LiveChess feeds get the same single-replica supervision (status, lastError,
// auto-reconnect). Each board `feed` message is rendered to a single-game PGN
// and pushed through the shared ingest path.

import { db } from "@/lib/db";
import { ingestPgnText } from "../ingest";
import {
  LiveChessConnection,
  normalizeLiveChessUrl,
  type LiveChessStatus,
  type SocketFactory,
} from "./client";
import { liveChessFeedToPgn, type LiveChessFeedParam } from "./protocol";

interface Supervised {
  connection: LiveChessConnection;
  url: string;
}

const connections = new Map<string, Supervised>();

/** Adapter from the Node 22 global WebSocket to the injectable SocketLike. */
const globalSocketFactory: SocketFactory = (url) => {
  const ws = new WebSocket(url);
  const sock = {
    send: (d: string) => ws.send(d),
    close: () => ws.close(),
    onopen: null as (() => void) | null,
    onmessage: null as ((ev: { data: unknown }) => void) | null,
    onerror: null as ((err: unknown) => void) | null,
    onclose: null as ((ev: { code?: number; reason?: string }) => void) | null,
  };
  ws.onopen = () => sock.onopen?.();
  ws.onmessage = (ev: MessageEvent) => sock.onmessage?.({ data: ev.data });
  ws.onerror = (ev: Event) => sock.onerror?.(ev);
  ws.onclose = (ev: CloseEvent) => sock.onclose?.({ code: ev.code, reason: ev.reason });
  return sock;
};

/**
 * Start/stop connections so the live set matches the ACTIVE LIVECHESS sources.
 * Called every poller tick. `socketFactory` is injectable for tests.
 */
export async function reconcileLiveChessConnections(
  socketFactory: SocketFactory = globalSocketFactory,
): Promise<void> {
  const sources = await db.broadcastSource.findMany({
    where: { status: "ACTIVE", kind: "LIVECHESS" },
    select: { id: true, url: true },
  });
  const active = new Map(sources.map((s) => [s.id, s.url]));

  // Tear down connections whose source vanished, paused, or changed URL.
  for (const [sourceId, sup] of connections) {
    const wantUrl = active.get(sourceId);
    if (wantUrl === undefined || normalizedOrNull(wantUrl) !== sup.url) {
      sup.connection.stop();
      connections.delete(sourceId);
    }
  }

  // Start connections for newly-active sources.
  for (const [sourceId, rawUrl] of active) {
    if (connections.has(sourceId)) continue;
    const url = normalizedOrNull(rawUrl);
    if (!url) {
      await setSourceError(sourceId, `invalid LiveChess address: ${rawUrl ?? "(none)"}`);
      continue;
    }
    startConnection(sourceId, url, socketFactory);
  }
}

/** Stop every connection (process shutdown / test cleanup). */
export function stopAllLiveChessConnections(): void {
  for (const sup of connections.values()) sup.connection.stop();
  connections.clear();
}

/** Test/inspection hook. */
export function liveChessConnectionCount(): number {
  return connections.size;
}

function normalizedOrNull(url: string | null): string | null {
  if (!url) return null;
  try {
    return normalizeLiveChessUrl(url);
  } catch {
    return null;
  }
}

function startConnection(sourceId: string, url: string, socketFactory: SocketFactory): void {
  const connection = new LiveChessConnection({
    url,
    socketFactory,
    onFeed: (param) => ingestFeed(sourceId, param),
    onStatus: (status, error) => {
      void persistStatus(sourceId, status, error);
    },
  });
  connections.set(sourceId, { connection, url });
  connection.start();
}

async function ingestFeed(sourceId: string, param: LiveChessFeedParam): Promise<void> {
  const pgn = liveChessFeedToPgn(param);
  // LIVECHESS sources allow a shorter movetext than stored (takebacks, B3) —
  // ingestPgnText reads the source kind and overwrites accordingly.
  await ingestPgnText(sourceId, pgn);
}

async function persistStatus(
  sourceId: string,
  status: LiveChessStatus,
  error: string | null,
): Promise<void> {
  // A transient reconnect keeps the source ACTIVE (venue Wi-Fi blips) and only
  // records lastError; OPEN clears it. We never flip LIVECHESS to ERROR from a
  // socket blip — the arbiter pauses to stop it.
  const data =
    status === "OPEN"
      ? { lastError: error, lastPolledAt: new Date() }
      : error
        ? { lastError: error }
        : {};
  if (Object.keys(data).length === 0) return;
  await db.broadcastSource.update({ where: { id: sourceId }, data }).catch(() => {
    // Source row removed mid-flight — the next reconcile tears the conn down.
  });
}

async function setSourceError(sourceId: string, error: string): Promise<void> {
  await db.broadcastSource
    .update({ where: { id: sourceId }, data: { status: "ERROR", lastError: error } })
    .catch(() => {});
}

/**
 * One-shot connection probe for the arbiter "test connection" button: opens a
 * socket, resolves ok on first open, fails on error/close/timeout. Does not
 * ingest anything.
 */
export async function testLiveChessConnection(
  rawUrl: string,
  options: { timeoutMs?: number; socketFactory?: SocketFactory } = {},
): Promise<{ ok: boolean; error?: string }> {
  const timeoutMs = options.timeoutMs ?? 5_000;
  const socketFactory = options.socketFactory ?? globalSocketFactory;
  let url: string;
  try {
    url = normalizeLiveChessUrl(rawUrl);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  return new Promise((resolve) => {
    let settled = false;
    let socket: ReturnType<SocketFactory> | null = null;
    const finish = (result: { ok: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket?.close();
      } catch {
        /* ignore */
      }
      resolve(result);
    };
    const timer = setTimeout(() => finish({ ok: false, error: "connection timed out" }), timeoutMs);
    try {
      socket = socketFactory(url);
    } catch (err) {
      finish({ ok: false, error: err instanceof Error ? err.message : String(err) });
      return;
    }
    socket.onopen = () => finish({ ok: true });
    socket.onerror = (err) =>
      finish({ ok: false, error: err instanceof Error ? err.message : "connection failed" });
    socket.onclose = (ev) =>
      finish({ ok: false, error: ev.reason || `closed (code ${ev.code ?? "?"})` });
  });
}
