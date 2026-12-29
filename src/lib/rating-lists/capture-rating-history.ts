import { Client } from "pg";
import type { RatingListType } from "@/generated/prisma/client";

/**
 * Forward-only rating-history capture.
 *
 * Each DWZ / FIDE import OVERWRITES the previous list (dwz-zip-import.ts and
 * fide-sync.ts delete the old RatingList rows), so the live entries can never
 * tell us how a rating moved over time. This module writes ONE row into
 * RatingHistorySnapshot per subject — but only when its rating or DWZ index
 * changed vs. the subject's most recent snapshot — turning a stream of
 * overwriting imports into a durable "Karriere-DWZ-Verlauf". A DWZ rating
 * change at an UNCHANGED index is a DSB-side recomputation and corrects the
 * latest snapshot in place instead (see captureRatingHistory).
 *
 * Performance (the production box is RAM-constrained — the FIDE sync already
 * neared the container heap limit at ~500k rows, see bulk-insert.ts):
 *   - The whole capture is a SINGLE server-side INSERT ... SELECT. No rows are
 *     streamed back into the Node process, so app-heap cost is ~0.
 *   - No new index is added to the ~100k/~500k-row RatingListEntry table (that
 *     would slow every COPY batch of the import). We reuse its existing pkz /
 *     fideId indexes.
 *   - We compare against a "latest snapshot per subject" CTE (one pass over the
 *     slowly-growing snapshot table) rather than a correlated per-row lookup, so
 *     Postgres can hash/merge-join instead of doing 100k-500k index seeks.
 *   - Cost is one bounded sort, capped by work_mem (spills to disk if needed).
 */

// The subject identity per rating type — the LIFETIME person id, never the
// per-club nationalId (which would double-count multi-club players). Hardcoded
// allowlist: the value is interpolated into SQL, so it must never come from input.
// Shared with capture-percentile-snapshots.ts, which uses the same identity rule.
export const SUBJECT_COLUMN: Record<RatingListType, "pkz" | "fideId" | null> = {
  DWZ: "pkz",
  FIDE_STANDARD: "fideId",
  FIDE_RAPID: "fideId",
  FIDE_BLITZ: "fideId",
  NATIONAL: null,
};

/**
 * Refresh planner statistics for the tables a capture statement reads.
 *
 * The import that triggers a capture has just bulk-inserted ~100k rows under a
 * brand-new ratingListId, and the first capture of a type fills a previously
 * empty snapshot table — so autoanalyze has usually not caught up when the big
 * INSERT…SELECT plans. With stale stats Postgres estimated ~1 candidate row
 * and chose a nested-loop plan that re-scanned the snapshot index once per
 * inserted row: 40+ min on prod for a statement that runs in seconds with
 * fresh stats. Best-effort — stale stats make the capture slow, not wrong, so
 * a failed ANALYZE must never lose the capture itself.
 */
export async function analyzeCaptureSources(
  client: Client,
  tables: string[],
  logPrefix: string,
  log?: (line: string) => void,
): Promise<void> {
  const started = Date.now();
  try {
    await client.query(`ANALYZE ${tables.map((t) => `"${t}"`).join(", ")}`);
    log?.(
      `${logPrefix} ANALYZE ${tables.join(", ")} in ${Date.now() - started}ms.`,
    );
  } catch (err) {
    log?.(
      `${logPrefix} ANALYZE failed (continuing with stale stats): ${String(err)}`,
    );
  }
}

export interface CaptureRatingHistoryArgs {
  /** The just-completed RatingList whose entries we snapshot. */
  ratingListId: string;
  type: RatingListType;
  /** Raw source period (DWZ "YYYYWW", FIDE "YYYY-MM") — stored for the label. */
  validityPeriod: string | null;
  /** Overrides the timestamp; defaults to `parseValidityPeriodToDate(...)`. */
  observedAt?: Date;
  log?: (line: string) => void;
}

/**
 * Normalize a source validity period into a sortable timestamp so snapshots
 * order chronologically across the heterogeneous DWZ ("YYYYWW") and FIDE
 * ("YYYY-MM") formats. Falls back to `now()` for null / malformed / mismatched
 * input so a snapshot is never silently dropped.
 */
