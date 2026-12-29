import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { consumeRateLimit } from "@/lib/rate-limit";
import { queryPercentileMap } from "@/lib/rankings/percentile-map-query";
import { MAP_PERCENTILES } from "@/lib/rankings/percentile-map";
import { percentileMapQuerySchema } from "@/lib/validations/percentile-map-query";
import { route, validate } from "@/lib/api/route";

/**
 * Public JSON view of the Percentile map — same params as
 * /public/players/percentile-map (the page's export button links here). One row
 * per kept age cohort with the rating value at each percentile. Rate-limited per
 * IP like rankings.json. No auth.
 */

const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

export const GET = route(
  "GET /api/public/players/percentile-map.json",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `players-percentile-map:${ip}`,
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
      state: searchParams.get("state") ?? undefined,
      lv: searchParams.get("lv") ?? undefined,
      bezirk: searchParams.get("bezirk") ?? undefined,
      sex: searchParams.get("sex") ?? undefined,
    };
    const v = validate(percentileMapQuerySchema, query, { ns: "apiError", key: "validationFailed" });
    const result = await queryPercentileMap({
      type: v.type,
      state: v.state,
      lv: v.lv,
      bezirk: v.bezirk,
      sex: v.sex,
    });

    return NextResponse.json({
      type: v.type,
      referenceYear: result.referenceYear,
      droppedCohorts: result.droppedCohorts,
      totalPlayers: result.totalPlayers,
      rows: result.rows.map((row) => ({
        age: row.age,
        birthYear: row.birthYear,
        cohortSize: row.cohortSize,
        ...Object.fromEntries(
          MAP_PERCENTILES.map((p) => [`p${p}`, row.values[p]]),
        ),
      })),
    });
  },
);
