import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { consumeRateLimit } from "@/lib/rate-limit";
import { queryTalents } from "@/lib/rankings/talent-query";
import { RATING_COLUMN } from "@/lib/rankings/ranking-query";
import { talentQuerySchema } from "@/lib/validations/talent-query";
import { route, validate } from "@/lib/api/route";

/**
 * Public JSON view of the talent finder — same params and page size as
 * /public/players/talents (the page's export button links here). Paginated by
 * design, rate-limited per IP like rankings.json. No auth.
 */

const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

export const GET = route(
  "GET /api/public/players/talents.json",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `players-talents:${ip}`,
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
      ageBracket: searchParams.get("ageBracket") ?? undefined,
      state: searchParams.get("state") ?? undefined,
      lv: searchParams.get("lv") ?? undefined,
      bezirk: searchParams.get("bezirk") ?? undefined,
      sex: searchParams.get("sex") ?? undefined,
      page: searchParams.get("page") ?? undefined,
    };
    const v = validate(talentQuerySchema, query, { ns: "apiError", key: "validationFailed" });
    const result = await queryTalents({
      type: v.type,
      window: v.window,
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
        rating: row[RATING_COLUMN[v.type]],
        // Current Jahrgang percentile + its change over the selected window
        // (the sort key). `window` echoes which horizon `percentileDelta` covers.
        percentile: row.percentile,
        window: v.window,
        percentileDelta: row.delta,
      })),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      totalPages: result.totalPages,
      capped: result.capped,
    });
  },
);
