import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { consumeRateLimit } from "@/lib/rate-limit";
import { loadMovers } from "@/lib/rankings/movers";
import { moversQuerySchema } from "@/lib/validations/movers-query";
import { route, validate } from "@/lib/api/route";

/**
 * Public JSON view of the biggest-movers board — same params as
 * /public/players/movers (the page's export button links here). Top-N by design
 * (no pagination; `limit` is clamped to MOVERS_MAX_LIMIT), rate-limited per IP
 * like talents.json. No auth.
 */

const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

export const GET = route(
  "GET /api/public/players/movers.json",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `players-movers:${ip}`,
      RATE_LIMIT_MAX,
      RATE_LIMIT_WINDOW_MS,
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: t("tooManyRequests") },
        {
          status: 429,
          headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) },
        },
      );
    }

    const { searchParams } = new URL(request.url);
    const query = {
      type: searchParams.get("type") ?? undefined,
      window: searchParams.get("window") ?? undefined,
      direction: searchParams.get("direction") ?? undefined,
      limit: searchParams.get("limit") ?? undefined,
    };
    const v = validate(moversQuerySchema, query, { ns: "apiError", key: "validationFailed" });
    const result = await loadMovers({
      type: v.type,
      windowDays: v.window,
      direction: v.direction,
      limit: v.limit,
    });

    return NextResponse.json({
      movers: result.rows.map((row) => ({
        rank: row.rank,
        // pkz (DWZ) / fideId (FIDE_*) — the lifetime person id of the snapshot.
        subjectKey: row.subjectKey,
        name: row.name,
        title: row.title,
        club: row.club,
        clubSlug: row.clubSlug,
        birthYear: row.birthYear,
        previousRating: row.previousRating,
        currentRating: row.currentRating,
        delta: row.delta,
        observedAt: row.observedAt,
        profileHref: row.profileHref,
      })),
      type: result.type,
      windowDays: result.windowDays,
      direction: result.direction,
      limit: result.limit,
      windowStart: result.windowStart,
      total: result.rows.length,
    });
  },
);
