import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { birthYearRangeFor, type AgeBracket } from "./age-brackets";
import {
  AGE_ADJUSTED_COLUMN,
  PERCENTILE_COLUMN,
  RATING_COLUMN,
  RANKINGS_MAX_PAGE,
  RANKINGS_PAGE_SIZE,
  type AgeAdjustedRankingType,
  type RankedRow,
} from "./ranking-query";

/**
 * "Age-adjusted rating" directory: active rated players of ANY age, ordered by
 * their age-cohort standing — the materialized birth-year **bracket percentile**
 * (`*Percentile`), NOT the raw age-adjusted score. Ranking by the points score
 * (`rating − cohort median`) would just float the strongest adults to the top,
 * because rating spread widens with age; the bracket percentile is the
 * spread-normalized, cross-age-comparable key (a 14-year-old in the 99th %ile of
 * U14 can outrank a GM in the 95th %ile of adults). The signed points score is
 * carried along for display.
 *
 * All ages by default: with no bracket filter the whole rated pool is listed.
 * Note AGE_BRACKETS has no 25–49 band, so a bracket filter can only pick a youth
 * (U*) or senior (S*) window — "all ages" means "no bracket filter".
 */

export interface TalentIndexQueryParams {
  type: AgeAdjustedRankingType;
  /** Optional age window; omitted = all ages (no birth-year filter). */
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

export function buildTalentIndexWhere(
  params: TalentIndexQueryParams,
): Prisma.RankingEntryWhereInput {
  const percentileColumn = PERCENTILE_COLUMN[params.type];
  const where: Prisma.RankingEntryWhereInput = {
    active: true,
    // The leaderboard sorts by the bracket percentile, so require it — that
    // also excludes unrated players and sub-MIN_COHORT_SIZE cohorts.
    [percentileColumn]: { not: null },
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

export function buildTalentIndexOrderBy(
  type: AgeAdjustedRankingType,
): Prisma.RankingEntryOrderByWithRelationInput[] {
  // name/personKey tiebreaks keep pagination stable across identical percentiles.
  return [
    { [PERCENTILE_COLUMN[type]]: "desc" },
    { name: "asc" },
    { personKey: "asc" },
  ];
}

export interface TalentIndexRow extends RankedRow {
  /** The plain rating (DWZ / FIDE Std / Rapid / Blitz) the score derives from. */
  rating: number | null;
  /**
   * The signed age-adjusted score (rating − cohort median). May be null even
   * when the row is listed: a rated player can have a bracket percentile while
   * their exact-birth-year cohort is below MIN_COHORT_SIZE.
   */
  score: number | null;
  /** Age-cohort (bracket) percentile — the sort key (100 × cume_dist). */
  percentile: number | null;
}

export interface TalentIndexPage {
  rows: TalentIndexRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** True when total exceeds the deep-offset cap — UI must say so. */
  capped: boolean;
}

export async function queryTalentIndex(
  params: TalentIndexQueryParams,
): Promise<TalentIndexPage> {
  const requestedPage = Math.max(1, Math.trunc(params.page ?? 1));
  const page = Math.min(requestedPage, RANKINGS_MAX_PAGE);
  const where = buildTalentIndexWhere(params);
  const ratingColumn = RATING_COLUMN[params.type];
  const scoreColumn = AGE_ADJUSTED_COLUMN[params.type];
  const percentileColumn = PERCENTILE_COLUMN[params.type];

  const [total, rows] = await Promise.all([
    db.rankingEntry.count({ where }),
    db.rankingEntry.findMany({
      where,
      orderBy: buildTalentIndexOrderBy(params.type),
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
      rating: row[ratingColumn] as number | null,
      score: row[scoreColumn] as number | null,
      percentile: row[percentileColumn],
    })),
    total,
    page,
    pageSize: RANKINGS_PAGE_SIZE,
    totalPages: reachablePages,
    capped: total > RANKINGS_MAX_PAGE * RANKINGS_PAGE_SIZE,
  };
}
