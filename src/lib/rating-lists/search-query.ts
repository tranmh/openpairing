import { db } from "@/lib/db";
import type { RatingListType } from "@/generated/prisma/client";
import {
  mergeRawEntries,
  sortMergedEntries,
  OVERFETCH_FACTOR,
  type MergedSearchEntry,
  type RawSearchEntry,
} from "./search-merge";
import {
  expandCommaSpacingVariants,
  expandGermanNameVariants,
} from "./name-normalize";

/**
 * Shared rating-list search core. Extracted from the auth-gated
 * `/api/rating-lists/search` route so the public player-lookup route can reuse
 * the exact same name expansion, over-fetch, merge, and pagination behavior.
 * Both routes own only their auth + i18n error shaping; the query lives here.
 */

export const VALID_RATING_TYPES = [
  "FIDE_STANDARD",
  "FIDE_RAPID",
  "FIDE_BLITZ",
  "NATIONAL",
  "DWZ",
] as const;

export const DEFAULT_SEARCH_LIMIT = 50;
export const MAX_SEARCH_LIMIT = 400;
/** A query must have at least this many characters in `q` or `club`. */
export const MIN_SEARCH_TERM = 2;
/**
 * The deepest page start (merged rows). Every page is read from the first
 * row on, so a deeper start reads more rows; beyond it the answer says
 * `offsetTooLarge` (narrow the search) instead of reading the whole list.
 */
export const MAX_SEARCH_OFFSET = 5000;

export interface RatingSearchParams {
  q: string;
  club: string;
  type: string | null;
  limit: number;
  offset: number;
}

export interface RatingSearchResult {
  entries: MergedSearchEntry[];
  hasMore: boolean;
  /** Set when `offset` is beyond {@link MAX_SEARCH_OFFSET}: no rows, narrow the search. */
  offsetTooLarge?: true;
}

/** Parses + clamps the raw query string into validated search params. Pure. */
export function parseSearchParams(searchParams: URLSearchParams): RatingSearchParams {
  const q = searchParams.get("q")?.trim() ?? "";
  const club = searchParams.get("club")?.trim() ?? "";
  const type = searchParams.get("type");

  const rawLimit = parseInt(searchParams.get("limit") ?? "", 10);
  const limit = Math.min(
    Math.max(Number.isFinite(rawLimit) ? rawLimit : DEFAULT_SEARCH_LIMIT, 1),
    MAX_SEARCH_LIMIT,
  );
  const rawOffset = parseInt(searchParams.get("offset") ?? "", 10);
  const offset = Math.max(Number.isFinite(rawOffset) ? rawOffset : 0, 0);

  return { q, club, type, limit, offset };
}

export function isValidType(type: string | null): boolean {
  return !type || (VALID_RATING_TYPES as readonly string[]).includes(type);
}

export function isTermLongEnough(params: RatingSearchParams): boolean {
  return params.q.length >= MIN_SEARCH_TERM || params.club.length >= MIN_SEARCH_TERM;
}

/** Runs the search and returns merged, sorted, paginated rows. Assumes params
 *  have already been validated by the caller (use {@link isValidType} +
 *  {@link isTermLongEnough}). */
export async function searchRatingEntries(
  params: RatingSearchParams,
): Promise<RatingSearchResult> {
  const { q, club, type, limit, offset } = params;

  const where: Record<string, unknown> = {};

  // Always exclude entries from in-progress / partially-imported rating lists.
  const ratingListFilter: Record<string, unknown> = { playerCount: { gt: 0 } };
  if (type) {
    ratingListFilter.type = type as RatingListType;
  }
  where.ratingList = ratingListFilter;

  if (club.length >= MIN_SEARCH_TERM) {
    where.club = { contains: club, mode: "insensitive" as const };
  }

  if (q.length >= MIN_SEARCH_TERM) {
    const hasWildcard = q.startsWith("*");
    const searchTerm = (hasWildcard ? q.slice(1) : q).trim();

    if (searchTerm) {
      const nameVariants = Array.from(
        new Set(
          expandGermanNameVariants(searchTerm).flatMap(
            expandCommaSpacingVariants,
          ),
        ),
      );

      const nameClauses = nameVariants.map((variant) =>
        hasWildcard
          ? { name: { contains: variant, mode: "insensitive" as const } }
          : { name: { startsWith: variant, mode: "insensitive" as const } },
      );

      where.OR = [
        ...nameClauses,
        { fideId: searchTerm },
        { nationalId: searchTerm },
      ];
    }
  }

  if (offset > MAX_SEARCH_OFFSET) {
    return { entries: [], hasMore: true, offsetTooLarge: true };
  }

  // `offset` counts merged rows (one per human), not raw list rows: a human
  // has one row per list (up to OVERFETCH_FACTOR), so the raw rows behind a
  // page are unknown. Every page therefore reads the raw rows from the start
  // — enough for `offset + limit` humans — merges and sorts them, and cuts
  // its page out of the merged list (RISK-015: skipping `offset · 4` raw rows
  // lost the humans between pages).
  const fetchLimit = (offset + Math.min(limit, MAX_SEARCH_LIMIT)) * OVERFETCH_FACTOR;

  const rawEntries = (await db.ratingListEntry.findMany({
    where,
    select: {
      id: true,
      name: true,
      title: true,
      rating: true,
      fideId: true,
      nationalId: true,
      pkz: true,
      birthDate: true,
      federation: true,
      sex: true,
      club: true,
      kFactor: true,
      dwzIndex: true,
      membershipActive: true,
      ratingList: { select: { type: true, validityPeriod: true } },
    },
    orderBy: { name: "asc" },
    take: fetchLimit,
    skip: 0,
  })) as RawSearchEntry[];

  const allMerged = sortMergedEntries(mergeRawEntries(rawEntries));
  const pageEntries = allMerged.slice(offset, offset + limit);

  const hasMore =
    allMerged.length > offset + limit || rawEntries.length === fetchLimit;

  return { entries: pageEntries, hasMore };
}
