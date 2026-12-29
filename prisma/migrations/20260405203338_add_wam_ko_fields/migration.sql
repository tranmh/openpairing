-- CreateEnum
CREATE TYPE "WamKoSeedingMethod" AS ENUM ('BY_GROUP_RANK', 'BY_OVERALL', 'MANUAL');

-- CreateEnum
CREATE TYPE "WamKoBracketMode" AS ENUM ('BYES_TOP_SEEDS', 'POWER_OF_2_ONLY');

-- AlterTable
ALTER TABLE "Pairing" ADD COLUMN     "koBracketSlot" INTEGER,
ADD COLUMN     "koMatchNumber" INTEGER;

-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "koBracket" TEXT;

-- AlterTable
ALTER TABLE "Round" ADD COLUMN     "wamPhase" TEXT;

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "wamKoBracketMode" "WamKoBracketMode" NOT NULL DEFAULT 'BYES_TOP_SEEDS',
ADD COLUMN     "wamKoEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "wamKoGamesPerMatch" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "wamKoQualifyCount" INTEGER,
ADD COLUMN     "wamKoSeedingMethod" "WamKoSeedingMethod" NOT NULL DEFAULT 'BY_GROUP_RANK';
