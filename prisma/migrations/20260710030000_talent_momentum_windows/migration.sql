-- Talent-momentum window selector: short-horizon percentile deltas (1m/3m/6m)
-- alongside the existing 12m, so the talents page shows movement with as little
-- as one month of snapshot history instead of only after a full year.
--
-- RankingEntry is a derived artifact fully rebuilt on the next ranking refresh,
-- so these columns start NULL and fill then — no backfill here. ADD COLUMN
-- (nullable, no default) is metadata-only in PG11+ (instant on ~826k rows).
-- No indexes: the eligible pool (subjects with snapshot history) is small, so a
-- filtered sort is cheaper than four more full-table indexes.

ALTER TABLE "RankingEntry" ADD COLUMN "dwzPercentileDelta1m" DOUBLE PRECISION;
ALTER TABLE "RankingEntry" ADD COLUMN "fideStdPercentileDelta1m" DOUBLE PRECISION;
ALTER TABLE "RankingEntry" ADD COLUMN "fideRapidPercentileDelta1m" DOUBLE PRECISION;
ALTER TABLE "RankingEntry" ADD COLUMN "fideBlitzPercentileDelta1m" DOUBLE PRECISION;
ALTER TABLE "RankingEntry" ADD COLUMN "dwzPercentileDelta3m" DOUBLE PRECISION;
ALTER TABLE "RankingEntry" ADD COLUMN "fideStdPercentileDelta3m" DOUBLE PRECISION;
ALTER TABLE "RankingEntry" ADD COLUMN "fideRapidPercentileDelta3m" DOUBLE PRECISION;
ALTER TABLE "RankingEntry" ADD COLUMN "fideBlitzPercentileDelta3m" DOUBLE PRECISION;
ALTER TABLE "RankingEntry" ADD COLUMN "dwzPercentileDelta6m" DOUBLE PRECISION;
ALTER TABLE "RankingEntry" ADD COLUMN "fideStdPercentileDelta6m" DOUBLE PRECISION;
ALTER TABLE "RankingEntry" ADD COLUMN "fideRapidPercentileDelta6m" DOUBLE PRECISION;
ALTER TABLE "RankingEntry" ADD COLUMN "fideBlitzPercentileDelta6m" DOUBLE PRECISION;
