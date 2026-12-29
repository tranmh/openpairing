import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { consumeRateLimit } from "@/lib/rate-limit";
import { queryMilestoneRecords } from "@/lib/rankings/milestone-query";
import { milestoneQuerySchema } from "@/lib/validations/milestone-query";
import { route, validate } from "@/lib/api/route";

/**
 * Public JSON view of the milestone record boards — same params and page size
 * as /public/players/milestones (the page's export button links here).
 * Paginated by design, rate-limited per IP like rankings.json. No auth.
 */

const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

export const GET = route(
  "GET /api/public/players/milestones.json",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `players-milestones:${ip}`,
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
      threshold: searchParams.get("threshold") ?? undefined,
      sex: searchParams.get("sex") ?? undefined,
      state: searchParams.get("state") ?? undefined,
      lv: searchParams.get("lv") ?? undefined,
      bezirk: searchParams.get("bezirk") ?? undefined,
      includeCensored: searchParams.get("includeCensored") ?? undefined,
      page: searchParams.get("page") ?? undefined,
    };
    const v = validate(milestoneQuerySchema, query, { ns: "apiError", key: "validationFailed" });
    const result = await queryMilestoneRecords({
      type: v.type,
      threshold: v.threshold,
      sex: v.sex,
      state: v.state,
      lv: v.lv,
      bezirk: v.bezirk,
      includeCensored: v.includeCensored,
      page: v.page,
    });

    return NextResponse.json({
      threshold: v.threshold,
      type: v.type,
      records: result.rows.map((row) => ({
        rank: row.rank,
        name: row.name,
        title: row.title,
        fideId: row.fideId,
        club: row.club,
        clubSlug: row.clubSlug,
        state: row.state,
        birthYear: row.birthYear,
        ageAtCrossing: row.ageAtCrossing,
        observedAt: row.observedAt,
        censored: row.censored,
      })),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      totalPages: result.totalPages,
      capped: result.capped,
    });
  },
);
