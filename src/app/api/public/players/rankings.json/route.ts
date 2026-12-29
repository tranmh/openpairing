import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { consumeRateLimit } from "@/lib/rate-limit";
import { queryRankings } from "@/lib/rankings/ranking-query";
import { rankingQuerySchema } from "@/lib/validations/ranking-query";
import { route, validate } from "@/lib/api/route";

/**
 * Public JSON view of the ranking directory — same params and page size as
 * /public/players/rankings (the page's export button links here with the
 * active filters). Paginated by design: the pool is the full FIDE world list,
 * so there is deliberately NO unpaginated dump; `totalPages`/`capped` in the
 * response tell consumers exactly what they can reach. No auth.
 *
 * Rate-limited per IP like the other public search endpoints — every distinct
 * filter combination is a real DB query.
 */

const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

export const GET = route(
  "GET /api/public/players/rankings.json",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `players-rankings:${ip}`,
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
      federation: searchParams.get("federation") ?? undefined,
      state: searchParams.get("state") ?? undefined,
      lv: searchParams.get("lv") ?? undefined,
      bezirk: searchParams.get("bezirk") ?? undefined,
      city: searchParams.get("city") ?? undefined,
      club: searchParams.get("club") ?? undefined,
      verein: searchParams.get("verein") ?? undefined,
      ageBracket: searchParams.get("ageBracket") ?? undefined,
      sex: searchParams.get("sex") ?? undefined,
      includeInactive: searchParams.get("includeInactive") ?? undefined,
      page: searchParams.get("page") ?? undefined,
    };
    const v = validate(rankingQuerySchema, query, { ns: "apiError", key: "validationFailed" });
    const result = await queryRankings({
      type: v.type,
      federation: v.federation,
      state: v.state,
      lv: v.lv,
      bezirk: v.bezirk,
      city: v.city,
      clubSlug: v.club,
      clubName: v.verein,
      ageBracket: v.ageBracket,
      sex: v.sex,
      includeInactive: v.includeInactive,
      page: v.page,
    });

    return NextResponse.json({
      rankings: result.rows.map((row) => ({
        rank: row.rank,
        name: row.name,
        title: row.title,
        fideId: row.fideId,
        club: row.club,
        clubSlug: row.clubSlug,
        city: row.city,
        state: row.state,
        federation: row.federation,
        birthYear: row.birthYear,
        sex: row.sex,
        dwz: row.dwz,
        fideStd: row.fideStd,
        fideRapid: row.fideRapid,
        fideBlitz: row.fideBlitz,
        // Current-bracket percentiles (0..100, cohort = the player's own age
        // bracket; null when inactive/unrated/cohort too small).
        dwzPercentile: row.dwzPercentile,
        fideStdPercentile: row.fideStdPercentile,
        fideRapidPercentile: row.fideRapidPercentile,
        fideBlitzPercentile: row.fideBlitzPercentile,
        // Age-adjusted rating = rating − same-birth-year cohort median (signed;
        // null when unrated / no birth year / cohort below the minimum size).
        dwzAgeAdjusted: row.dwzAgeAdjusted,
        fideStdAgeAdjusted: row.fideStdAgeAdjusted,
        fideRapidAgeAdjusted: row.fideRapidAgeAdjusted,
        fideBlitzAgeAdjusted: row.fideBlitzAgeAdjusted,
        active: row.active,
      })),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      totalPages: result.totalPages,
      capped: result.capped,
    });
  },
);
