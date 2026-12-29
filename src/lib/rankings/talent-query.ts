import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { birthYearRangeFor, type AgeBracket } from "./age-brackets";
import {
  DELTA_COLUMN,
  PERCENTILE_COLUMN,
  RANKINGS_MAX_PAGE,
  RANKINGS_PAGE_SIZE,
  type RankedRow,
  type RankingType,
  type TalentWindow,
} from "./ranking-query";

/**
 * Talent finder: active youth players ordered by how much their birth-year
 * percentile rose over a selectable window (1m / 3m / 6m / 12m). Reads only the
 * materialized `*PercentileDelta{window}` columns on `RankingEntry` (rebuilt
 * with every ranking refresh from PercentileSnapshot) — never PercentileSnapshot
 * itself, which grows unbounded.
 *
 * Min-cohort and min-data-span guards are baked into the stored values: a player
 * without that much snapshot history, or in a cohort < 30, has a NULL delta and
 * is filtered out by the `not: null` guard here. The shorter windows are what
 * make the finder useful before a full year of history has accrued.
 */

const DEFAULT_WINDOW: TalentWindow = "12m";

export interface TalentQueryParams {
  type: RankingType;
  /** Delta window; defaults to 12m. */
  window?: TalentWindow;
  /** Youth-only (validation rejects S-brackets); defaults to all youth = U25. */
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

export function buildTalentWhere(
  params: TalentQueryParams,
): Prisma.RankingEntryWhereInput {
  const deltaColumn = DELTA_COLUMN[params.window ?? DEFAULT_WINDOW][params.type];
  const referenceYear = params.referenceYear ?? new Date().getFullYear();
  const range = birthYearRangeFor(params.ageBracket ?? "U25", referenceYear);
  const where: Prisma.RankingEntryWhereInput = {
    active: true,
    [deltaColumn]: { not: null },
    birthYear: {
      ...(range.minBirthYear !== undefined ? { gte: range.minBirthYear } : {}),
      ...(range.maxBirthYear !== undefined ? { lte: range.maxBirthYear } : {}),
    },
  };
  if (params.state) where.state = params.state;
  if (params.lv) where.lvCode = params.lv;
  if (params.bezirk) where.bezirkCode = params.bezirk;
  if (params.sex) where.sex = params.sex;
  return where;
}

export function buildTalentOrderBy(
  type: RankingType,
  window: TalentWindow = DEFAULT_WINDOW,
): Prisma.RankingEntryOrderByWithRelationInput[] {
  // name/personKey tiebreaks keep pagination stable across identical deltas.
  return [
    { [DELTA_COLUMN[window][type]]: "desc" },
    { name: "asc" },
    { personKey: "asc" },
  ];
}

export interface TalentRow extends RankedRow {
  /** The selected-window percentile delta — the sort key, non-null here. */
  delta: number;
  /** Current-bracket percentile of the requested type (the same number the
   *  directory column and profile badge show; may be null). */
  percentile: number | null;
}

export interface TalentPage {
  rows: TalentRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** True when total exceeds the deep-offset cap — UI must say so. */
  capped: boolean;
}

export async function queryTalents(
  params: TalentQueryParams,
): Promise<TalentPage> {
  const requestedPage = Math.max(1, Math.trunc(params.page ?? 1));
  const page = Math.min(requestedPage, RANKINGS_MAX_PAGE);
  const where = buildTalentWhere(params);

  const window = params.window ?? DEFAULT_WINDOW;
  const [total, rows] = await Promise.all([
    db.rankingEntry.count({ where }),
    db.rankingEntry.findMany({
      where,
      orderBy: buildTalentOrderBy(params.type, window),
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
      delta: row[DELTA_COLUMN[window][params.type]] as number,
      percentile: row[PERCENTILE_COLUMN[params.type]],
    })),
    total,
    page,
    pageSize: RANKINGS_PAGE_SIZE,
    totalPages: reachablePages,
    capped: total > RANKINGS_MAX_PAGE * RANKINGS_PAGE_SIZE,
  };
}
