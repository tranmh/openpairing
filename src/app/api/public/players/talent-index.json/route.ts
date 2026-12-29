import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { consumeRateLimit } from "@/lib/rate-limit";
import { queryTalentIndex } from "@/lib/rankings/age-adjusted-query";
import { ageAdjustedQuerySchema } from "@/lib/validations/age-adjusted-query";
import { route, validate } from "@/lib/api/route";

/**
 * Public JSON view of the Talent Index (age-adjusted rating) — same params and
 * page size as /public/players/talent-index (the page's export button links
 * here). Paginated by design, rate-limited per IP like rankings.json. No auth.
 */

const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

export const GET = route(
  "GET /api/public/players/talent-index.json",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `players-talent-index:${ip}`,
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
      ageBracket: searchParams.get("ageBracket") ?? undefined,
      state: searchParams.get("state") ?? undefined,
      lv: searchParams.get("lv") ?? undefined,
      bezirk: searchParams.get("bezirk") ?? undefined,
      sex: searchParams.get("sex") ?? undefined,
      page: searchParams.get("page") ?? undefined,
    };
    const v = validate(ageAdjustedQuerySchema, query, { ns: "apiError", key: "validationFailed" });
    const result = await queryTalentIndex({
      type: v.type,
      ageBracket: v.ageBracket,
      state: v.state,
      lv: v.lv,
      bezirk: v.bezirk,
      sex: v.sex,
      page: v.page,
    });

    return NextResponse.json({
      talents: result.rows.map((row) => ({
        rank: row.rank,
        name: row.name,
        title: row.title,
        fideId: row.fideId,
        club: row.club,
        clubSlug: row.clubSlug,
        city: row.city,
        state: row.state,
        birthYear: row.birthYear,
        sex: row.sex,
        rating: row.rating,
        // Age-adjusted score + its percentile across the whole youth pool.
        score: row.score,
        percentile: row.percentile,
      })),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      totalPages: result.totalPages,
      capped: result.capped,
    });
  },
);
