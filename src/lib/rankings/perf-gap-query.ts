import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { birthYearRangeFor, type AgeBracket } from "./age-brackets";
import {
  RANKINGS_MAX_PAGE,
  RANKINGS_PAGE_SIZE,
  type RankedRow,
} from "./ranking-query";

/**
 * Underrated-player leaderboard: active persons ordered by how far their
 * platform tournament performance (last PERF_WINDOW_MONTHS, standard time
 * control, rated games only) exceeds their published DWZ. Reads only the
 * materialized `dwzPerfGap` / `perfGameCount` columns on `RankingEntry` (rebuilt
 * with every ranking refresh from Pairing/BoardPairing) — never the game tables
 * directly.
 *
 * The MIN_PERF_GAMES and "has a published DWZ" guards are baked into the stored
 * value: a person below the threshold has a NULL `dwzPerfGap` and is filtered
 * out by the `not: null` guard here. Unlike the talent finder, ALL age brackets
 * are allowed — a sandbagging senior is as real a signal as a rising junior —
 * and the default is no age filter.
 */

export interface PerfGapQueryParams {
  /** Optional age bracket (any bracket, incl. seniors); default = no filter. */
  ageBracket?: AgeBracket;
  state?: string;
  /** DSB Landesverband entity code, e.g. "C00" (Württemberg). */
  lv?: string;
  /** DSB Bezirk entity code, e.g. "C03" (Bezirk Neckar-Fils). */
  bezirk?: string;
  sex?: "M" | "F";
  page?: number;
  /** Age brackets resolve against this year (defaults to the current year). */
  referenceYear?: number;
}

export function buildPerfGapWhere(
  params: PerfGapQueryParams,
): Prisma.RankingEntryWhereInput {
  const where: Prisma.RankingEntryWhereInput = {
    active: true,
    dwzPerfGap: { not: null },
  };
  if (params.ageBracket) {
    const referenceYear = params.referenceYear ?? new Date().getFullYear();
    const range = birthYearRangeFor(params.ageBracket, referenceYear);
    where.birthYear = {
      ...(range.minBirthYear !== undefined ? { gte: range.minBirthYear } : {}),
      ...(range.maxBirthYear !== undefined ? { lte: range.maxBirthYear } : {}),
    };
  }
  if (params.state) where.state = params.state;
  if (params.lv) where.lvCode = params.lv;
  if (params.bezirk) where.bezirkCode = params.bezirk;
  if (params.sex) where.sex = params.sex;
  return where;
}

export function buildPerfGapOrderBy(): Prisma.RankingEntryOrderByWithRelationInput[] {
  // name/personKey tiebreaks keep pagination stable across identical gaps.
  return [{ dwzPerfGap: "desc" }, { name: "asc" }, { personKey: "asc" }];
}

export interface PerfGapRow extends RankedRow {
  /** The signed performance-minus-DWZ gap — the sort key, non-null here. */
  gap: number;
  /** Qualifying games behind the gap (>= MIN_PERF_GAMES here). */
  games: number;
}

export interface PerfGapPage {
  rows: PerfGapRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** True when total exceeds the deep-offset cap — UI must say so. */
  capped: boolean;
}

export async function queryPerfGap(
  params: PerfGapQueryParams,
): Promise<PerfGapPage> {
  const requestedPage = Math.max(1, Math.trunc(params.page ?? 1));
  const page = Math.min(requestedPage, RANKINGS_MAX_PAGE);
  const where = buildPerfGapWhere(params);

  const [total, rows] = await Promise.all([
    db.rankingEntry.count({ where }),
    db.rankingEntry.findMany({
      where,
      orderBy: buildPerfGapOrderBy(),
      skip: (page - 1) * RANKINGS_PAGE_SIZE,
      take: RANKINGS_PAGE_SIZE,
    }),
  ]);

  const reachablePages = Math.min(
    Math.ceil(total / RANKINGS_PAGE_SIZE),
    RANKINGS_MAX_PAGE,
  );
  return {
    rows: rows.map((row, i) => ({
      ...row,
      rank: (page - 1) * RANKINGS_PAGE_SIZE + i + 1,
      gap: row.dwzPerfGap as number,
      games: row.perfGameCount as number,
    })),
    total,
    page,
    pageSize: RANKINGS_PAGE_SIZE,
    totalPages: reachablePages,
    capped: total > RANKINGS_MAX_PAGE * RANKINGS_PAGE_SIZE,
  };
}
