-- Milestone Records (Meilenstein-Tempo — Youngest-to-X). One new append-only
-- table plus two person-id indexes on RankingEntry. Additive only: no existing
-- row or column is touched, and — honoring the import hot-path rule — NO index
-- lands on RatingListEntry (the boards join the materialized RankingEntry).
--
-- Locks: CREATE TABLE takes ACCESS EXCLUSIVE on the new (empty) table only,
-- instant. The two CREATE INDEX on RankingEntry take a brief SHARE lock (blocks
-- writes — only the ranking rebuild writes here — not reads). Deploy in the
-- sync-lock window (no ranking rebuild / import running), as with the
-- percentile migration.
--
-- Rollback is safe and lossless-for-old-data (crossings are reconstructable
-- from RatingHistorySnapshot via the backfill):
--   DROP TABLE "MilestoneCrossing";
--   DROP INDEX "RankingEntry_pkz_idx"; DROP INDEX "RankingEntry_fideId_idx";

CREATE TABLE "MilestoneCrossing" (
  "id" TEXT NOT NULL,
  "type" "RatingListType" NOT NULL,
  "subjectKey" TEXT NOT NULL,
  "threshold" INTEGER NOT NULL,
  "observedAt" TIMESTAMP(3) NOT NULL,
  "birthYear" INTEGER,
  "ageAtCrossing" DOUBLE PRECISION,
  "censored" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MilestoneCrossing_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MilestoneCrossing_type_subjectKey_threshold_key"
  ON "MilestoneCrossing"("type", "subjectKey", "threshold");

CREATE INDEX "MilestoneCrossing_type_threshold_censored_ageAtCrossing_idx"
  ON "MilestoneCrossing"("type", "threshold", "censored", "ageAtCrossing");

CREATE INDEX "RankingEntry_pkz_idx" ON "RankingEntry"("pkz");
CREATE INDEX "RankingEntry_fideId_idx" ON "RankingEntry"("fideId");
