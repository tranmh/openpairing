import { db } from "@/lib/db";
import { publicProfileHref } from "@/lib/profile/profile-link";
import { filterOptedOut } from "@/lib/public/consent-filter";
import { personColumnFor } from "./milestone-query";
import type { RankingType } from "./ranking-types";

/**
 * "Biggest movers": who gained (Aufsteiger) or lost (Absteiger) the most rating
 * points over the last 30 / 90 / 365 days. Reads the RatingHistorySnapshot
 * change-log — the only table that remembers how a rating moved, since every
 * import overwrites RatingListEntry (see capture-rating-history.ts). With the
 * DWZ sync running DAILY this is the freshest leaderboard on the site.
 *
 * Perf shape (no new index, no migration — the existing
 * RatingHistorySnapshot(type, subjectKey, observedAt) unique index carries the
 * whole query):
 *   - ONE grouped pass over the `type` slice of that index restricted to
 *     `observedAt >= windowStart` — the candidate set, aggregated server-side
 *     (count + first/last rating per subject). No snapshot row is ever streamed
 *     into Node.
 *   - ONE index probe per candidate for the baseline (latest snapshot strictly
 *     BEFORE the window start) via a correlated LIMIT 1 subquery — cheaper than
 *     hash-joining the whole pre-window history, and it stays cheap as the
 *     change-log grows.
 *   - names/club/birth-year come from the materialized RankingEntry directory
 *     (nested loop on its `pkz` / `fideId` index), so RatingListEntry is never
 *     touched.
 *   - LIMIT is clamped to MOVERS_MAX_LIMIT; only that many rows reach JS.
 *
 * Baseline rule (documented + unit-tested in resolveBaselineRating):
 *   1. baseline = the rating of the LATEST snapshot at-or-before the window
 *      start. That is the subject's rating when the window opened, because
 *      snapshots are written only when a rating CHANGES.
 *   2. no snapshot before the window start (the subject's history begins inside
 *      it) → fall back to the EARLIEST snapshot inside the window, but only when
 *      the subject has >= 2 snapshots in the window (i.e. the earliest is not
 *      also the latest). Otherwise the "delta" would be 0 by construction or a
 *      comparison of a value with itself.
 *   3. anything else → the subject is EXCLUDED (a first-ever snapshot is a
 *      starting rating, not a gain).
 * Also excluded: entries flagged inactive in the directory (RankingEntry.active
 * = false — DSB passive membership / FIDE inactivity flag), subjects missing from
 * the directory entirely, and rows whose current or baseline rating is 0 ("no
 * rating in that list", so 0 → 1450 is not a 1450-point gain).
 * `currentRating` is the latest snapshot's rating, so current/previous/delta are
 * always self-consistent; by construction that equals the published list value
 * (the capture writes a snapshot on every change).
 */

export const MOVER_WINDOWS = [30, 90, 365] as const;
export type MoverWindowDays = (typeof MOVER_WINDOWS)[number];

export const MOVER_DIRECTIONS = ["up", "down"] as const;
export type MoverDirection = (typeof MOVER_DIRECTIONS)[number];

export const MOVERS_DEFAULT_WINDOW: MoverWindowDays = 30;
export const MOVERS_DEFAULT_DIRECTION: MoverDirection = "up";
export const MOVERS_DEFAULT_LIMIT = 50;
/** Hard cap — this is a "top movers" board, not a paginated directory. */
export const MOVERS_MAX_LIMIT = 100;

export interface MoversQueryParams {
  type: RankingType;
  /** 30 | 90 | 365 days; defaults to 30. */
  windowDays?: MoverWindowDays;
  /** up = gainers (delta > 0), down = losers (delta < 0). Defaults to up. */
  direction?: MoverDirection;
  /** Row cap, clamped to [1, MOVERS_MAX_LIMIT]; defaults to 50. */
  limit?: number;
  /** Window anchor; defaults to `new Date()` (injectable for tests). */
  now?: Date;
}

