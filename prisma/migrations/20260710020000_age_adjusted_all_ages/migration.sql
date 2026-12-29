-- Age-adjusted rating: all-ages redefinition (rating − same-birth-year cohort
-- median) + extension to FIDE Rapid/Blitz, and the index set the new surfaces
-- ride. Additive/idempotent as far as data goes: RankingEntry is a derived
-- artifact fully rebuilt on the next ranking refresh, so the new score columns
-- start NULL and fill then — no backfill here.
--
-- ADD COLUMN (nullable, no default) is metadata-only in PG11+ (instant even on
-- the ~826k-row prod table). The index churn below takes brief SHARE locks; on
-- prod-sized data a few seconds each. If read-availability during the build is
-- a concern, create them CONCURRENTLY out-of-band instead.

-- New score columns (Rapid/Blitz join DWZ + FIDE Standard).
ALTER TABLE "RankingEntry" ADD COLUMN "fideRapidAgeAdjusted" INTEGER;
ALTER TABLE "RankingEntry" ADD COLUMN "fideBlitzAgeAdjusted" INTEGER;

-- The old score-sorted leaderboard is gone — the "Age-adjusted rating" page now
-- ranks by the bracket percentile (age-cohort standing). Swap the score indexes
-- for percentile-sort indexes, and add a birth-year index for the profile
-- "#N for age <year>" rank chip.
DROP INDEX IF EXISTS "RankingEntry_active_dwzAgeAdjusted_idx";
DROP INDEX IF EXISTS "RankingEntry_active_fideStdAgeAdjusted_idx";

CREATE INDEX "RankingEntry_active_dwzPercentile_idx"
  ON "RankingEntry" ("active", "dwzPercentile" DESC);
CREATE INDEX "RankingEntry_active_fideStdPercentile_idx"
  ON "RankingEntry" ("active", "fideStdPercentile" DESC);
CREATE INDEX "RankingEntry_active_fideRapidPercentile_idx"
  ON "RankingEntry" ("active", "fideRapidPercentile" DESC);
CREATE INDEX "RankingEntry_active_fideBlitzPercentile_idx"
  ON "RankingEntry" ("active", "fideBlitzPercentile" DESC);
CREATE INDEX "RankingEntry_active_birthYear_idx"
  ON "RankingEntry" ("active", "birthYear");
