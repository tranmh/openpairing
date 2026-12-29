/**
 * Venue relay for DGT LiveChess 2 broadcast (Part B2).
 *
 * Run this on a machine on the venue LAN (e.g. the arbiter laptop) when
 * OpenPairing2 is cloud-hosted and cannot reach the LiveChess server directly.
 * It connects to LiveChess locally, normalizes each board feed to PGN, and
 * POSTs it to the tournament's broadcast ingest endpoint, authenticated by the
 * source's ingest token. The cloud endpoint feeds the same ingest pipeline as
 * the PGN poller.
 *
 * Usage:
 *   npx tsx scripts/broadcast-relay.ts \
 *     --livechess 192.168.1.50:1982 \
 *     --ingest https://your-openpairing2/api/tournaments/<id>/broadcast/ingest \
 *     --token <ingest-token-shown-when-the-LIVECHESS-source-was-created>
 *
 * Env equivalents: RELAY_LIVECHESS, RELAY_INGEST_URL, RELAY_INGEST_TOKEN.
 *
 * The relay reuses the in-app protocol normalizer + WS supervisor, so its
 * parsing/reconnect behaviour matches the direct-WS path exactly.
 */
import {
  LiveChessConnection,
  normalizeLiveChessUrl,
  type SocketLike,
} from "../src/lib/broadcast/livechess/client.js";
import { liveChessFeedToPgn } from "../src/lib/broadcast/livechess/protocol.js";

interface RelayConfig {
  livechess: string;
  ingestUrl: string;
  token: string;
}

function parseConfig(argv: string[]): RelayConfig {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) args[a.slice(2)] = argv[++i] ?? "";
  }
  const livechess = args.livechess ?? process.env.RELAY_LIVECHESS ?? "";
  const ingestUrl = args.ingest ?? process.env.RELAY_INGEST_URL ?? "";
  const token = args.token ?? process.env.RELAY_INGEST_TOKEN ?? "";
  if (!livechess || !ingestUrl || !token) {
    console.error(
      "Missing config. Provide --livechess, --ingest and --token " +
        "(or RELAY_LIVECHESS / RELAY_INGEST_URL / RELAY_INGEST_TOKEN).",
    );
    process.exit(1);
  }
  return { livechess, ingestUrl, token };
}

/** Node 22 global WebSocket → the injectable SocketLike. */
function globalSocketFactory(url: string): SocketLike {
  const ws = new WebSocket(url);
  const sock: SocketLike = {
    send: (d) => ws.send(d),
    close: () => ws.close(),
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
  };
  ws.onopen = () => sock.onopen?.();
  ws.onmessage = (ev: MessageEvent) => sock.onmessage?.({ data: ev.data });
  ws.onerror = (ev: Event) => sock.onerror?.(ev);
  ws.onclose = (ev: CloseEvent) => sock.onclose?.({ code: ev.code, reason: ev.reason });
  return sock;
}

async function postPgn(config: RelayConfig, pgn: string): Promise<void> {
  try {
    const res = await fetch(config.ingestUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.token}`,
      },
      body: JSON.stringify({ pgn }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error(`[relay] ingest POST failed: HTTP ${res.status} ${body.slice(0, 200)}`);
      return;
    }
    const summary = await res.json().catch(() => null);
    console.log(`[relay] ingested:`, summary ?? "(ok)");
  } catch (err) {
    console.error("[relay] ingest POST error:", err instanceof Error ? err.message : err);
  }
}

function main(): void {
  const config = parseConfig(process.argv.slice(2));
  const url = normalizeLiveChessUrl(config.livechess);
  console.log(`[relay] connecting to LiveChess at ${url}`);
  console.log(`[relay] forwarding to ${config.ingestUrl}`);

  const connection = new LiveChessConnection({
    url,
    socketFactory: globalSocketFactory,
    onFeed: (param) => postPgn(config, liveChessFeedToPgn(param)),
    onStatus: (status, error) =>
      console.log(`[relay] ${status}${error ? `: ${error}` : ""}`),
  });
  connection.start();

  const shutdown = () => {
    console.log("[relay] shutting down");
    connection.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main();
