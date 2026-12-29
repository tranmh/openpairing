import { Client } from "pg";
import type { RatingListType } from "@/generated/prisma/client";
import { MILESTONE_THRESHOLDS } from "./milestones";

/**
 * Reconstructs the milestone-crossing history (MilestoneCrossing) from the
 * RatingHistorySnapshot change-log — the recovery/bootstrap tool for whatever
 * rating history already exists before the ongoing capture
 * (capture-milestone-crossings.ts) started writing.
 *
 * Unlike the percentile backfill there is NO month grid: a first crossing is a
 * pure aggregate of the change-log, so it is ONE INSERT per rating type (Node
 * loops only the 4-element type list) plus one heal UPDATE. Everything runs
 * server-side; the snapshot × thresholds expansion is bounded by 6× the
 * per-type change-log (changed-only rows) inside a single hash aggregate,
 * spilling to work_mem/disk if needed. Nothing streams back into Node.
 *
 *   - Idempotent / re-run safe: ON CONFLICT DO UPDATE guarded on "the
 *     recomputed crossing is earlier (or same-day with a different censored
 *     flag)". The full change-log is authoritative for FIRST crossings, so
 *     when older history arrives later (e.g. the Portal64 legacy import) a
 *     re-run corrects stale placeholder rows in place; once the history is
 *     settled a re-run matches every row exactly and updates nothing.
 *     Coexists with the ongoing capture writing rows concurrently — the
 *     capture only ever observes later dates, which the guard rejects.
 *   - Censored ⇔ the first crossing coincides with the subject's first-ever
 *     snapshot of that type.
 *   - Heal pass fills ages for rows captured while the directory lacked a birth
 *     year (also idempotent — only touches birthYear IS NULL rows).
 *
 * Callers must hold the rating-list sync lock (both callers — the admin route
 * and the startup catch-up — do).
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

export interface BackfillMilestonesResult {
  /** Rating types processed. */
  typesEvaluated: number;
  /** Crossing rows inserted or corrected in place. */
  inserted: number;
  /** Rows whose NULL age was healed from the directory. */
  healed: number;
}

/** `(1200),(1400),…` for the threshold VALUES list — integer constants only. */
function thresholdValues(): string {
  return MILESTONE_THRESHOLDS.map((t) => `(${t})`).join(",");
}

export async function backfillMilestoneCrossings(
  log: (line: string) => void = (line) => console.log(line),
): Promise<BackfillMilestonesResult> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  const client = new Client({ connectionString });
  await client.connect();
  const result: BackfillMilestonesResult = {
    typesEvaluated: 0,
    inserted: 0,
    healed: 0,
  };

  try {
    for (const { type, personColumn } of TYPE_SUBJECTS) {
      const insertRes = await client.query(
        `WITH thresholds(t) AS (VALUES ${thresholdValues()}),
         firsts AS (
           SELECT "subjectKey", min("observedAt") AS first_seen
           FROM "RatingHistorySnapshot" WHERE "type" = $1::"RatingListType" GROUP BY 1
         ),
         crossings AS (
           SELECT s."subjectKey", th.t AS threshold, min(s."observedAt") AS crossed_at
           FROM "RatingHistorySnapshot" s JOIN thresholds th ON s."rating" >= th.t
           WHERE s."type" = $1::"RatingListType"
           GROUP BY 1, 2
         ),
         by_map AS (
           SELECT DISTINCT ON ("${personColumn}") "${personColumn}" AS k, "birthYear"
           FROM "RankingEntry"
           WHERE "${personColumn}" IS NOT NULL AND "birthYear" IS NOT NULL
           ORDER BY "${personColumn}"
         )
         INSERT INTO "MilestoneCrossing"
           ("id","type","subjectKey","threshold","observedAt","birthYear","ageAtCrossing","censored")
         SELECT
           'c' || substr(md5(random()::text || clock_timestamp()::text), 1, 24),
           $1::"RatingListType",
           x."subjectKey",
           x.threshold,
           x.crossed_at,
           b."birthYear",
           CASE WHEN b."birthYear" IS NOT NULL THEN
             round((extract(epoch FROM (x.crossed_at
               - make_timestamptz(b."birthYear", 7, 1, 0, 0, 0, 'UTC'))) / 31557600.0)::numeric, 1)::float8
           END,
           (x.crossed_at = f.first_seen)
         FROM crossings x
         JOIN firsts f ON f."subjectKey" = x."subjectKey"
         LEFT JOIN by_map b ON b.k = x."subjectKey"
         ON CONFLICT ("type","subjectKey","threshold") DO UPDATE SET
           "observedAt" = EXCLUDED."observedAt",
           "birthYear" = COALESCE(EXCLUDED."birthYear", "MilestoneCrossing"."birthYear"),
           "ageAtCrossing" = CASE
             WHEN COALESCE(EXCLUDED."birthYear", "MilestoneCrossing"."birthYear") IS NOT NULL THEN
               round((extract(epoch FROM (EXCLUDED."observedAt"
                 - make_timestamptz(COALESCE(EXCLUDED."birthYear", "MilestoneCrossing"."birthYear"), 7, 1, 0, 0, 0, 'UTC'))) / 31557600.0)::numeric, 1)::float8
           END,
           "censored" = EXCLUDED."censored"
         WHERE EXCLUDED."observedAt" < "MilestoneCrossing"."observedAt"
            OR (EXCLUDED."observedAt" = "MilestoneCrossing"."observedAt"
                AND EXCLUDED."censored" IS DISTINCT FROM "MilestoneCrossing"."censored")`,
        [type],
      );

      const healRes = await client.query(
        `WITH by_map AS (
           SELECT DISTINCT ON ("${personColumn}") "${personColumn}" AS k, "birthYear"
           FROM "RankingEntry"
           WHERE "${personColumn}" IS NOT NULL AND "birthYear" IS NOT NULL
           ORDER BY "${personColumn}"
         )
         UPDATE "MilestoneCrossing" m
         SET "birthYear" = b."birthYear",
             "ageAtCrossing" = round((extract(epoch FROM (m."observedAt"
               - make_timestamptz(b."birthYear", 7, 1, 0, 0, 0, 'UTC'))) / 31557600.0)::numeric, 1)::float8
         FROM by_map b
         WHERE m."type" = $1::"RatingListType"
           AND m."birthYear" IS NULL
           AND b.k = m."subjectKey"`,
        [type],
      );

      result.typesEvaluated++;
      result.inserted += insertRes.rowCount ?? 0;
      result.healed += healRes.rowCount ?? 0;
      log(
        `[Milestone Backfill] ${type}: inserted=${insertRes.rowCount ?? 0} healed=${
          healRes.rowCount ?? 0
        }`,
      );
    }

    log(
      `[Milestone Backfill] Done: types=${result.typesEvaluated} ` +
        `inserted=${result.inserted} healed=${result.healed}`,
    );
    return result;
  } finally {
    await client.end().catch(() => {});
  }
}
