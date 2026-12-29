-- CreateEnum
CREATE TYPE "KoTiebreakPolicy" AS ENUM ('MANUAL', 'ARMAGEDDON', 'BLITZ_ARMAGEDDON', 'FIDE_FULL');

-- CreateEnum
CREATE TYPE "KoTiebreakStage" AS ENUM ('RAPID', 'BLITZ', 'ARMAGEDDON');

-- AlterTable
-- Existing rows default to MANUAL so in-flight tournaments do not silently
-- start auto-pairing tiebreaks (their behaviour stays "block + arbiter").
-- New rows default to BLITZ_ARMAGEDDON via the form (tournamentDefaults).
ALTER TABLE "Tournament"
  ADD COLUMN "koTiebreakPolicy" "KoTiebreakPolicy" NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN "koTiebreakRapidTime" TEXT NOT NULL DEFAULT '15+10',
  ADD COLUMN "koTiebreakBlitzTime" TEXT NOT NULL DEFAULT '5+3',
  ADD COLUMN "koTiebreakArmageddonWhiteTime" TEXT NOT NULL DEFAULT '5+0',
  ADD COLUMN "koTiebreakArmageddonBlackTime" TEXT NOT NULL DEFAULT '4+0';

-- AlterTable
ALTER TABLE "Round"
  ADD COLUMN "koTiebreakStage" "KoTiebreakStage",
  ADD COLUMN "koParentRoundNumber" INTEGER,
  ADD COLUMN "koManualResolutions" JSONB;
