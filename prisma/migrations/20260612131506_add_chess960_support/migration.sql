-- CreateEnum
CREATE TYPE "Chess960Mode" AS ENUM ('TOURNAMENT', 'ROUND', 'GAME');

-- AlterEnum
ALTER TYPE "AuditEventType" ADD VALUE 'CHESS960_POSITION_SET';

-- AlterTable
ALTER TABLE "BoardPairing" ADD COLUMN     "chess960Sp" INTEGER;

-- AlterTable
ALTER TABLE "Pairing" ADD COLUMN     "chess960Sp" INTEGER;

-- AlterTable
ALTER TABLE "Round" ADD COLUMN     "chess960Sp" INTEGER;

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "chess960" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "chess960Mode" "Chess960Mode" NOT NULL DEFAULT 'ROUND',
ADD COLUMN     "chess960Sp" INTEGER;
