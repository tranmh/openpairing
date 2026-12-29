import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { searchDwzLocal } from "@/lib/rating-lists/dwz-search";
import { consumeRateLimit } from "@/lib/rate-limit";
import { route } from "@/lib/api/route";

const DEFAULT_LIMIT = 50;
// Unauthenticated callers (the public registration form) cap at 50.
// Internal arbiters could request more, but this endpoint is unauthed
// today; raise the cap behind auth, not for the open internet.
const MAX_LIMIT = 50;
// Rate limit: 30 searches per IP per minute. Each search is an indexed
// lookup against the rating-list table, but unbounded request volume
// from a single IP is a trivial DoS vector.
const SEARCH_RATE_LIMIT_MAX = 30;
const SEARCH_RATE_LIMIT_WINDOW_MS = 60 * 1000;

/**
 * Public endpoint for DWZ player search — used by the self-registration form.
 * No authentication required.
 */
export const GET = route(
  "GET /api/public/dwz/search",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `dwz-search:${ip}`,
      SEARCH_RATE_LIMIT_MAX,
      SEARCH_RATE_LIMIT_WINDOW_MS,
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: t("tooManyRequests") },
        { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
      );
    }

    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q")?.trim() ?? "";
    const club = searchParams.get("club")?.trim() ?? "";

    if (q.length < 2 && club.length < 2) {
      return NextResponse.json(
        { error: t("dwzSearchTooShort") },
        { status: 400 },
      );
    }

    const rawLimit = parseInt(searchParams.get("limit") ?? "", 10);
    const limit = Math.min(
      Math.max(Number.isFinite(rawLimit) ? rawLimit : DEFAULT_LIMIT, 1),
      MAX_LIMIT,
    );
    const rawOffset = parseInt(searchParams.get("offset") ?? "", 10);
    const offset = Math.max(Number.isFinite(rawOffset) ? rawOffset : 0, 0);

    const result = await searchDwzLocal(q, { limit, offset, club });

    if (!result) {
      return NextResponse.json({ players: [], total: 0, available: false });
    }

    return NextResponse.json({
      players: result.players,
      total: result.total,
      available: true,
    });
  },
);
