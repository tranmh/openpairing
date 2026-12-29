-- Forward-only rating change-log. NEW empty table only — no existing table, row,
-- or column is touched, so nothing is at risk. CREATE TABLE / CREATE INDEX take
-- ACCESS EXCLUSIVE only on the brand-new relation (sub-millisecond, no contention
-- with the live rating-list tables). Rollback = DROP TABLE in a follow-up.
--
-- Populated by src/lib/rating-lists/capture-rating-history.ts on each DWZ/FIDE
-- import: one row per subject only when its rating or DWZ index changed vs. the
-- previous snapshot. Independent of RatingList (no FK) so it SURVIVES the
-- delete-old-lists step that each import runs.
CREATE TABLE "RatingHistorySnapshot" (
    "id"             TEXT NOT NULL,
    "type"           "RatingListType" NOT NULL,
    "subjectKey"     TEXT NOT NULL,
    "rating"         INTEGER NOT NULL,
    "dwzIndex"       INTEGER,
    "validityPeriod" TEXT,
    "observedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RatingHistorySnapshot_pkey" PRIMARY KEY ("id")
);

-- Dedup guard: a re-run of the same import (same period) must not duplicate a
-- subject's point. Also serves the "load one subject's series ordered by
-- observedAt" query, so no separate non-unique index is needed.
CREATE UNIQUE INDEX "RatingHistorySnapshot_type_subjectKey_observedAt_key"
    ON "RatingHistorySnapshot" ("type", "subjectKey", "observedAt");
