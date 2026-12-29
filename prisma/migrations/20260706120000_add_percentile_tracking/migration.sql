-- Percentile tracking for the ranking directory (talent detection).
--
-- Impact ritual:
--   Survives: every existing row and column of RankingEntry untouched; no
--             other table touched.
--   Changes:  8 new NULLABLE, no-default Float columns on RankingEntry
--             (metadata-only ALTER on PG16 — no table rewrite; values are
--             filled by the next ranking rebuild, not here), 4 new partial-sort
--             indexes for the talent-finder ordering, 1 brand-new table.
--   Locks:    ALTER TABLE ADD COLUMN takes ACCESS EXCLUSIVE for sub-second
--             (catalog-only). Each CREATE INDEX on the ~826k-row RankingEntry
--             takes SHARE for a few seconds; migrations never run concurrently
--             with imports/rebuilds. New-table DDL is uncontended.
--   Rollback: forward-fix only (DROP COLUMN / DROP INDEX / DROP TABLE).
--
-- Current-bracket percentiles (badge/column) live on RankingEntry; the
-- birth-year (Jahrgang) percentile history feeding the profile chart and the
-- 12-month talent deltas lives in PercentileSnapshot. See
-- docs/plans/player-percentiles-over-time.md.

ALTER TABLE "RankingEntry"
  ADD COLUMN "dwzPercentile" DOUBLE PRECISION,
  ADD COLUMN "fideStdPercentile" DOUBLE PRECISION,
  ADD COLUMN "fideRapidPercentile" DOUBLE PRECISION,
  ADD COLUMN "fideBlitzPercentile" DOUBLE PRECISION,
  ADD COLUMN "dwzPercentileDelta12m" DOUBLE PRECISION,
  ADD COLUMN "fideStdPercentileDelta12m" DOUBLE PRECISION,
  ADD COLUMN "fideRapidPercentileDelta12m" DOUBLE PRECISION,
  ADD COLUMN "fideBlitzPercentileDelta12m" DOUBLE PRECISION;

CREATE INDEX "RankingEntry_active_dwzPercentileDelta12m_idx"
  ON "RankingEntry"("active", "dwzPercentileDelta12m" DESC);

CREATE INDEX "RankingEntry_active_fideStdPercentileDelta12m_idx"
  ON "RankingEntry"("active", "fideStdPercentileDelta12m" DESC);

CREATE INDEX "RankingEntry_active_fideRapidPercentileDelta12m_idx"
  ON "RankingEntry"("active", "fideRapidPercentileDelta12m" DESC);

CREATE INDEX "RankingEntry_active_fideBlitzPercentileDelta12m_idx"
  ON "RankingEntry"("active", "fideBlitzPercentileDelta12m" DESC);

CREATE TABLE "PercentileSnapshot" (
    "id"         TEXT NOT NULL,
    "type"       "RatingListType" NOT NULL,
    "subjectKey" TEXT NOT NULL,
    "birthYear"  INTEGER NOT NULL,
    "percentile" DOUBLE PRECISION NOT NULL,
    "cohortSize" INTEGER NOT NULL,
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PercentileSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PercentileSnapshot_type_subjectKey_observedAt_key"
  ON "PercentileSnapshot"("type", "subjectKey", "observedAt");
