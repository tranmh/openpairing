import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { consumeRateLimit } from "@/lib/rate-limit";
import {
  RANKING_CSV_HEADERS,
  fetchRankingExport,
  parseRankingExportParams,
  rankingRowToCells,
  toRankingQueryParams,
} from "@/lib/rankings/ranking-export";
import { CSV_BOM, toCsv } from "@/lib/export/csv";
import { route } from "@/lib/api/route";

/**
 * Public CSV download of the ranking directory — the spreadsheet twin of
 * rankings-export.json, same filter params, same cap. The body starts with a
 * UTF-8 BOM so Excel decodes umlauts on double-click; rows follow RFC 4180
 * (CRLF, quote-doubling). Clipping is not silent: the JSON flavour carries
 * the machine-readable `truncated`/`total`, and this route mirrors the cap
 * via an X-Truncated header for CSV-only consumers. No auth.
 *
 * Shares one per-IP export budget with the JSON flavour.
 */

const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

export const GET = route(
  "GET /api/public/players/rankings-export.csv",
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

    const csv =
      CSV_BOM +
      toCsv([[...RANKING_CSV_HEADERS], ...result.rows.map(rankingRowToCells)]);

    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="rankings.csv"',
        "Cache-Control": "no-store",
        "X-Total": String(result.total),
        "X-Truncated": result.truncated ? "true" : "false",
      },
    });
  },
);
