-- CreateEnum
CREATE TYPE "PairingAlgorithm" AS ENUM ('DUTCH', 'BURSTEIN');

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "pairingAlgorithm" "PairingAlgorithm" NOT NULL DEFAULT 'DUTCH';
