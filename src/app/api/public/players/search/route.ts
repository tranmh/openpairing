import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { consumeRateLimit } from "@/lib/rate-limit";
import {
  parseSearchParams,
  isValidType,
  isTermLongEnough,
  searchRatingEntries,
  MIN_SEARCH_TERM,
} from "@/lib/rating-lists/search-query";
import { findLegacyPersons } from "@/lib/legacy-archive/queries";
import { appendLegacyEntries } from "@/lib/legacy-archive/legacy-search";
import { route } from "@/lib/api/route";

/**
 * Public player rating lookup. Returns merged rows — one per human carrying
 * both DWZ and FIDE (Standard/Rapid/Blitz) ratings — by reusing the shared
 * search core. Unlike /api/public/dwz/search (DWZ-only, for registration), this
 * surfaces the full cross-list rating picture for the public directory.
 *
 * Unauthenticated: rate-limited per IP and capped at a modest page size.
 */

const PUBLIC_MAX_LIMIT = 50;
const RATE_LIMIT_MAX = 30;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

export const GET = route(
  "GET /api/public/players/search",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `player-search:${ip}`,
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
    const params = parseSearchParams(searchParams);
    // Clamp the public page size below the internal cap.
    params.limit = Math.min(params.limit, PUBLIC_MAX_LIMIT);

    if (!isValidType(params.type)) {
      return NextResponse.json({ error: t("invalidTypeFilter") }, { status: 400 });
    }
    if (!isTermLongEnough(params)) {
      return NextResponse.json({ error: t("ratingSearchTooShort") }, { status: 400 });
    }

    const result = await searchRatingEntries(params);

    // DWZ-archive fallback: people who stopped playing before the current list
    // was cut exist only in `LegacyPerson`. We top the page up from the archive
    // only when the live lists left room — a current-list hit for the same pkz
    // always wins, and legacy rows carry `legacy: true` for the "Archiv" badge.
    // First page only: legacy rows are appended, not paged, so offsetting into
    // them would repeat the same people.
    if (
      params.offset === 0 &&
      params.q.length >= MIN_SEARCH_TERM &&
      result.entries.length < params.limit
    ) {
      const legacyRows = await findLegacyPersons({
        q: params.q,
        limit: params.limit - result.entries.length,
      });
      const entries = appendLegacyEntries(result.entries, legacyRows, params.limit);
      return NextResponse.json({ ...result, entries });
    }

    return NextResponse.json(result);
  },
);
