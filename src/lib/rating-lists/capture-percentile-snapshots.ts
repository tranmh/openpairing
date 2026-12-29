import { Client } from "pg";
import type { RatingListType } from "@/generated/prisma/client";
import { MIN_COHORT_SIZE } from "@/lib/rankings/percentile";
import {
  SUBJECT_COLUMN,
  analyzeCaptureSources,
  parseValidityPeriodToDate,
} from "./capture-rating-history";

/**
 * Forward-only capture of BIRTH-YEAR (Jahrgang) percentiles, the sibling of
 * capture-rating-history.ts — same raw-pg single INSERT…SELECT shape, same
 * subject identity (pkz / fideId), same best-effort contract (a failure must
 * never abort the import that triggered it).
 *
 * Cohort: all active players of the just-imported list sharing the exact birth
 * year — immutable at compute time, so a stored point never goes stale as the
 * player ages across brackets (the current-bracket percentiles on RankingEntry
 * are the mutable counterpart, rebuilt on every refresh).
 *
 * Volume control (DWZ imports can land daily, the table would grow forever):
 *   - MONTHLY GRID: if any snapshot of this type already lies in observedAt's
 *     calendar month, the whole capture is skipped — ≤ 12 evaluations per type
 *     per year in steady state.
 *   - CHANGED-ONLY: within an evaluated month, a subject is written only when
 *     its rounded percentile differs from its latest stored one (the 1-decimal
 *     rounding doubles as the epsilon).
 *   - MIN_COHORT_SIZE: tiny Jahrgang cohorts are skipped entirely — a "Top 1%"
 *     among a dozen players would be noise, not signal.
 *
 * Performance mirrors capture-rating-history: everything runs server-side in
 * one statement over the just-imported list's existing ratingListId index; no
 * rows stream into Node, no new index lands on RatingListEntry.
 */

export interface CapturePercentileSnapshotsArgs {
  /** The just-completed RatingList whose entries define the cohorts. */
  ratingListId: string;
  type: RatingListType;
  /** Raw source period (DWZ "YYYYWW", FIDE "YYYY-MM"). */
  validityPeriod: string | null;
  /** Overrides the timestamp; defaults to `parseValidityPeriodToDate(...)`. */
  observedAt?: Date;
  log?: (line: string) => void;
}

export async function capturePercentileSnapshots(
  args: CapturePercentileSnapshotsArgs,
): Promise<{ inserted: number; skipped: boolean }> {
  const { ratingListId, type, validityPeriod, log } = args;
  const subjectColumn = SUBJECT_COLUMN[type];
  if (!subjectColumn) return { inserted: 0, skipped: true };

  const observedAt =
    args.observedAt ?? parseValidityPeriodToDate(type, validityPeriod);

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  // DWZ: collapse the person's per-club rows to the ACTIVE membership's row
  // (same rule as capture-rating-history / refresh-rankings). FIDE: one row
  // per fideId already. `active` mirrors the ranking directory: only an
  // explicit passive/inactive marker excludes a player from the cohort.
  const candidatesCte =
    type === "DWZ"
      ? `candidates AS (
           SELECT DISTINCT ON (e."${subjectColumn}")
             e."${subjectColumn}"                              AS "subjectKey",
             NULLIF(e."rating", 0)                             AS rating,
             (substring(e."birthDate" from '^[0-9]{4}'))::int  AS birth_year,
             (e."membershipActive" IS NOT FALSE)               AS active
           FROM "RatingListEntry" e
           WHERE e."ratingListId" = $1 AND e."${subjectColumn}" IS NOT NULL
           ORDER BY e."${subjectColumn}", (e."membershipActive" IS TRUE) DESC, e."rating" DESC
         )`
      : `candidates AS (
           SELECT
             e."${subjectColumn}"                              AS "subjectKey",
             NULLIF(e."rating", 0)                             AS rating,
             (substring(e."birthDate" from '^[0-9]{4}'))::int  AS birth_year,
             (e."membershipActive" IS NOT FALSE)               AS active
           FROM "RatingListEntry" e
           WHERE e."ratingListId" = $1 AND e."${subjectColumn}" IS NOT NULL
         )`;

  const sql = `
    WITH ${candidatesCte},
    scored AS (
      SELECT
        "subjectKey",
        birth_year,
        round((100.0 * cume_dist() OVER (PARTITION BY birth_year ORDER BY rating))::numeric, 1)::float8 AS pct,
        (count(*) OVER (PARTITION BY birth_year))::int AS n
      FROM candidates
      WHERE active AND birth_year IS NOT NULL AND rating IS NOT NULL
    ),
    latest AS (
      SELECT DISTINCT ON ("subjectKey")
        "subjectKey", "percentile"
      FROM "PercentileSnapshot"
      WHERE "type" = $2::"RatingListType"
      ORDER BY "subjectKey", "observedAt" DESC
    )
    INSERT INTO "PercentileSnapshot"
      ("id", "type", "subjectKey", "birthYear", "percentile", "cohortSize", "observedAt")
    SELECT
      'c' || substr(md5(random()::text || clock_timestamp()::text), 1, 24),
      $2::"RatingListType",
      s."subjectKey",
      s.birth_year,
      s.pct,
      s.n,
      $3
    FROM scored s
    LEFT JOIN latest l ON l."subjectKey" = s."subjectKey"
    WHERE s.n >= ${MIN_COHORT_SIZE}
      AND l."percentile" IS DISTINCT FROM s.pct
    ON CONFLICT ("type", "subjectKey", "observedAt") DO NOTHING
  `;

  const client = new Client({ connectionString });
  await client.connect();
  const started = Date.now();
  try {
    // Monthly grid gate — one indexed existence probe.
    const gate = await client.query(
      `SELECT 1
       FROM "PercentileSnapshot"
       WHERE "type" = $1::"RatingListType"
         AND "observedAt" >= date_trunc('month', $2::timestamptz)
         AND "observedAt" <  date_trunc('month', $2::timestamptz) + interval '1 month'
       LIMIT 1`,
      [type, observedAt],
    );
    if ((gate.rowCount ?? 0) > 0) {
      log?.(
        `[Percentiles] ${type}: month already captured, skipping (monthly grid).`,
      );
      return { inserted: 0, skipped: true };
    }

    // After the gate (skipped months must not pay for it), before the big
    // INSERT plans against the just-imported list.
    await analyzeCaptureSources(
      client,
      ["RatingListEntry", "PercentileSnapshot"],
      `[Percentiles] ${type}:`,
      log,
    );

    const res = await client.query(sql, [ratingListId, type, observedAt]);
    const inserted = res.rowCount ?? 0;
    log?.(
      `[Percentiles] ${type}: captured ${inserted} changed percentile(s) in ${
        Date.now() - started
      }ms.`,
    );
    return { inserted, skipped: false };
  } finally {
    await client.end().catch(() => {});
  }
}
