-- Dedupe RatingList rows (user report: four indistinguishable "FIDE Blitz"
-- entries in the update-ratings dropdown).
--
-- Cause: imports whose validityPeriod could not be sniffed fell into an
-- unconditional CREATE with no cleanup, so every such upload appended one
-- more list. Going forward, upsertRatingList keeps only the newest
-- null-period list per FIDE type (src/lib/rating-lists/import-list.ts); this
-- migration cleans up what already accumulated.
--
-- Deliberately NO unique index on (type, validityPeriod): the import's
-- atomic-swap replace intentionally holds two rows with the same key while
-- the new row is being populated (old stays visible until the new one is);
-- a unique index would break that window. Uniqueness is a code-level
-- invariant of upsertRatingList / syncFideRatingList.
--
-- Impact: deletes only duplicate/stale RatingList rows and (via FK cascade)
-- their RatingListEntry rows. Keeps, per group, the newest complete row —
-- preferring rows with entries over empty ghosts. Row-level locks only;
-- rollback = re-import the affected lists.

-- 1. Non-null periods: keep the newest complete row per (type, validityPeriod).
DELETE FROM "RatingList" a
USING "RatingList" b
WHERE a."type" = b."type"
  AND a."validityPeriod" = b."validityPeriod"
  AND a."validityPeriod" IS NOT NULL
  AND a."id" <> b."id"
  AND (
    (a."playerCount" = 0 AND b."playerCount" > 0)
    OR (
      (a."playerCount" = 0) = (b."playerCount" = 0)
      AND (a."importedAt", a."id") < (b."importedAt", b."id")
    )
  );

-- 2. Null periods, FIDE/DWZ types: keep the newest complete row per type.
--    NATIONAL accumulates by design (several custom lists side by side).
DELETE FROM "RatingList" a
USING "RatingList" b
WHERE a."type" = b."type"
  AND a."validityPeriod" IS NULL
  AND b."validityPeriod" IS NULL
  AND a."type" <> 'NATIONAL'
  AND a."id" <> b."id"
  AND (
    (a."playerCount" = 0 AND b."playerCount" > 0)
    OR (
      (a."playerCount" = 0) = (b."playerCount" = 0)
      AND (a."importedAt", a."id") < (b."importedAt", b."id")
    )
  );
