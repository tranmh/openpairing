-- DSB organization hierarchy (Verband/Bezirk) for fine-grained public
-- filters ("Württemberg", "Bezirk Neckar-Fils" — user request, C03 example).
--
-- Purely additive: two tiny lookup tables (replaced wholesale on every DWZ
-- import) plus nullable columns on Club/RankingEntry. No backfill here —
-- data populates on the next DWZ import + clubs/rankings refresh. No new
-- columns or indexes on RatingListEntry (import hot path). Locks: brief
-- ACCESS EXCLUSIVE for ADD COLUMN (metadata-only, nullable, no default
-- rewrite); index builds on RankingEntry (~1M rows) take a few seconds.
-- Rollback: drop the two tables and the four columns.

CREATE TABLE "Verband" (
    "code" TEXT NOT NULL,
    "lvCode" TEXT NOT NULL,
    "parentCode" TEXT,
    "name" TEXT NOT NULL,

    CONSTRAINT "Verband_pkey" PRIMARY KEY ("code")
);

CREATE INDEX "Verband_parentCode_idx" ON "Verband"("parentCode");

CREATE TABLE "ClubOrg" (
    "zps" TEXT NOT NULL,
    "lvCode" TEXT,
    "bezirkCode" TEXT,

    CONSTRAINT "ClubOrg_pkey" PRIMARY KEY ("zps")
);

ALTER TABLE "Club" ADD COLUMN "lvCode" TEXT;
ALTER TABLE "Club" ADD COLUMN "bezirkCode" TEXT;

ALTER TABLE "RankingEntry" ADD COLUMN "lvCode" TEXT;
ALTER TABLE "RankingEntry" ADD COLUMN "bezirkCode" TEXT;

CREATE INDEX "RankingEntry_lvCode_idx" ON "RankingEntry"("lvCode");
CREATE INDEX "RankingEntry_bezirkCode_idx" ON "RankingEntry"("bezirkCode");
