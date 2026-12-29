import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { consumeRateLimit } from "@/lib/rate-limit";
import {
  parseSearchParams,
  isValidType,
  isTermLongEnough,
  searchRatingEntries,
} from "@/lib/rating-lists/search-query";
import { wrapDirectoryExport } from "@/lib/export/public-directory-json";
import { jsonDownloadHeaders } from "@/lib/export/public-json";
import { route } from "@/lib/api/route";

/**
 * Public JSON download of the player rating lookup (forced download). Mirrors
 * `/api/public/players/search` exactly — same name/club query, same merged
 * DWZ + FIDE rows, same public page-size cap — but streams the result as a
 * downloadable file instead of an inline JSON body. `capped` reflects whether
 * more rows matched than the public cap exposes.
 */

const PUBLIC_MAX_LIMIT = 50;
const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

export const GET = route(
  "GET /api/public/players/export.json",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `players-export:${ip}`,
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
    params.limit = Math.min(params.limit, PUBLIC_MAX_LIMIT);

    if (!isValidType(params.type)) {
      return NextResponse.json({ error: t("invalidTypeFilter") }, { status: 400 });
    }
    if (!isTermLongEnough(params)) {
      return NextResponse.json({ error: t("ratingSearchTooShort") }, { status: 400 });
    }

    const result = await searchRatingEntries(params);
    const envelope = wrapDirectoryExport(
      "players",
      { q: params.q, club: params.club, type: params.type },
      result.entries,
      { capped: result.hasMore, generatedAt: new Date().toISOString() },
    );
    return new NextResponse(JSON.stringify(envelope, null, 2), {
      headers: jsonDownloadHeaders("players.json"),
    });
  },
);
