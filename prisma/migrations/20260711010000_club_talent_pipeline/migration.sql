-- Club talent-pipeline aggregates (Nachwuchsschmiede-Index). Club is a derived
-- directory recomputed from RankingEntry after every ranking refresh, so the
-- columns start at their empty defaults and fill on the next refresh — no
-- backfill here. ADD COLUMN with a constant default is metadata-only in PG11+
-- (instant on ~3k rows). No indexes: the table is small, sorts are full-sorts.
ALTER TABLE "Club" ADD COLUMN "youthCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Club" ADD COLUMN "youthDeltaMedian12m" DOUBLE PRECISION;
ALTER TABLE "Club" ADD COLUMN "youthTop10Count" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Club" ADD COLUMN "youthAgeAdjustedMedian" INTEGER;
ALTER TABLE "Club" ADD COLUMN "talentComputedAt" TIMESTAMP(3);
