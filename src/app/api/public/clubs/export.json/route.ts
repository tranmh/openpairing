import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { consumeRateLimit } from "@/lib/rate-limit";
import {
  CLUB_ORDER_BY,
  CLUB_SUMMARY_SELECT,
  buildClubDirectoryWhere,
  parseClubFilters,
  parseClubSort,
} from "@/lib/clubs/directory-query";
import { wrapDirectoryExport } from "@/lib/export/public-directory-json";
import { jsonDownloadHeaders } from "@/lib/export/public-json";
import { route } from "@/lib/api/route";

/**
 * Public JSON download of the club directory (forced download). Honours the
 * same name/postcode/city filters and sort as the directory list, but returns
 * the full filtered set (unpaginated) up to a cap. When the cap clips the
 * result the envelope's `capped` flag is set — never a silent truncation.
 *
 * Heavier than a single page, so it gets its own, tighter per-IP rate limit.
 */

const EXPORT_CAP = 5000;
const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

export const GET = route(
  "GET /api/public/clubs/export.json",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `clubs-export:${ip}`,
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
    const filters = parseClubFilters(searchParams);
    const sort = parseClubSort(searchParams.get("sort"));
    const where = buildClubDirectoryWhere(filters);

    // Fetch one extra row to detect (and report) clipping without a second count.
    const rows = await db.club.findMany({
      where,
      select: CLUB_SUMMARY_SELECT,
      orderBy: CLUB_ORDER_BY[sort],
      take: EXPORT_CAP + 1,
    });

    const capped = rows.length > EXPORT_CAP;
    const clubs = capped ? rows.slice(0, EXPORT_CAP) : rows;

    const envelope = wrapDirectoryExport(
      "clubs",
      { ...filters, sort },
      clubs,
      { capped, generatedAt: new Date().toISOString() },
    );
    return new NextResponse(JSON.stringify(envelope, null, 2), {
      headers: jsonDownloadHeaders("clubs.json"),
    });
  },
);