export interface MoverRow {
  rank: number;
  /** pkz (DWZ) / fideId (FIDE_*) — the lifetime person id of the snapshot. */
  subjectKey: string;
  name: string;
  title: string | null;
  club: string | null;
  clubSlug: string | null;
  birthYear: number | null;
  /** Latest snapshot rating inside the window. */
  currentRating: number;
  /** The baseline rating per the rule above. */
  previousRating: number;
  /** currentRating − previousRating; > 0 for `up`, < 0 for `down`. */
  delta: number;
  /** When the current rating was observed. */
  observedAt: Date;
  /** Public profile URL, or null when the row carries no usable key. */
  profileHref: string | null;
}

export interface MoversResult {
  rows: MoverRow[];
  type: RankingType;
  windowDays: MoverWindowDays;
  direction: MoverDirection;
  limit: number;
  /** Start of the window the deltas are measured from. */
  windowStart: Date;
}

/** Clamp a requested row cap into [1, MOVERS_MAX_LIMIT] (default 50). */
export function clampMoverLimit(limit?: number): number {
  if (limit === undefined || !Number.isFinite(limit)) return MOVERS_DEFAULT_LIMIT;
  return Math.min(Math.max(1, Math.trunc(limit)), MOVERS_MAX_LIMIT);
}

/** The window's opening instant: `now` minus `windowDays` days. */
export function moverWindowStart(windowDays: number, now: Date): Date {
  return new Date(now.getTime() - windowDays * 24 * 60 * 60 * 1000);
}

export interface BaselineInput {
  /** Rating of the latest snapshot strictly BEFORE the window start, if any. */
  ratingBeforeWindow: number | null;
  /** How many snapshots the subject has INSIDE the window. */
  inWindowCount: number;
  /** Rating of the EARLIEST snapshot inside the window. */
  firstInWindowRating: number | null;
}

/**
 * The baseline the delta is measured against, or null when the subject must be
 * excluded. See the module docblock for the rule; this is its single
 * implementation, shared by the leaderboard SQL's JS twin and the profile chip.
 */
export function resolveBaselineRating(input: BaselineInput): number | null {
  if (input.ratingBeforeWindow !== null) return input.ratingBeforeWindow;
  if (input.inWindowCount >= 2 && input.firstInWindowRating !== null) {
    return input.firstInWindowRating;
  }
  return null;
}

/** Raw row shape returned by the movers SQL (snake_case as selected). */
export interface MoverSqlRow {
  subjectKey: string;
  name: string;
  title: string | null;
  club: string | null;
  club_slug: string | null;
  birth_year: number | null;
  pkz: string | null;
  fide_id: string | null;
  dwz_index: number | null;
  current_rating: number;
  previous_rating: number;
  observed_at: Date;
}

export interface BuiltMoversSql {
  sql: string;
  /** Positional params: [type, windowStart, limit]. */
  values: unknown[];
}

/**
 * Build the movers SQL with positional params. Pure (no DB) so the window
 * filter, the baseline resolution, the direction predicate and the ordering can
 * be unit-tested — and so a test can assert that NOTHING but the whitelisted
 * join column is interpolated (type / window / limit all travel as $n params).
 */
