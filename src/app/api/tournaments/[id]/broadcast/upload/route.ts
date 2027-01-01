import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { consumeRateLimit } from "@/lib/rate-limit";
import { ingestPgnText } from "@/lib/broadcast/ingest";
import { BROADCAST_UPLOAD_MAX_BYTES } from "@/lib/validations/broadcast";
import { authed, route, readForm } from "@/lib/api/route";

const UPLOAD_RATE_LIMIT_MAX = 30;
const UPLOAD_RATE_LIMIT_WINDOW_MS = 60_000;

/**
 * Manual PGN upload. Re-upload replaces: the tournament's PGN_UPLOAD source
 * is reused (created on first upload) and rows whose game disappeared from
 * the file are deleted. Same ingest path as the poller.
 */
type Params = { id: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/broadcast/upload",
  { ns: "apiError" },
  async (request, { id }) => {
    const tE = await getTranslations("apiError");
    authed(await requireTournamentAccess(id));

    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `broadcast-upload:${ip}`,
      UPLOAD_RATE_LIMIT_MAX,
      UPLOAD_RATE_LIMIT_WINDOW_MS,
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: tE("tooManyRequests") },
        { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
      );
    }

    const declared = Number(request.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > BROADCAST_UPLOAD_MAX_BYTES * 1.5) {
      return NextResponse.json({ error: tE("broadcastUploadTooLarge") }, { status: 413 });
    }

    const text = await readPgnBody(request);
    if (text === null) {
      return NextResponse.json({ error: tE("broadcastUploadTooLarge") }, { status: 413 });
    }
    if (text.trim().length === 0) {
      return NextResponse.json({ error: tE("broadcastUploadEmpty") }, { status: 400 });
    }

    let source = await db.broadcastSource.findFirst({
      where: { tournamentId: id, kind: "PGN_UPLOAD" },
      select: { id: true },
    });
    source ??= await db.broadcastSource.create({
      data: { tournamentId: id, kind: "PGN_UPLOAD", status: "ACTIVE" },
      select: { id: true },
    });

    const summary = await ingestPgnText(source.id, text, { replaceMissing: true });
    return NextResponse.json({ sourceId: source.id, ...summary });
  },
);

/** Accepts multipart form-data (field "file") or a raw text body. */
async function readPgnBody(request: Request): Promise<string | null> {
  const contentType = request.headers.get("content-type") ?? "";
  let text: string;
  if (contentType.includes("multipart/form-data")) {
    const form = await readForm(request);
    const file = form.get("file");
    if (!(file instanceof File)) return "";
    if (file.size > BROADCAST_UPLOAD_MAX_BYTES) return null;
    text = await file.text();
  } else {
    text = await request.text();
  }
  return new TextEncoder().encode(text).byteLength > BROADCAST_UPLOAD_MAX_BYTES ? null : text;
}
