import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { consumeRateLimit } from "@/lib/rate-limit";
import { hashIngestToken } from "@/lib/broadcast/ingest-token";
import { ingestPgnText } from "@/lib/broadcast/ingest";
import { broadcastRelayIngestSchema } from "@/lib/validations/broadcast";
import { parseBody, route } from "@/lib/api/route";

const INGEST_RATE_LIMIT_MAX = 120; // ~2/s per source — covers a busy round
const INGEST_RATE_LIMIT_WINDOW_MS = 60_000;

/**
 * Venue-relay ingest (Part B2). A relay running on the venue LAN connects to
 * DGT LiveChess locally, normalizes board updates to PGN, and POSTs them here
 * authenticated by the source's ingest token (hashed at rest). No session —
 * this is a server-to-server endpoint; the token is the only credential.
 *
 *   Authorization: Bearer <token>   (or X-Ingest-Token: <token>)
 *   { "pgn": "<single- or multi-game PGN>" }
 */
type Params = { id: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/broadcast/ingest",
  { ns: "apiError" },
  async (request, { id }) => {
    const tE = await getTranslations("apiError");

    const token = extractToken(request);
    if (!token) {
      return NextResponse.json({ error: tE("broadcastIngestUnauthorized") }, { status: 401 });
    }

    // Rate-limit by token hash so a leaked/abused token can't hammer the DB.
    const tokenHash = hashIngestToken(token);
    const rl = await consumeRateLimit(
      `broadcast-ingest:${tokenHash}`,
      INGEST_RATE_LIMIT_MAX,
      INGEST_RATE_LIMIT_WINDOW_MS,
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: tE("tooManyRequests") },
        { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
      );
    }

    // The token identifies the source; the tournament id in the path must
    // match it (defence in depth — a token is scoped to one source).
    const source = await db.broadcastSource.findFirst({
      where: { tournamentId: id, kind: "LIVECHESS", ingestToken: tokenHash },
      select: { id: true, status: true },
    });
    if (!source) {
      return NextResponse.json({ error: tE("broadcastIngestUnauthorized") }, { status: 401 });
    }
    if (source.status === "PAUSED") {
      // A paused source rejects relay traffic so the arbiter's pause is honoured.
      return NextResponse.json({ error: tE("broadcastSourcePaused") }, { status: 409 });
    }

    const { pgn } = await parseBody(request, broadcastRelayIngestSchema, {
      ns: "apiError",
      key: "validationFailed",
    });

    const summary = await ingestPgnText(source.id, pgn);
    return NextResponse.json(summary);
  },
);

function extractToken(request: Request): string | null {
  const auth = request.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) return auth.slice(7).trim() || null;
  const header = request.headers.get("x-ingest-token");
  return header?.trim() || null;
}
