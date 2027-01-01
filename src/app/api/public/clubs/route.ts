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
import { listGroups } from "@/lib/clubs/groups-query";
import { parseClubView } from "@/lib/clubs/kind";
import { route } from "@/lib/api/route";

/**
 * Public club directory, two views (`?view=`, src/lib/clubs/kind.ts):
 * `groups` = the clubs created by users in the app; `official` (default) = the
 * schach.in-style searchable list of clubs, materialized in the `Club` table. Filter by name / postcode / city, sort by
 * size or average rating, paginate. No auth.
 *
 * This is a public, unauthenticated read endpoint that fans out to the DB on
 * every distinct filter combination (so the response cache can't absorb a flood
 * of high-cardinality queries). Rate-limited per IP to match the other public
 * search endpoints (`dwz/search`, `players/search`).
 */

const DEFAULT_PAGE_SIZE = 24;
const MAX_PAGE_SIZE = 100;
const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

function clampInt(raw: string | null, def: number, min: number, max: number): number {
  const n = parseInt(raw ?? "", 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(Math.max(Math.trunc(n), min), max);
}

export const GET = route(
  "GET /api/public/clubs",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `clubs-directory:${ip}`,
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
    const page = clampInt(searchParams.get("page"), 1, 1, 10_000);
    const pageSize = clampInt(searchParams.get("pageSize"), DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE);

    if (parseClubView(searchParams.get("view")) === "groups") {
      const { groups, total } = await listGroups(filters, sort, page, pageSize);
      return NextResponse.json({
        clubs: groups.map((g) => ({ ...g, kind: "group" })),
        total,
        page,
        pageSize,
        hasMore: page * pageSize < total,
      });
    }

    const where = buildClubDirectoryWhere(filters);

    const [total, clubs] = await Promise.all([
      db.club.count({ where }),
      db.club.findMany({
        where,
        select: CLUB_SUMMARY_SELECT,
        orderBy: CLUB_ORDER_BY[sort],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return NextResponse.json({
      clubs: clubs.map((c) => ({ ...c, kind: "official" })),
      total,
      page,
      pageSize,
      hasMore: page * pageSize < total,
    });
  },
);
