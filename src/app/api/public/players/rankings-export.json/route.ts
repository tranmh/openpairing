import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { consumeRateLimit } from "@/lib/rate-limit";
import {
  RANKING_EXPORT_CAP,
  exportFilterEcho,
  fetchRankingExport,
  parseRankingExportParams,
  toRankingQueryParams,
} from "@/lib/rankings/ranking-export";
import { wrapDirectoryExport } from "@/lib/export/public-directory-json";
import { jsonDownloadHeaders } from "@/lib/export/public-json";
import { route } from "@/lib/api/route";

/**
 * Public JSON download of the ranking directory (forced download). Unlike
 * rankings.json (paginated view feed) this returns the WHOLE filtered list —
 * e.g. every active Württemberg player — clipped at the export cap. The
 * envelope carries `cap`, `total`, and `truncated`/`capped` so a clipped
 * download is always self-describing, never a silent truncation. No auth.
 *
 * Heavier than a single page, so it shares the tighter export rate limit
 * with the CSV flavour (one budget per IP across both formats).
 */

const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

export const GET = route(
  "GET /api/public/players/rankings-export.json",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `rankings-export:${ip}`,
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
    const parsed = parseRankingExportParams(searchParams);
    if (!parsed.success) {
      return NextResponse.json(
        { error: t("validationFailed"), details: parsed.error.issues },
        { status: 400 },
      );
    }

    const result = await fetchRankingExport(toRankingQueryParams(parsed.data));

    const envelope = {
      ...wrapDirectoryExport(
        "rankings",
        exportFilterEcho(parsed.data),
        result.rows,
        { capped: result.truncated, generatedAt: new Date().toISOString() },
      ),
      cap: RANKING_EXPORT_CAP,
      total: result.total,
      truncated: result.truncated,
    };
    return new NextResponse(JSON.stringify(envelope, null, 2), {
      headers: jsonDownloadHeaders("rankings.json"),
    });
  },
);