export function parseValidityPeriodToDate(
  type: RatingListType,
  validityPeriod: string | null | undefined,
): Date {
  if (validityPeriod) {
    if (type === "DWZ") {
      const m = /^(\d{4})(\d{2})$/.exec(validityPeriod);
      if (m) {
        const year = Number(m[1]);
        const week = Number(m[2]);
        if (week >= 1 && week <= 53) {
          const d = isoWeekMonday(year, week);
          if (d) return d;
        }
      }
    } else {
      // FIDE_STANDARD | FIDE_RAPID | FIDE_BLITZ | NATIONAL → "YYYY-MM"
      const m = /^(\d{4})-(\d{2})$/.exec(validityPeriod);
      if (m) {
        const year = Number(m[1]);
        const month = Number(m[2]);
        if (month >= 1 && month <= 12) {
          return new Date(Date.UTC(year, month - 1, 1));
        }
      }
    }
  }
  return new Date();
}

/** Monday (UTC) of the given ISO week, or null if the week doesn't exist. */
function isoWeekMonday(year: number, week: number): Date | null {
  // ISO 8601: week 1 is the week containing January 4th.
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Dow = jan4.getUTCDay() || 7; // 1 (Mon) … 7 (Sun)
  const week1Monday = new Date(jan4);
  week1Monday.setUTCDate(jan4.getUTCDate() - (jan4Dow - 1));
  const monday = new Date(week1Monday);
  monday.setUTCDate(week1Monday.getUTCDate() + (week - 1) * 7);
  // Reject a week that overflowed into the next ISO year (e.g. week 53 in a
  // 52-week year) — its Monday lands in the following year.
  const isoYearOfMonday = isoWeekYear(monday);
  if (isoYearOfMonday !== year) return null;
  return monday;
}

/** The ISO-week-numbering year for a date (differs from the calendar year at edges). */
function isoWeekYear(d: Date): number {
  const thursday = new Date(d);
  // The ISO year is the calendar year of the Thursday of that week.
  thursday.setUTCDate(d.getUTCDate() + (4 - (d.getUTCDay() || 7)));
  return thursday.getUTCFullYear();
}

/**
 * Capture changed subjects from the just-imported list into RatingHistorySnapshot.
 * Returns the number of rows inserted plus the number corrected in place.
 * NATIONAL and any type without a subject column are a no-op. Callers should
 * treat this as best-effort (log, don't fail the import) — the delete-old-lists
 * swap must still succeed.
 *
 * DWZ correction semantics: the DSB export is computed in real time and
 * tournaments are evaluated in submission order, so the SAME evaluation index
 * can reappear with a different DWZ (a recomputation, not a new evaluation —
 * a new evaluation always moves the index). When the latest snapshot carries
 * the same dwzIndex but a different rating, we therefore UPDATE that snapshot
 * in place (keeping its observedAt = the index's first sighting) and stamp
 * correctedAt instead of appending a phantom second evaluation. FIDE types
 * have no index (dwzIndex null) and never take this path — every FIDE rating
 * change is a genuine new monthly observation.
 */
