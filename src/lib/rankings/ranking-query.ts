import { db } from "@/lib/db";
import type { Prisma, RankingEntry } from "@/generated/prisma/client";
import { birthYearRangeFor, type AgeBracket } from "./age-brackets";
import { RATING_COLUMN, RANKINGS_PAGE_SIZE, RANKINGS_MAX_PAGE } from "./ranking-types";
import type { RankingType } from "./ranking-types";

/**
 * Read side of the materialized ranking directory. All queries run against
 * `RankingEntry` (never the import-hot `RatingListEntry`), lean on the
 * composite (active, <rating> DESC) indexes, and paginate — the pool is the
 * full FIDE world list, far beyond the bounded in-tournament data sets.
 *
 * Pure, db-free constants + types (column maps, page-size guards, the
 * age-adjusted union) live in ./ranking-types so Client Components can import
 * them without pulling `@/lib/db` (Prisma + the `pg` adapter) into the browser
 * bundle. They are re-exported here for server-side callers.
 */

export type {
  RankingType,
  AgeAdjustedRankingType,
  TalentWindow,
} from "./ranking-types";
export {
  RATING_COLUMN,
  PERCENTILE_COLUMN,
  DELTA_COLUMN,
  TALENT_WINDOWS,
  AGE_ADJUSTED_TYPES,
  AGE_ADJUSTED_COLUMN,
  RANKINGS_PAGE_SIZE,
  RANKINGS_MAX_PAGE,
} from "./ranking-types";

export interface RankingQueryParams {
  type: RankingType;
  federation?: string;
  state?: string;
  city?: string;
  clubSlug?: string;
  /** Case-insensitive club-name contains filter (the "Verein" control). */
  clubName?: string;
  /** DSB Landesverband entity code, e.g. "C00" (Württemberg). */
  lv?: string;
  /** DSB Bezirk entity code, e.g. "C03" (Bezirk Neckar-Fils). */
  bezirk?: string;
  ageBracket?: AgeBracket;
  sex?: "M" | "F";
  /** Default false: passive DSB members / FIDE-inactive players are hidden. */
  includeInactive?: boolean;
  page?: number;
  /** Age brackets resolve against this year (defaults to the current year). */
  referenceYear?: number;
}

export function buildRankingWhere(
  params: RankingQueryParams,
): Prisma.RankingEntryWhereInput {
  const column = RATING_COLUMN[params.type];
  const where: Prisma.RankingEntryWhereInput = {
    [column]: { not: null },
  };
  if (!params.includeInactive) where.active = true;
  if (params.federation) where.federation = params.federation;
  if (params.state) where.state = params.state;
  if (params.lv) where.lvCode = params.lv;
  if (params.bezirk) where.bezirkCode = params.bezirk;
  if (params.city) where.city = { equals: params.city, mode: "insensitive" };
  if (params.clubSlug) where.clubSlug = params.clubSlug;
  if (params.clubName)
    where.club = { contains: params.clubName, mode: "insensitive" };
  if (params.sex) where.sex = params.sex;
  if (params.ageBracket) {
    const referenceYear =
      params.referenceYear ?? new Date().getFullYear();
    const range = birthYearRangeFor(params.ageBracket, referenceYear);
    where.birthYear = {
      ...(range.minBirthYear !== undefined ? { gte: range.minBirthYear } : {}),
      ...(range.maxBirthYear !== undefined ? { lte: range.maxBirthYear } : {}),
    };
  }
  return where;
}

export function buildRankingOrderBy(
  type: RankingType,
): Prisma.RankingEntryOrderByWithRelationInput[] {
  const column = RATING_COLUMN[type];
  // name/personKey tiebreaks keep pagination stable across identical ratings.
  return [{ [column]: "desc" }, { name: "asc" }, { personKey: "asc" }];
}

export interface RankedRow extends RankingEntry {
  /** 1-based position under the query's filter + sort. */
  rank: number;
}

export interface RankingPage {
  rows: RankedRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** True when total exceeds the deep-offset cap — UI must say so. */
  capped: boolean;
}

export async function queryRankings(
  params: RankingQueryParams,
): Promise<RankingPage> {
  const requestedPage = Math.max(1, Math.trunc(params.page ?? 1));
  const page = Math.min(requestedPage, RANKINGS_MAX_PAGE);
  const where = buildRankingWhere(params);

  const [total, rows] = await Promise.all([
    db.rankingEntry.count({ where }),
    db.rankingEntry.findMany({
      where,
      orderBy: buildRankingOrderBy(params.type),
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
    })),
    total,
    page,
    pageSize: RANKINGS_PAGE_SIZE,
    totalPages: reachablePages,
    capped: total > RANKINGS_MAX_PAGE * RANKINGS_PAGE_SIZE,
  };
}

export interface PersonRankScope {
  type: RankingType;
  clubSlug?: string;
  state?: string;
  federation?: string;
}

/**
 * 1-based rank of one person inside a scope (club / Bundesland / federation),
 * for the profile chips. Standard competition ranking ("1224"): rank = 1 +
 * count of ACTIVE players with a strictly higher rating. Returns null when the
 * person is not in the directory, has no rating of this type, or is inactive
 * (an inactive player has no meaningful place in the active-only list).
 */
export async function personRank(
  personKey: string,
  scope: PersonRankScope,
): Promise<number | null> {
  const person = await db.rankingEntry.findUnique({ where: { personKey } });
  if (!person || !person.active) return null;
  const column = RATING_COLUMN[scope.type];
  const value = person[column];
  if (value === null) return null;
  if (scope.clubSlug && person.clubSlug !== scope.clubSlug) return null;
  if (scope.state && person.state !== scope.state) return null;
  if (scope.federation && person.federation !== scope.federation) return null;

  const better = await db.rankingEntry.count({
    where: {
      active: true,
      [column]: { gt: value },
      ...(scope.clubSlug ? { clubSlug: scope.clubSlug } : {}),
      ...(scope.state ? { state: scope.state } : {}),
      ...(scope.federation ? { federation: scope.federation } : {}),
    },
  });
  return better + 1;
}
