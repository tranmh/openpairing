import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { consumeRateLimit } from "@/lib/rate-limit";
import {
  PIPELINE_ORDER_BY,
  PIPELINE_SUMMARY_SELECT,
  buildPipelineWhere,
  parsePipelineSort,
} from "@/lib/clubs/talent-pipeline-query";
import { clubTalentPipelineQuerySchema } from "@/lib/validations/club-talent-pipeline-query";
import { wrapDirectoryExport } from "@/lib/export/public-directory-json";
import { jsonDownloadHeaders } from "@/lib/export/public-json";
import { route, validate } from "@/lib/api/route";

/**
 * Public JSON download of the club Talent-Pipeline leaderboard
 * (Nachwuchsschmiede-Index). Honours the same name/state filter and sort as the
 * page, but returns the full filtered set (unpaginated) — it is ≤ ~3k rows of 9
 * scalar fields, well under the cap. Powers the PublicJsonExportButton.
 *
 * Public unauthenticated GET; per-IP rate limit matching the club directory.
 * Unknown query values fail closed with a 400.
 */

const EXPORT_CAP = 5000;
const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

export const GET = route(
  "GET /api/public/clubs/talent-pipeline.json",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `clubs-talent-pipeline:${ip}`,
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
    const query = validate(
      clubTalentPipelineQuerySchema,
      {
        sort: searchParams.get("sort") ?? undefined,
        state: searchParams.get("state") ?? undefined,
        lv: searchParams.get("lv") ?? undefined,
        bezirk: searchParams.get("bezirk") ?? undefined,
        q: searchParams.get("q") ?? undefined,
        page: searchParams.get("page") ?? undefined,
      },
      { ns: "apiError", key: "invalidRequest" },
    );

    const sort = parsePipelineSort(query.sort);
    const filters = {
      q: query.q ?? "",
      state: query.state ?? "",
      lv: query.lv ?? "",
      bezirk: query.bezirk ?? "",
    };
    const where = buildPipelineWhere(filters);

    // One extra row to detect (and report) clipping without a second count.
    const rows = await db.club.findMany({
      where,
      select: PIPELINE_SUMMARY_SELECT,
      orderBy: PIPELINE_ORDER_BY[sort],
      take: EXPORT_CAP + 1,
    });

    const capped = rows.length > EXPORT_CAP;
    const clubs = capped ? rows.slice(0, EXPORT_CAP) : rows;

    const envelope = wrapDirectoryExport(
      "club-talent-pipeline",
      { ...filters, sort },
      clubs,
      { capped, generatedAt: new Date().toISOString() },
    );
    return new NextResponse(JSON.stringify(envelope, null, 2), {
      headers: jsonDownloadHeaders("club-talent-pipeline.json"),
    });
  },
);
