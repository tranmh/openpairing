import { db } from "@/lib/db";
import type { Prisma, RankingEntry } from "@/generated/prisma/client";
import { RATING_COLUMN, type RankingType } from "@/lib/rankings/ranking-query";
import { publicProfileHref } from "@/lib/profile/profile-link";
import {
  isOptedOut,
  loadOptOutIndex,
  type OptOutIndex,
} from "@/lib/public/consent-filter";

/**
 * A rivalry candidate ready to render: an internal link plus the delta vs.
 * the player being viewed. `delta` is `rating - subject rating` — positive
 * means the rival is currently stronger.
 */
export interface Rival {
  name: string;
  club: string | null;
  rating: number;
  birthYear?: number;
  href: string;
  delta: number;
}

export interface LoadRivalsInput {
  /** Which rating column drives the comparison (DWZ / FIDE Standard/Rapid/Blitz). */
  type: RankingType;
  /** The viewed player's own canonical profile key (`fide-…` / `dsb-…-…` /
   *  `nat-…` / `email-…`) — used only to exclude them from their own lists. */
  subjectKey: string;
  /**
   * The subject's `RankingEntry.clubSlug` — the club-mate lookup key. It is
   * deliberately NOT the free-text `club` name: only `clubSlug` is indexed
   * (`@@index([clubSlug])`), so filtering by `club` would seq-scan the whole
   * ~800k-row directory on every profile view.
   */
  clubSlug?: string | null;
  birthYear?: number | null;
  rating?: number | null;
}

export interface RivalsResult {
  clubMates: Rival[];
  cohortRivals: Rival[];
}

/**
 * Row shape pulled from RankingEntry — the materialized, one-row-per-person
 * ranking directory (never the import-hot RatingListEntry). It already carries
 * club, birthYear and all four rating columns behind indexes that cover
 * exactly these two lookups (`clubSlug`, `[active, birthYear]`,
 * `[active, <rating> desc]`), so neither query below needs a new index.
 */
const RIVAL_SELECT = {
  name: true,
  club: true,
  birthYear: true,
  fideId: true,
  pkz: true,
  dwzIndex: true,
  dwz: true,
  fideStd: true,
  fideRapid: true,
  fideBlitz: true,
} as const;

type RivalRow = Pick<
  RankingEntry,
  "name" | "club" | "birthYear" | "fideId" | "pkz" | "dwzIndex" | "dwz" | "fideStd" | "fideRapid" | "fideBlitz"
>;

/** Rows considered per query before ranking-by-nearest and slicing to the
 *  display limit — bounds a very large club or a crowded birth-year cohort to
 *  one cheap, LIMITed query instead of an unbounded scan. */
const CANDIDATE_FETCH_LIMIT = 60;
const DISPLAY_LIMIT = 6;
const COHORT_RADIUS = 50;
const COHORT_RADIUS_WIDENED = 100;
const MIN_COHORT_RESULTS = 3;

function toRival(row: RivalRow, column: keyof RankingEntry, subjectRating: number): Rival | null {
  // Only surface a row if it resolves to a real profile URL — mirrors the
  // fide / dsb / nat priority the public profile route itself uses.
  const href = publicProfileHref({
    fideId: row.fideId,
    pkz: row.pkz,
    dwzIndex: row.dwzIndex,
    nationalId: null, // RankingEntry has no national-id column.
  });
  if (!href) return null;

  const rating = (row as unknown as Record<string, number | null>)[column];
  if (rating == null) return null;

  return {
    name: row.name,
    club: row.club,
    rating,
    birthYear: row.birthYear ?? undefined,
    href,
    delta: rating - subjectRating,
  };
}

function byNearest(subjectRating: number): (a: Rival, b: Rival) => number {
  return (a, b) => Math.abs(a.rating - subjectRating) - Math.abs(b.rating - subjectRating);
}

/**
 * Converts raw rows to Rivals, dropping the subject themselves (by resolved
 * href — robust to a subjectKey vs. RankingEntry-derived key mismatch that a
 * plain string key comparison wouldn't catch) and anything already shown in
 * another subsection, then ranks by nearest |rating diff| and caps at `limit`.
 */
