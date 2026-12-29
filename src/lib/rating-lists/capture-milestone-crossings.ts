import { Client } from "pg";
import type { RatingListType } from "@/generated/prisma/client";
import { MILESTONE_THRESHOLDS } from "@/lib/rankings/milestones";
import {
  SUBJECT_COLUMN,
  analyzeCaptureSources,
  parseValidityPeriodToDate,
} from "./capture-rating-history";

/**
 * Forward-only capture of MILESTONE CROSSINGS — the FIRST time a subject's
 * imported rating reached each threshold (1200…2200). Third sibling of
 * capture-rating-history.ts / capture-percentile-snapshots.ts: same raw-pg
 * single INSERT…SELECT shape, same subject identity (pkz / fideId via
 * SUBJECT_COLUMN), same best-effort contract (a failure logs but NEVER aborts
 * the import's delete-old-lists swap). NATIONAL → no-op.
 *
 * Detection rules (see docs/plans/rankings-milestone-records.md):
 *   - First crossing only: unique (type, subjectKey, threshold) + ON CONFLICT
 *     DO NOTHING, so dropping below and re-crossing inserts nothing.
 *   - Multi-threshold in one step: 1150 → 1650 inserts 1200/1400/1600 at once
 *     (a join against a VALUES threshold list, not a scalar compare).
 *   - Prefix invariant: because every threshold ≤ the new rating is inserted,
 *     the recorded set is always a contiguous prefix, so we only need the
 *     per-subject max(threshold) already recorded and insert threshold >
 *     coalesce(maxRecorded, 0) — no 6-way anti-join.
 *   - Censoring: a crossing is censored ⇔ it is the subject's first-ever
 *     snapshot of that type (no snapshot strictly before now proves they were
 *     below), so ageAtCrossing is only an upper bound ("≤ X").
 *   - Missing birthYear: the crossing FACT is still recorded (age NULL); the
 *     backfill heal fills the age once a birth year appears in RankingEntry.
 *
 * No monthly grid gate is needed (unlike percentiles): steady-state output is
 * near-zero rows (only genuinely new crossings) and the statement is one
 * bounded pass over the just-imported list's ratingListId index. Nothing
 * streams back into Node (the production box is RAM-constrained).
 */

export interface CaptureMilestoneCrossingsArgs {
  /** The just-completed RatingList whose entries we scan. */
  ratingListId: string;
  type: RatingListType;
  /** Raw source period (DWZ "YYYYWW", FIDE "YYYY-MM") — anchors observedAt. */
  validityPeriod: string | null;
  /** Overrides the timestamp; defaults to `parseValidityPeriodToDate(...)`. */
  observedAt?: Date;
  log?: (line: string) => void;
}

/** `(1200),(1400),…` for the threshold VALUES list — integer constants only. */
function thresholdValues(): string {
  return MILESTONE_THRESHOLDS.map((t) => `(${t})`).join(",");
}

/**
 * The capture INSERT for a rating type, or null for a type without a subject
 * column (NATIONAL). Exported so the SQL shape (DWZ DISTINCT ON vs. FIDE plain,
 * frozen threshold list) can be unit-tested without a live database.
 */
export function buildMilestoneCaptureSql(type: RatingListType): string | null {
  const subjectColumn = SUBJECT_COLUMN[type];
  if (!subjectColumn) return null;

  // DWZ: a person has one RatingListEntry per club — collapse to the ACTIVE
  // membership's row via DISTINCT ON. FIDE: one row per fideId already.
  const candidatesCte =
    type === "DWZ"
      ? `candidates AS (
           SELECT DISTINCT ON (e."${subjectColumn}")
             e."${subjectColumn}" AS "subjectKey",
             e."rating"           AS "rating"
           FROM "RatingListEntry" e
           WHERE e."ratingListId" = $1 AND e."${subjectColumn}" IS NOT NULL
           ORDER BY e."${subjectColumn}", (e."membershipActive" IS TRUE) DESC, e."rating" DESC
         )`
      : `candidates AS (
           SELECT
             e."${subjectColumn}" AS "subjectKey",
             e."rating"           AS "rating"
           FROM "RatingListEntry" e
           WHERE e."ratingListId" = $1 AND e."${subjectColumn}" IS NOT NULL
         )`;

  return `
    WITH ${candidatesCte},
    thresholds(t) AS (VALUES ${thresholdValues()}),
    recorded AS (
      SELECT "subjectKey", max("threshold") AS mt
      FROM "MilestoneCrossing" WHERE "type" = $2::"RatingListType" GROUP BY 1
    ),
    first_seen AS (
      SELECT "subjectKey", min("observedAt") AS fs
      FROM "RatingHistorySnapshot" WHERE "type" = $2::"RatingListType" GROUP BY 1
    ),
    by_map AS (
      SELECT DISTINCT ON ("${subjectColumn}") "${subjectColumn}" AS k, "birthYear"
      FROM "RankingEntry"
      WHERE "${subjectColumn}" IS NOT NULL AND "birthYear" IS NOT NULL
      ORDER BY "${subjectColumn}"
    )
    INSERT INTO "MilestoneCrossing"
      ("id","type","subjectKey","threshold","observedAt","birthYear","ageAtCrossing","censored")
    SELECT
      'c' || substr(md5(random()::text || clock_timestamp()::text), 1, 24),
      $2::"RatingListType",
      c."subjectKey",
      th.t,
      $3::timestamptz,
      b."birthYear",
      CASE WHEN b."birthYear" IS NOT NULL THEN
        round((extract(epoch FROM ($3::timestamptz
          - make_timestamptz(b."birthYear", 7, 1, 0, 0, 0, 'UTC'))) / 31557600.0)::numeric, 1)::float8
      END,
      (f.fs IS NULL OR f.fs >= $3::timestamptz)
    FROM candidates c
    JOIN thresholds th        ON c."rating" >= th.t
    LEFT JOIN recorded r      ON r."subjectKey" = c."subjectKey"
    LEFT JOIN first_seen f    ON f."subjectKey" = c."subjectKey"
    LEFT JOIN by_map b        ON b.k = c."subjectKey"
    WHERE th.t > coalesce(r.mt, 0)
    ON CONFLICT ("type","subjectKey","threshold") DO NOTHING
  `;
}

export async function captureMilestoneCrossings(
  args: CaptureMilestoneCrossingsArgs,
): Promise<{ inserted: number }> {
  const { ratingListId, type, validityPeriod, log } = args;
  const sql = buildMilestoneCaptureSql(type);
  if (!sql) return { inserted: 0 };

  const observedAt =
    args.observedAt ?? parseValidityPeriodToDate(type, validityPeriod);

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  const client = new Client({ connectionString });
  await client.connect();
  const started = Date.now();
  try {
    // RatingHistorySnapshot is in the read-set (first_seen) and the sibling
    // history capture has just grown it — its stats are stale here too.
    await analyzeCaptureSources(
      client,
      ["RatingListEntry", "RatingHistorySnapshot", "MilestoneCrossing"],
      `[Milestones] ${type}:`,
      log,
    );
    const res = await client.query(sql, [ratingListId, type, observedAt]);
    const inserted = res.rowCount ?? 0;
    log?.(
      `[Milestones] ${type}: recorded ${inserted} new crossing(s) in ${
        Date.now() - started
      }ms.`,
    );
    return { inserted };
  } finally {
    await client.end().catch(() => {});
  }
}
