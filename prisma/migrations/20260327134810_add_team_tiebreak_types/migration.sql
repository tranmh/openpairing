-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TiebreakType" ADD VALUE 'TEAM_MATCH_POINTS';
ALTER TYPE "TiebreakType" ADD VALUE 'TEAM_GAME_POINTS';
ALTER TYPE "TiebreakType" ADD VALUE 'TEAM_BUCHHOLZ';
ALTER TYPE "TiebreakType" ADD VALUE 'TEAM_SONNEBORN_BERGER';
ALTER TYPE "TiebreakType" ADD VALUE 'TEAM_DIRECT_ENCOUNTER';