export async function captureRatingHistory(
  args: CaptureRatingHistoryArgs,
): Promise<{ inserted: number; corrected: number }> {
  const { ratingListId, type, validityPeriod, log } = args;
  const subjectColumn = SUBJECT_COLUMN[type];
  if (!subjectColumn) return { inserted: 0, corrected: 0 };

  const observedAt = args.observedAt ?? parseValidityPeriodToDate(type, validityPeriod);

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  // DWZ: a person has one RatingListEntry row per club, so collapse to the
  // ACTIVE membership's row via DISTINCT ON. FIDE: one row per fideId already,
  // so skip the DISTINCT ON (and its sort) entirely.
  const candidatesCte =
    type === "DWZ"
      ? `candidates AS (
           SELECT DISTINCT ON (e."${subjectColumn}")
             e."${subjectColumn}" AS "subjectKey",
             e."rating"           AS "rating",
             e."dwzIndex"         AS "dwzIndex"
           FROM "RatingListEntry" e
           WHERE e."ratingListId" = $1 AND e."${subjectColumn}" IS NOT NULL
           ORDER BY e."${subjectColumn}", (e."membershipActive" IS TRUE) DESC, e."rating" DESC
         )`
      : `candidates AS (
           SELECT
             e."${subjectColumn}" AS "subjectKey",
             e."rating"           AS "rating",
             e."dwzIndex"         AS "dwzIndex"
           FROM "RatingListEntry" e
           WHERE e."ratingListId" = $1 AND e."${subjectColumn}" IS NOT NULL
         )`;

  const sql = `
    WITH ${candidatesCte},
    latest AS (
      SELECT DISTINCT ON ("subjectKey")
        "id", "subjectKey", "rating", "dwzIndex"
      FROM "RatingHistorySnapshot"
      WHERE "type" = $2::"RatingListType"
      ORDER BY "subjectKey", "observedAt" DESC
    ),
    corrected AS (
      UPDATE "RatingHistorySnapshot" s
      SET "rating" = c."rating", "correctedAt" = $4
      FROM latest l
      JOIN candidates c ON c."subjectKey" = l."subjectKey"
      WHERE s."id" = l."id"
        AND c."dwzIndex" IS NOT NULL
        AND l."dwzIndex" = c."dwzIndex"
        AND l."rating" IS DISTINCT FROM c."rating"
      RETURNING 1
    ),
    inserted AS (
      INSERT INTO "RatingHistorySnapshot"
        ("id", "type", "subjectKey", "rating", "dwzIndex", "validityPeriod", "observedAt")
      SELECT
        'c' || substr(md5(random()::text || clock_timestamp()::text), 1, 24),
        $2::"RatingListType",
        c."subjectKey",
        c."rating",
        c."dwzIndex",
        $3,
        $4
      FROM candidates c
      LEFT JOIN latest l ON l."subjectKey" = c."subjectKey"
      WHERE (l."rating"   IS DISTINCT FROM c."rating"
          OR l."dwzIndex" IS DISTINCT FROM c."dwzIndex")
        AND NOT (c."dwzIndex" IS NOT NULL
             AND l."dwzIndex" IS NOT DISTINCT FROM c."dwzIndex"
             AND l."rating" IS DISTINCT FROM c."rating")
      ON CONFLICT ("type", "subjectKey", "observedAt") DO UPDATE
        SET "rating" = EXCLUDED."rating", "dwzIndex" = EXCLUDED."dwzIndex",
            "correctedAt" = NULL
      RETURNING 1
    )
    SELECT
      (SELECT count(*)::int FROM corrected) AS corrected,
      (SELECT count(*)::int FROM inserted)  AS inserted
  `;
  // The "corrected" CTE handles the DWZ same-index recomputation (see the
  // function doc); its rows are excluded from the insert branch by the NOT
  // clause (IS NOT DISTINCT FROM so a missing `latest` row — NULL — still
  // inserts). The two branches are mutually exclusive per subject, so the
  // statement never touches one row twice.
  //
  // ON CONFLICT DO UPDATE, not DO NOTHING: observedAt is week-keyed, and the
  // daily content-hash sync can import several times within one validity week.
  // A same-week change must converge the week's snapshot to the latest value
  // instead of freezing on the first one. A conflict here always means the
  // dwzIndex moved within the week (a same-index rating change takes the
  // corrected branch), i.e. the row now represents a NEW evaluation — so any
  // earlier correctedAt stamp no longer applies and is cleared. (FIDE imports
  // once per month, so the conflict never fires there.)

  const client = new Client({ connectionString });
  await client.connect();
  const started = Date.now();
  try {
    await analyzeCaptureSources(
      client,
      ["RatingListEntry", "RatingHistorySnapshot"],
      `[Rating History] ${type}:`,
      log,
    );
    const res = await client.query(sql, [
      ratingListId,
      type,
      validityPeriod,
      observedAt,
    ]);
    const inserted = Number(res.rows[0]?.inserted ?? 0);
    const corrected = Number(res.rows[0]?.corrected ?? 0);
    log?.(
      `[Rating History] ${type}: captured ${inserted} changed snapshot(s), ` +
        `corrected ${corrected} same-index snapshot(s) in place in ${
          Date.now() - started
        }ms.`,
    );
    return { inserted, corrected };
  } finally {
    await client.end().catch(() => {});
  }
}
