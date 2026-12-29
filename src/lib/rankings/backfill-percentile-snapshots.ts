import { Client } from "pg";
import type { RatingListType } from "@/generated/prisma/client";
import { MIN_COHORT_SIZE } from "./percentile";

/**
 * Reconstructs the Jahrgang-percentile history (PercentileSnapshot) from the
 * RatingHistorySnapshot change-log — the recovery/bootstrap tool for whatever
 * rating history already exists before the ongoing capture
 * (capture-percentile-snapshots.ts) started writing.
 *
 * Grid: per rating type, one evaluation per calendar month that has rating
 * snapshots, processed CHRONOLOGICALLY so the changed-only compare always sees
 * the previous grid point. Node only loops the bounded (type × month) grid;
 * each evaluation is one server-side INSERT…SELECT (RAM-constrained server —
 * nothing streams back).
 *
 * Per (type, month):
 *   - as-of rating per subject = latest RatingHistorySnapshot ≤ the month's
 *     last import date; observedAt of the written rows = that import date.
 *   - birthYear joins the CURRENT RankingEntry (birth years are static per
 *     person; subjects no longer in the directory are skipped — documented
 *     approximation, they stop mattering going forward anyway).
 *   - historical activity is unknowable from the change-log, so the cohort is
 *     "everyone with a rating as of that date" (approximation, documented).
 *   - months that already have PercentileSnapshot rows are skipped → the job
 *     is idempotent, resumable, and coexists with the ongoing capture.
 *
 * Callers must hold the rating-list sync lock (both current callers — the
 * admin route and the startup catch-up — do).
 */

const TYPE_SUBJECTS: Array<{
  type: RatingListType;
  /** RankingEntry column carrying the subjectKey. Hardcoded allowlist — interpolated into SQL. */
  personColumn: "pkz" | "fideId";
}> = [
  { type: "DWZ", personColumn: "pkz" },
  { type: "FIDE_STANDARD", personColumn: "fideId" },
  { type: "FIDE_RAPID", personColumn: "fideId" },
  { type: "FIDE_BLITZ", personColumn: "fideId" },
];

export interface BackfillPercentilesResult {
  /** (type × month) grid points evaluated (not skipped). */
  monthsEvaluated: number;
  monthsSkipped: number;
  inserted: number;
}

export interface BackfillPercentilesOptions {
  /** Only process grid months strictly before this date (horizon bound). */
  until?: Date;
  /**
   * Rebuild months that already hold rows (per-month transactional
   * DELETE + re-INSERT) instead of skipping them. Use after the rating
   * history has been extended underneath existing snapshots (e.g. the
   * Portal64 legacy import) — the whole changed-only chain is rebuilt
   * oldest-first, so it stays internally consistent.
   */
  recompute?: boolean;
}

export async function backfillPercentileSnapshots(
  log: (line: string) => void = (line) => console.log(line),
  options: BackfillPercentilesOptions = {},
): Promise<BackfillPercentilesResult> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  const client = new Client({ connectionString });
  await client.connect();
  const result: BackfillPercentilesResult = {
    monthsEvaluated: 0,
    monthsSkipped: 0,
    inserted: 0,
  };

  try {
    for (const { type, personColumn } of TYPE_SUBJECTS) {
      // Bounded grid: one row per month that has rating history, oldest first,
      // carrying that month's last import date (the as-of point).
      const grid = await client.query<{ month_start: Date; as_of: Date }>(
        `SELECT date_trunc('month', "observedAt") AS month_start,
                max("observedAt")                 AS as_of
         FROM "RatingHistorySnapshot"
         WHERE "type" = $1::"RatingListType"
           AND ($2::timestamptz IS NULL OR "observedAt" < $2::timestamptz)
         GROUP BY 1
         ORDER BY 1`,
        [type, options.until ?? null],
      );

      for (const point of grid.rows) {
        if (!options.recompute) {
          const existing = await client.query(
            `SELECT 1
             FROM "PercentileSnapshot"
             WHERE "type" = $1::"RatingListType"
               AND "observedAt" >= $2
               AND "observedAt" <  $2::timestamptz + interval '1 month'
             LIMIT 1`,
            [type, point.month_start],
          );
          if ((existing.rowCount ?? 0) > 0) {
            result.monthsSkipped++;
            continue;
          }
        }

        // Recompute replaces the month atomically — readers must never see
        // the month empty between the delete and the re-insert.
        if (options.recompute) {
          await client.query("BEGIN");
          await client.query(
            `DELETE FROM "PercentileSnapshot"
             WHERE "type" = $1::"RatingListType"
               AND "observedAt" >= $2
               AND "observedAt" <  $2::timestamptz + interval '1 month'`,
            [type, point.month_start],
          );
        }
        const res = await client.query(
          `WITH asof AS (
             SELECT DISTINCT ON ("subjectKey") "subjectKey", "rating"
             FROM "RatingHistorySnapshot"
             WHERE "type" = $1::"RatingListType" AND "observedAt" <= $2
             ORDER BY "subjectKey", "observedAt" DESC
           ),
           by_map AS (
             SELECT DISTINCT ON ("${personColumn}")
               "${personColumn}" AS k, "birthYear"
             FROM "RankingEntry"
             WHERE "${personColumn}" IS NOT NULL AND "birthYear" IS NOT NULL
             ORDER BY "${personColumn}"
           ),
           scored AS (
             SELECT
               a."subjectKey",
               b."birthYear" AS birth_year,
               round((100.0 * cume_dist() OVER (PARTITION BY b."birthYear" ORDER BY a."rating"))::numeric, 1)::float8 AS pct,
               (count(*) OVER (PARTITION BY b."birthYear"))::int AS n
             FROM asof a
             JOIN by_map b ON b.k = a."subjectKey"
             WHERE a."rating" > 0
           ),
           latest AS (
             SELECT DISTINCT ON ("subjectKey") "subjectKey", "percentile"
             FROM "PercentileSnapshot"
             WHERE "type" = $1::"RatingListType" AND "observedAt" < $3
             ORDER BY "subjectKey", "observedAt" DESC
           )
           INSERT INTO "PercentileSnapshot"
             ("id", "type", "subjectKey", "birthYear", "percentile", "cohortSize", "observedAt")
           SELECT
             'c' || substr(md5(random()::text || clock_timestamp()::text), 1, 24),
             $1::"RatingListType",
             s."subjectKey",
             s.birth_year,
             s.pct,
             s.n,
             $2
           FROM scored s
           LEFT JOIN latest l ON l."subjectKey" = s."subjectKey"
           WHERE s.n >= ${MIN_COHORT_SIZE}
             AND l."percentile" IS DISTINCT FROM s.pct
           ON CONFLICT ("type", "subjectKey", "observedAt") DO NOTHING`,
          [type, point.as_of, point.month_start],
        ).catch(async (error) => {
          if (options.recompute) await client.query("ROLLBACK").catch(() => {});
          throw error;
        });
        if (options.recompute) await client.query("COMMIT");

        result.monthsEvaluated++;
        result.inserted += res.rowCount ?? 0;
        log(
          `[Percentile Backfill] ${type} ${point.month_start
            .toISOString()
            .slice(0, 7)}: ${res.rowCount ?? 0} row(s).`,
        );
      }
    }

    log(
      `[Percentile Backfill] Done: evaluated=${result.monthsEvaluated} ` +
        `skipped=${result.monthsSkipped} inserted=${result.inserted}`,
    );
    return result;
  } finally {
    await client.end().catch(() => {});
  }
}
