import { db } from "@/lib/db";
import { birthYearRangeFor } from "@/lib/rankings/age-brackets";

/**
 * Club talent-pipeline pass (Nachwuchsschmiede-Index). Recomputes the four
 * youth-development aggregates on every `Club` row from the already-materialized
 * `RankingEntry` table — entirely inside Postgres, like the ranking rebuild:
 * nothing streams through Node, so memory stays flat even on prod-scale data
 * (~826k RankingEntry rows hash-aggregated over ≤ ~3k club slugs).
 *
 * Runs at the TAIL of refreshRankings() — after the RankingEntry rebuild that
 * feeds it, and outside that rebuild's transaction so the DELETE+INSERT stays
 * short. All callers already hold the rating-list sync lock; this pass never
 * takes it separately because it is only invoked from refreshRankings() (and
 * the startup catch-up, which holds the lock itself).
 *
 * DWZ-based only: `RankingEntry.clubSlug` is attached via the DWZ list, so
 * FIDE-only players carry no club — a FIDE variant would be dead columns.
 */

// U25 calendar-year offset pinned to the shared bracket helper: for any
// reference year Y, birthYearRangeFor("U25", Y).minBirthYear === Y - OFFSET.
// Keeping the SQL's "yr - N" in lockstep with the TS helper (the rebuild does
// the same for its CASE ladder) means a bracket redefinition can't silently
// desync the club pass — the SQL-shape test pins the two together.
export const U25_BIRTH_YEAR_OFFSET =
  2000 - (birthYearRangeFor("U25", 2000).minBirthYear as number);

/** U25 members whose current-bracket DWZ percentile is at least this. */
export const TOP_PERCENTILE_THRESHOLD = 90;

export interface ClubTalentResult {
  /** Clubs that received (possibly all-zero/NULL) aggregates from a member scan. */
  updatedCount: number;
  /** Clubs reset because no active RankingEntry member remains. */
  resetCount: number;
}

// Statement 1: aggregate the U25 development metrics per club slug and write
// them onto every matching Club. percentile_cont(0.5) skips NULL deltas/scores
// implicitly (aggregates ignore NULLs), so a club whose youths all lack 12
// months of snapshot history gets youthDeltaMedian12m = NULL — honest "no data
// yet", not 0. Median delta rounds to 1 decimal (matches the stored delta
// precision); median age-adjusted rounds to an integer (matches the Int score
// columns).
const AGGREGATE_SQL = `
WITH ref AS (SELECT extract(year FROM now())::int AS yr),
agg AS (
  SELECT
    r."clubSlug" AS slug,
    (count(*) FILTER (WHERE r."birthYear" >= f.yr - ${U25_BIRTH_YEAR_OFFSET}))::int AS youth_count,
    round((percentile_cont(0.5) WITHIN GROUP (ORDER BY r."dwzPercentileDelta12m")
       FILTER (WHERE r."birthYear" >= f.yr - ${U25_BIRTH_YEAR_OFFSET}))::numeric, 1)::float8 AS youth_delta_median,
    (count(*) FILTER (WHERE r."birthYear" >= f.yr - ${U25_BIRTH_YEAR_OFFSET}
                        AND r."dwzPercentile" >= ${TOP_PERCENTILE_THRESHOLD}))::int AS youth_top10,
    round(percentile_cont(0.5) WITHIN GROUP (ORDER BY r."dwzAgeAdjusted")
       FILTER (WHERE r."birthYear" >= f.yr - ${U25_BIRTH_YEAR_OFFSET}))::int AS youth_adj_median
  FROM "RankingEntry" r CROSS JOIN ref f
  WHERE r.active AND r."clubSlug" IS NOT NULL
  GROUP BY r."clubSlug"
)
UPDATE "Club" c SET
  "youthCount"             = a.youth_count,
  "youthDeltaMedian12m"    = a.youth_delta_median,
  "youthTop10Count"        = a.youth_top10,
  "youthAgeAdjustedMedian" = a.youth_adj_median,
  "talentComputedAt"       = now()
FROM agg a
WHERE c.slug = a.slug
`;

// Statement 2: reset clubs with no active ranked member left (mirrors the
// zero-out-not-delete rule of refreshClubs — geo and identity survive).
const RESET_SQL = `
UPDATE "Club" c SET
  "youthCount" = 0, "youthDeltaMedian12m" = NULL,
  "youthTop10Count" = 0, "youthAgeAdjustedMedian" = NULL,
  "talentComputedAt" = now()
WHERE NOT EXISTS (
  SELECT 1 FROM "RankingEntry" r WHERE r."clubSlug" = c.slug AND r.active
)
`;

export async function updateClubTalentAggregates(): Promise<ClubTalentResult> {
  const updatedCount = await db.$executeRawUnsafe(AGGREGATE_SQL);
  const resetCount = await db.$executeRawUnsafe(RESET_SQL);
  return { updatedCount, resetCount };
}