function rankAndLimit(
  rows: RivalRow[],
  column: keyof RankingEntry,
  subjectHref: string,
  subjectRating: number,
  limit: number,
  excludeHrefs: ReadonlySet<string> = new Set(),
): Rival[] {
  const rivals: Rival[] = [];
  for (const row of rows) {
    const rival = toRival(row, column, subjectRating);
    if (!rival) continue;
    if (rival.href === subjectHref) continue;
    if (excludeHrefs.has(rival.href)) continue;
    rivals.push(rival);
  }
  rivals.sort(byNearest(subjectRating));
  return rivals.slice(0, limit);
}

async function queryClubMates(
  clubSlug: string,
  column: keyof RankingEntry,
): Promise<RivalRow[]> {
  const where: Prisma.RankingEntryWhereInput = {
    active: true,
    clubSlug,
    [column]: { not: null },
  };
  return db.rankingEntry.findMany({ where, select: RIVAL_SELECT, take: CANDIDATE_FETCH_LIMIT });
}

async function queryCohort(
  birthYear: number,
  column: keyof RankingEntry,
  subjectRating: number,
  radius: number,
): Promise<RivalRow[]> {
  const where: Prisma.RankingEntryWhereInput = {
    active: true,
    birthYear,
    [column]: { gte: subjectRating - radius, lte: subjectRating + radius },
  };
  return db.rankingEntry.findMany({ where, select: RIVAL_SELECT, take: CANDIDATE_FETCH_LIMIT });
}

/**
 * A per-call opt-out filter: loads the OPT_OUT pool lazily and at most ONCE,
 * then reuses it for the club-mate / cohort / widened-cohort batches. Fetching
 * nothing (an empty batch) never triggers the query at all.
 */
function optOutFilterOnce(): (rows: RivalRow[]) => Promise<RivalRow[]> {
  let cached: OptOutIndex | null = null;
  return async (rows) => {
    if (rows.length === 0) return rows;
    const index = (cached ??= await loadOptOutIndex());
    if (index.isEmpty) return rows;
    return rows.filter(
      (row) => !isOptedOut(index, { fideId: row.fideId, pkz: row.pkz }),
    );
  };
}

/**
 * Loads the two rivalry lists for the player-profile "Rivals" section:
 *
 *  - `clubMates`: same club — matched on the INDEXED `clubSlug`, never on the
 *    free-text `club` name (see LoadRivalsInput.clubSlug) — nearest rating to
 *    the subject, self excluded, capped at 6.
 *  - `cohortRivals`: same birth year, rating within ±50 of the subject;
 *    widened once to ±100 if that turns up fewer than 3 (never widened
 *    twice), self and already-shown club-mates excluded, capped at 6.
 *
 * Missing clubSlug / birthYear / rating degrade gracefully to an empty list for
 * the affected subsection (or both, if `rating` itself is missing — every
 * comparison needs it). At most 3 queries total (club-mates, cohort, one
 * optional widen), each bounded by an equality/range filter plus LIMIT
 * against RankingEntry's existing indexes — no schema changes needed.
 *
 * Privacy: RankingEntry is public rating-list reference data and carries no
 * consent flag, so erased / opted-out people are dropped from the fetched
 * candidates by ONE extra PlayerProfile query (see consent-filter.ts), shared
 * by all three batches and skipped entirely when nothing was fetched.
 */
export async function loadRivals(input: LoadRivalsInput): Promise<RivalsResult> {
  const { type, subjectKey, clubSlug, birthYear, rating } = input;
  if (rating == null) return { clubMates: [], cohortRivals: [] };

  const column = RATING_COLUMN[type];
  const subjectHref = `/public/players/${subjectKey}`;
  const dropOptedOut = optOutFilterOnce();

  const clubMates = clubSlug
    ? rankAndLimit(
        await dropOptedOut(await queryClubMates(clubSlug, column)),
        column,
        subjectHref,
        rating,
        DISPLAY_LIMIT,
      )
    : [];

  let cohortRivals: Rival[] = [];
  if (birthYear != null) {
    const excludeHrefs = new Set(clubMates.map((r) => r.href));
    const initial = await dropOptedOut(
      await queryCohort(birthYear, column, rating, COHORT_RADIUS),
    );
    cohortRivals = rankAndLimit(initial, column, subjectHref, rating, DISPLAY_LIMIT, excludeHrefs);

    if (cohortRivals.length < MIN_COHORT_RESULTS) {
      const widened = await dropOptedOut(
        await queryCohort(birthYear, column, rating, COHORT_RADIUS_WIDENED),
      );
      cohortRivals = rankAndLimit(widened, column, subjectHref, rating, DISPLAY_LIMIT, excludeHrefs);
    }
  }

  return { clubMates, cohortRivals };
}
