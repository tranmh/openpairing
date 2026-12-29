-- Talent Index (age-adjusted rating) on the materialized ranking directory.
-- RankingEntry is a derived artifact rebuilt wholesale on every rating-list
-- sync (src/lib/rankings/refresh-rankings.ts), so these columns start NULL and
-- are populated by the next refresh — no backfill here.
--
-- ADD COLUMN (nullable, no default) is metadata-only in PG11+ (instant even on
-- the ~826k-row prod table). The two CREATE INDEX statements take a brief SHARE
-- lock; on prod-sized data a few seconds. If read-availability during the build
-- is a concern, run them CONCURRENTLY out-of-band instead of via this migration.

ALTER TABLE "RankingEntry" ADD COLUMN "dwzAgeAdjusted" INTEGER;
ALTER TABLE "RankingEntry" ADD COLUMN "fideStdAgeAdjusted" INTEGER;
ALTER TABLE "RankingEntry" ADD COLUMN "dwzAgeAdjustedPercentile" DOUBLE PRECISION;
ALTER TABLE "RankingEntry" ADD COLUMN "fideStdAgeAdjustedPercentile" DOUBLE PRECISION;

CREATE INDEX "RankingEntry_active_dwzAgeAdjusted_idx"
  ON "RankingEntry" ("active", "dwzAgeAdjusted" DESC);
CREATE INDEX "RankingEntry_active_fideStdAgeAdjusted_idx"
  ON "RankingEntry" ("active", "fideStdAgeAdjusted" DESC);
