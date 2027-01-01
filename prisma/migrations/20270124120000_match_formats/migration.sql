-- 1-against-1 matches and matches of several formats (docs/plans/match-formats.md).
-- Only adds: one enum value, columns that are nullable or have a constant
-- default (no table rewrite, a short ACCESS EXCLUSIVE lock per table).
-- Existing rows keep their behaviour: NULL = one format, every game counts 1.

-- AlterEnum
ALTER TYPE "KoTiebreakPolicy" ADD VALUE 'DRAW';

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN "isMatch" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "matchFirstWhite" TEXT NOT NULL DEFAULT 'FIRST',
ADD COLUMN "matchSections" TEXT,
ADD COLUMN "koRoundSections" TEXT,
ADD COLUMN "encounterSections" TEXT;

-- AlterTable
ALTER TABLE "Pairing" ADD COLUMN "gameFormat" "TimeControlType",
ADD COLUMN "gameTimeControl" TEXT,
ADD COLUMN "gameWeight" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "TeamPairing" ADD COLUMN "gameFormat" "TimeControlType",
ADD COLUMN "gameTimeControl" TEXT,
ADD COLUMN "gameWeight" DOUBLE PRECISION;
