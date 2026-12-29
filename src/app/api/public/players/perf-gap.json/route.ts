import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { consumeRateLimit } from "@/lib/rate-limit";
import { queryPerfGap } from "@/lib/rankings/perf-gap-query";
import { perfGapQuerySchema } from "@/lib/validations/perf-gap-query";
import { route, validate } from "@/lib/api/route";

/**
 * Public JSON view of the underrated-player detector — same params and page
 * size as /public/players/perf-gap (the page's export button links here).
 * Paginated by design, rate-limited per IP like rankings.json. No auth.
 */

const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

export const GET = route(
  "GET /api/public/players/perf-gap.json",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `players-perf-gap:${ip}`,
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
      ageBracket: searchParams.get("ageBracket") ?? undefined,
      state: searchParams.get("state") ?? undefined,
      lv: searchParams.get("lv") ?? undefined,
      bezirk: searchParams.get("bezirk") ?? undefined,
      sex: searchParams.get("sex") ?? undefined,
      page: searchParams.get("page") ?? undefined,
    };
    const v = validate(perfGapQuerySchema, query, { ns: "apiError", key: "validationFailed" });
    const result = await queryPerfGap({
      ageBracket: v.ageBracket,
      state: v.state,
      lv: v.lv,
      bezirk: v.bezirk,
      sex: v.sex,
      page: v.page,
    });

    return NextResponse.json({
      players: result.rows.map((row) => ({
        rank: row.rank,
        name: row.name,
        title: row.title,
        fideId: row.fideId,
        club: row.club,
        clubSlug: row.clubSlug,
        state: row.state,
        birthYear: row.birthYear,
        sex: row.sex,
        dwz: row.dwz,
        perfGap: row.gap,
        perfGameCount: row.games,
      })),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      totalPages: result.totalPages,
      capped: result.capped,
    });
  },
);
