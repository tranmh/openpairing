-- CreateEnum
CREATE TYPE "KoBracketFormat" AS ENUM ('SINGLE_ELIMINATION', 'DOUBLE_ELIMINATION');

-- CreateEnum
CREATE TYPE "KoSeedingMethod" AS ENUM ('BY_RATING', 'RANDOM', 'MANUAL');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TournamentType" ADD VALUE 'KNOCKOUT';
ALTER TYPE "TournamentType" ADD VALUE 'KNOCKOUT_TEAM';

-- AlterTable
ALTER TABLE "Round" ADD COLUMN     "koBracketType" TEXT,
ADD COLUMN     "koRoundIndex" INTEGER;

-- AlterTable
ALTER TABLE "TeamPairing" ADD COLUMN     "koBracketSlot" INTEGER,
ADD COLUMN     "koMatchNumber" INTEGER;

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "koBracketFormat" "KoBracketFormat",
ADD COLUMN     "koGamesPerMatch" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "koSeedingMethod" "KoSeedingMethod",
ADD COLUMN     "koThirdPlaceMatch" BOOLEAN NOT NULL DEFAULT false;
