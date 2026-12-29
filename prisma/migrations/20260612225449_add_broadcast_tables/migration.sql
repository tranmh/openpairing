-- CreateEnum
CREATE TYPE "BroadcastSourceKind" AS ENUM ('PGN_URL', 'PGN_UPLOAD', 'LIVECHESS');

-- CreateEnum
CREATE TYPE "BroadcastSourceStatus" AS ENUM ('ACTIVE', 'PAUSED', 'ERROR');

-- CreateEnum
CREATE TYPE "BroadcastGameStatus" AS ENUM ('LIVE', 'FINISHED', 'UNMATCHED');

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "broadcastRevision" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "BroadcastSource" (
    "id" TEXT NOT NULL,
    "kind" "BroadcastSourceKind" NOT NULL,
    "status" "BroadcastSourceStatus" NOT NULL DEFAULT 'PAUSED',
    "url" TEXT,
    "pollSeconds" INTEGER NOT NULL DEFAULT 10,
    "boardMapping" JSONB,
    "suggestResults" BOOLEAN NOT NULL DEFAULT false,
    "ingestToken" TEXT,
    "lastPolledAt" TIMESTAMP(3),
    "lastModified" TEXT,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "roundId" TEXT,

    CONSTRAINT "BroadcastSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BroadcastGame" (
    "id" TEXT NOT NULL,
    "status" "BroadcastGameStatus" NOT NULL DEFAULT 'LIVE',
    "pgn" TEXT NOT NULL,
    "currentFen" TEXT NOT NULL,
    "moveCount" INTEGER NOT NULL DEFAULT 0,
    "whiteClockSec" INTEGER,
    "blackClockSec" INTEGER,
    "resultTag" TEXT,
    "venueBoard" INTEGER,
    "lastError" TEXT,
    "lastMoveAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "sourceId" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "pairingId" TEXT,
    "boardPairingId" TEXT,

    CONSTRAINT "BroadcastGame_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BroadcastSource_ingestToken_key" ON "BroadcastSource"("ingestToken");

-- CreateIndex
CREATE INDEX "BroadcastSource_tournamentId_idx" ON "BroadcastSource"("tournamentId");

-- CreateIndex
CREATE INDEX "BroadcastSource_status_kind_idx" ON "BroadcastSource"("status", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "BroadcastGame_pairingId_key" ON "BroadcastGame"("pairingId");

-- CreateIndex
CREATE UNIQUE INDEX "BroadcastGame_boardPairingId_key" ON "BroadcastGame"("boardPairingId");

-- CreateIndex
CREATE INDEX "BroadcastGame_roundId_status_idx" ON "BroadcastGame"("roundId", "status");

-- CreateIndex
CREATE INDEX "BroadcastGame_sourceId_idx" ON "BroadcastGame"("sourceId");

-- AddForeignKey
ALTER TABLE "BroadcastSource" ADD CONSTRAINT "BroadcastSource_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BroadcastSource" ADD CONSTRAINT "BroadcastSource_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "Round"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BroadcastGame" ADD CONSTRAINT "BroadcastGame_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "BroadcastSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BroadcastGame" ADD CONSTRAINT "BroadcastGame_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "Round"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BroadcastGame" ADD CONSTRAINT "BroadcastGame_pairingId_fkey" FOREIGN KEY ("pairingId") REFERENCES "Pairing"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BroadcastGame" ADD CONSTRAINT "BroadcastGame_boardPairingId_fkey" FOREIGN KEY ("boardPairingId") REFERENCES "BoardPairing"("id") ON DELETE SET NULL ON UPDATE CASCADE;