export function buildMoversSql(params: {
  type: RankingType;
  windowStart: Date;
  direction: MoverDirection;
  limit: number;
}): BuiltMoversSql {
  // Hardcoded allowlist (never input): which RankingEntry column carries the
  // snapshot subjectKey for this rating type.
  const col = personColumnFor(params.type);
  // `up` = gainers first (delta desc), `down` = biggest losses first (asc).
  const sign = params.direction === "up" ? ">" : "<";
  const order = params.direction === "up" ? "DESC" : "ASC";

  // MATERIALIZED on every CTE is load-bearing: inlined, Postgres re-evaluated
  // the baseline subquery once per reference (WHERE + ORDER BY + SELECT ≈ 3×
  // 96k index probes). Materializing runs it exactly once per candidate and
  // hands the join a known-small row count, which also flips the RankingEntry
  // join from a 794k-row seq scan to a nested loop on RankingEntry(pkz|fideId).
  const sql = `
    WITH in_window AS MATERIALIZED (
      SELECT "subjectKey",
             count(*)::int                                      AS n,
             (array_agg("rating" ORDER BY "observedAt" DESC))[1] AS current_rating,
             (array_agg("rating" ORDER BY "observedAt" ASC))[1]  AS first_rating,
             max("observedAt")                                  AS current_at
      FROM "RatingHistorySnapshot"
      WHERE "type" = $1::"RatingListType"
        AND "observedAt" >= $2
      GROUP BY "subjectKey"
    ),
    resolved AS MATERIALIZED (
      SELECT w."subjectKey",
             w.current_rating,
             w.current_at,
             COALESCE(
               (SELECT s."rating"
                  FROM "RatingHistorySnapshot" s
                 WHERE s."type" = $1::"RatingListType"
                   AND s."subjectKey" = w."subjectKey"
                   AND s."observedAt" < $2
                 ORDER BY s."observedAt" DESC
                 LIMIT 1),
               CASE WHEN w.n >= 2 THEN w.first_rating END
             ) AS previous_rating
      FROM in_window w
      -- Prune before the per-candidate probe: rating 0 means "no rating in that
      -- list" (unrated / newly rated), never a real movement.
      WHERE w.current_rating > 0
    ),
    movers AS MATERIALIZED (
      SELECT r."subjectKey",
             r.current_rating,
             r.previous_rating,
             r.current_at,
             (r.current_rating - r.previous_rating) AS delta
      FROM resolved r
      WHERE r.previous_rating IS NOT NULL
        AND r.previous_rating > 0
        AND (r.current_rating - r.previous_rating) ${sign} 0
    )
    SELECT m."subjectKey",
           re."name",
           re."title",
           re."club",
           re."clubSlug"  AS club_slug,
           re."birthYear" AS birth_year,
           re."pkz",
           re."fideId"    AS fide_id,
           re."dwzIndex"  AS dwz_index,
           m.current_rating::int  AS current_rating,
           m.previous_rating::int AS previous_rating,
           m.current_at           AS observed_at
    FROM movers m
    JOIN "RankingEntry" re ON re."${col}" = m."subjectKey"
    WHERE re."active" = true
    ORDER BY m.delta ${order}, re."name" ASC, m."subjectKey" ASC
    LIMIT $3`;

  return { sql, values: [params.type, params.windowStart, params.limit] };
}

/**
 * Post-process the SQL rows: signed delta, competition rank, profile link.
 * Pure — the delta arithmetic and the link derivation are tested without a DB.
 */
export function mapMoverRows(rows: MoverSqlRow[]): MoverRow[] {
  return rows.map((row, i) => ({
    rank: i + 1,
    subjectKey: row.subjectKey,
    name: row.name,
    title: row.title,
    club: row.club,
    clubSlug: row.club_slug,
    birthYear: row.birth_year === null ? null : Number(row.birth_year),
    currentRating: Number(row.current_rating),
    previousRating: Number(row.previous_rating),
    delta: Number(row.current_rating) - Number(row.previous_rating),
    observedAt: row.observed_at,
    profileHref: publicProfileHref({
      fideId: row.fide_id,
      pkz: row.pkz,
      dwzIndex: row.dwz_index,
    }),
  }));
}

/**
 * Biggest movers of a rating type over the window. Always LIMITed.
 *
 * Privacy: the SQL reads the materialized directories, which know nothing about
 * `PlayerProfile.consent`, so the fetched page is post-filtered against the
 * OPT_OUT pool (one indexed query — see consent-filter.ts). The board is NOT
 * backfilled after a removal: `limit` bounds the rows we *fetch*, and refilling
 * the odd hidden slot would mean a second pass over the whole movers query for
 * a purely cosmetic row count. Ranks are assigned after filtering, so they stay
 * contiguous (1, 2, 3, …).
 */
export async function loadMovers(
  params: MoversQueryParams,
): Promise<MoversResult> {
  const windowDays = params.windowDays ?? MOVERS_DEFAULT_WINDOW;
  const direction = params.direction ?? MOVERS_DEFAULT_DIRECTION;
  const limit = clampMoverLimit(params.limit);
  const windowStart = moverWindowStart(windowDays, params.now ?? new Date());

  const { sql, values } = buildMoversSql({
    type: params.type,
    windowStart,
    direction,
    limit,
  });
  const rows = await db.$queryRawUnsafe<MoverSqlRow[]>(sql, ...values);
  const visible = await filterOptedOut(rows, (row) => ({
    fideId: row.fide_id,
    pkz: row.pkz,
  }));

  return {
    rows: mapMoverRows(visible),
    type: params.type,
    windowDays,
    direction,
    limit,
    windowStart,
  };
}
