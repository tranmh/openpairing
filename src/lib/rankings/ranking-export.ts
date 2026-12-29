import { db } from "@/lib/db";
import { rankingQuerySchema, type RankingQueryValues } from "@/lib/validations/ranking-query";
import {
  buildRankingOrderBy,
  buildRankingWhere,
  type RankingQueryParams,
} from "./ranking-query";

/**
 * Shared plumbing for the two full-list ranking downloads
 * (/api/public/players/rankings-export.json and …-export.csv). Both accept
 * exactly the filter params of the paginated rankings.json feed, but return
 * the whole filtered list in one file, clipped at {@link RANKING_EXPORT_CAP}
 * — with `total` alongside so truncation is always visible, never silent.
 */

export const RANKING_EXPORT_CAP = 5000;

/** Flat export row — mirrors the columns rankings.json exposes per player. */
export interface RankingExportRow {
  rank: number;
  name: string;
  title: string | null;
  fideId: string | null;
  dwz: number | null;
  fideStd: number | null;
  fideRapid: number | null;
  fideBlitz: number | null;
  birthYear: number | null;
  sex: string | null;
  federation: string | null;
  club: string | null;
  city: string | null;
  state: string | null;
}

/** Column order for the CSV file (and the per-row cell extractor below). */
export const RANKING_CSV_HEADERS = [
  "rank",
  "name",
  "title",
  "fideId",
  "dwz",
  "fideStd",
  "fideRapid",
  "fideBlitz",
  "birthYear",
  "sex",
  "federation",
  "club",
  "city",
  "state",
] as const;

export function rankingRowToCells(
  row: RankingExportRow,
): (string | number | null)[] {
  return RANKING_CSV_HEADERS.map((key) => row[key]);
}

/**
 * Parse the export query string with the exact schema of the paginated feed.
 * `page` is deliberately not read — an export is the whole filtered list.
 */
export function parseRankingExportParams(searchParams: URLSearchParams) {
  return rankingQuerySchema.safeParse({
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
  });
}

/** The filter set echoed back in the JSON envelope. */
export function exportFilterEcho(v: RankingQueryValues) {
  return {
    type: v.type,
    federation: v.federation ?? null,
    state: v.state ?? null,
    lv: v.lv ?? null,
    bezirk: v.bezirk ?? null,
    city: v.city ?? null,
    club: v.club ?? null,
    verein: v.verein ?? null,
    ageBracket: v.ageBracket ?? null,
    sex: v.sex ?? null,
    includeInactive: v.includeInactive,
  };
}

export function toRankingQueryParams(v: RankingQueryValues): RankingQueryParams {
  return {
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
  };
}

export interface RankingExportResult {
  rows: RankingExportRow[];
  /** Full match count under the filter (may exceed the cap). */
  total: number;
  /** True when `total` exceeds the cap and rows were clipped. */
  truncated: boolean;
}

/**
 * Fetch the full filtered list up to the cap (+1 row to detect clipping
 * without trusting the count to be transaction-consistent), ranked 1..n in
 * the same order as the paginated directory.
 */
export async function fetchRankingExport(
  params: RankingQueryParams,
): Promise<RankingExportResult> {
  const where = buildRankingWhere(params);

  const [total, entries] = await Promise.all([
    db.rankingEntry.count({ where }),
    db.rankingEntry.findMany({
      where,
      orderBy: buildRankingOrderBy(params.type),
      take: RANKING_EXPORT_CAP + 1,
      select: {
        name: true,
        title: true,
        fideId: true,
        dwz: true,
        fideStd: true,
        fideRapid: true,
        fideBlitz: true,
        birthYear: true,
        sex: true,
        federation: true,
        club: true,
        city: true,
        state: true,
      },
    }),
  ]);

  const truncated = entries.length > RANKING_EXPORT_CAP;
  const clipped = truncated ? entries.slice(0, RANKING_EXPORT_CAP) : entries;

  return {
    rows: clipped.map((entry, i) => ({ rank: i + 1, ...entry })),
    total,
    truncated: truncated || total > RANKING_EXPORT_CAP,
  };
}
