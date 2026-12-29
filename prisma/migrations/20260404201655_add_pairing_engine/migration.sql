-- CreateEnum
CREATE TYPE "PairingEngineType" AS ENUM ('BBP_PAIRINGS', 'JAVAFO');

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "pairingEngine" "PairingEngineType" NOT NULL DEFAULT 'BBP_PAIRINGS';
