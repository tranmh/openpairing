import type { Client } from "pg";

/**
 * One-time cleanup of DWZ same-index duplicate snapshots (run via
 * scripts/dedupe-dwz-index-snapshots.ts).
 *
 * Background: the DSB Wertungsportal export is computed in real time and
 * tournaments are evaluated in submission order, so the SAME evaluation index
 * can reappear in a later weekly list with a different DWZ — a recomputation
 * of that evaluation, not a new one. Before captureRatingHistory learned to
 * correct such rows in place (see its "corrected" branch), every recomputation
 * appended a second snapshot with the same dwzIndex, which player pages then
 * rendered as two evaluations (~3,200 affected players on prod, 2026-08).
 *
 * Cleanup semantics — per (subjectKey, dwzIndex) group, mirroring what the
 * capture's correction branch would have produced:
 *   - keep the OLDEST row (the index's first sighting; its observedAt and
 *     validityPeriod stay),
 *   - set its rating to the NEWEST row's rating and stamp correctedAt with the
 *     newest row's observedAt (skipped if the rating ends up unchanged),
 *   - delete the other rows of the group.
 *
 * Scope: nu-era groups only — every row in the group has a validityPeriod
 * (weekly Wertungsportal imports). Legacy Portal64 snapshots (validityPeriod
 * null) are historical per-tournament evaluations, not list diffs; a
 * same-index pair there may be two real evaluations, so they are left alone.
 *
 * Idempotent: after a run no group matches the HAVING clause anymore.
 */

/**
 * Shared CTE prefix: duplicate groups + rows ranked oldest-first. $1 is a
 * subjectKey LIKE pattern — '%' in production use; tests narrow it to their
 * own run prefix so they never collapse unrelated rows on a shared dev DB.
 */
const RANKED_CTE = `
  groups AS (
    SELECT "subjectKey", "dwzIndex"
    FROM "RatingHistorySnapshot"
    WHERE "type" = 'DWZ' AND "dwzIndex" IS NOT NULL AND "subjectKey" LIKE $1
    GROUP BY 1, 2
    HAVING COUNT(*) > 1 AND bool_and("validityPeriod" IS NOT NULL)
  ),
  ranked AS (
    SELECT s."id", s."subjectKey", s."dwzIndex", s."rating", s."observedAt",
           row_number() OVER w_asc                 AS rn,
           first_value(s."rating")     OVER w_desc AS "latestRating",
           first_value(s."observedAt") OVER w_desc AS "latestObserved"
    FROM "RatingHistorySnapshot" s
    JOIN groups g
      ON g."subjectKey" = s."subjectKey" AND g."dwzIndex" = s."dwzIndex"
    WHERE s."type" = 'DWZ'
    WINDOW
      w_asc  AS (PARTITION BY s."subjectKey", s."dwzIndex" ORDER BY s."observedAt" ASC),
      w_desc AS (PARTITION BY s."subjectKey", s."dwzIndex" ORDER BY s."observedAt" DESC)
  )
`;

export interface DedupePreviewRow {
  subjectKey: string;
  dwzIndex: number;
  rows: number;
  firstRating: number;
  latestRating: number;
  spread: number;
}

export interface DedupePreview {
  groups: number;
  rowsToDelete: number;
  keepersToCorrect: number;
  /** Largest-spread groups, for eyeballing before --apply. */
  sample: DedupePreviewRow[];
}

/** Read-only preview of what {@link dedupeDwzIndexSnapshots} would change. */
export async function previewDwzIndexDedupe(
  client: Client,
  opts: { sampleSize?: number; subjectKeyLike?: string } = {},
): Promise<DedupePreview> {
  const { sampleSize = 10, subjectKeyLike = "%" } = opts;
  const totals = await client.query(
    `
    WITH ${RANKED_CTE}
    SELECT
      (SELECT count(*) FROM groups)::int                            AS groups,
      count(*) FILTER (WHERE rn > 1)::int                           AS "rowsToDelete",
      count(*) FILTER
        (WHERE rn = 1 AND "rating" IS DISTINCT FROM "latestRating")::int
                                                                    AS "keepersToCorrect"
    FROM ranked
    `,
    [subjectKeyLike],
  );
  const sample = await client.query(
    `
    WITH ${RANKED_CTE}
    SELECT "subjectKey"                     AS "subjectKey",
           "dwzIndex"                       AS "dwzIndex",
           count(*)::int                    AS "rows",
           min("rating") FILTER (WHERE rn = 1)::int AS "firstRating",
           max("latestRating")::int         AS "latestRating",
           (max("rating") - min("rating"))::int     AS spread
    FROM ranked
    GROUP BY "subjectKey", "dwzIndex"
    ORDER BY max("rating") - min("rating") DESC
    LIMIT $2
    `,
    [subjectKeyLike, sampleSize],
  );
  const t = totals.rows[0];
  return {
    groups: t.groups,
    rowsToDelete: t.rowsToDelete,
    keepersToCorrect: t.keepersToCorrect,
    sample: sample.rows,
  };
}

export interface DedupeResult {
  groups: number;
  corrected: number;
  deleted: number;
}

/**
 * Collapse each duplicate group to its oldest row carrying the newest rating.
 * Single statement — atomic without an explicit transaction; callers may still
 * wrap it in one to combine with other work.
 */
export async function dedupeDwzIndexSnapshots(
  client: Client,
  opts: { subjectKeyLike?: string } = {},
): Promise<DedupeResult> {
  const res = await client.query(
    `
    WITH ${RANKED_CTE},
    fixed AS (
      UPDATE "RatingHistorySnapshot" s
      SET "rating" = r."latestRating", "correctedAt" = r."latestObserved"
      FROM ranked r
      WHERE s."id" = r."id"
        AND r.rn = 1
        AND s."rating" IS DISTINCT FROM r."latestRating"
      RETURNING 1
    ),
    removed AS (
      DELETE FROM "RatingHistorySnapshot" s
      USING ranked r
      WHERE s."id" = r."id" AND r.rn > 1
      RETURNING 1
    )
    SELECT
      (SELECT count(*) FROM groups)::int  AS groups,
      (SELECT count(*) FROM fixed)::int   AS corrected,
      (SELECT count(*) FROM removed)::int AS deleted
    `,
    [opts.subjectKeyLike ?? "%"],
  );
  return res.rows[0];
}
