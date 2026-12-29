-- CreateEnum
CREATE TYPE "OnlineGameStatus" AS ENUM ('ACTIVE', 'PAUSED', 'FINISHED', 'ABORTED');

-- CreateEnum
CREATE TYPE "OnlineGameTermination" AS ENUM ('CHECKMATE', 'STALEMATE', 'INSUFFICIENT', 'REPETITION', 'FIFTY_MOVES', 'AGREED', 'RESIGN', 'TIMEOUT', 'NO_SHOW', 'ADJUDICATED');

-- CreateEnum
CREATE TYPE "OnlineSeat" AS ENUM ('WHITE', 'BLACK');

-- CreateEnum
CREATE TYPE "OnlineChatSender" AS ENUM ('WHITE', 'BLACK', 'ARBITER');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditEventType" ADD VALUE 'ONLINE_ROUND_STARTED';
ALTER TYPE "AuditEventType" ADD VALUE 'ONLINE_GAME_CONTROLLED';

-- AlterEnum
ALTER TYPE "BroadcastSourceKind" ADD VALUE 'ONLINE';

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "onlineBaseMinutes" INTEGER NOT NULL DEFAULT 15,
ADD COLUMN     "onlineChatEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "onlineIncrementSeconds" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "onlinePlay" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "OnlineGame" (
    "id" TEXT NOT NULL,
    "status" "OnlineGameStatus" NOT NULL DEFAULT 'ACTIVE',
    "startFen" TEXT NOT NULL,
    "currentFen" TEXT NOT NULL,
    "moves" TEXT NOT NULL DEFAULT '',
    "clocks" TEXT NOT NULL DEFAULT '',
    "ply" INTEGER NOT NULL DEFAULT 0,
    "whiteMs" INTEGER NOT NULL,
    "blackMs" INTEGER NOT NULL,
    "incrementMs" INTEGER NOT NULL,
    "turnStartedAt" TIMESTAMP(3),
    "deadlineAt" TIMESTAMP(3),
    "drawOfferBy" "OnlineSeat",
    "termination" "OnlineGameTermination",
    "result" "GameResult",
    "settledAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "pairingId" TEXT,
    "boardPairingId" TEXT,

    CONSTRAINT "OnlineGame_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlineChatMessage" (
    "id" TEXT NOT NULL,
    "sender" "OnlineChatSender" NOT NULL,
    "userId" TEXT,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "gameId" TEXT NOT NULL,

    CONSTRAINT "OnlineChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OnlineGame_pairingId_key" ON "OnlineGame"("pairingId");

-- CreateIndex
CREATE UNIQUE INDEX "OnlineGame_boardPairingId_key" ON "OnlineGame"("boardPairingId");

-- CreateIndex
CREATE INDEX "OnlineGame_tournamentId_status_idx" ON "OnlineGame"("tournamentId", "status");

-- CreateIndex
CREATE INDEX "OnlineGame_roundId_idx" ON "OnlineGame"("roundId");

-- CreateIndex
CREATE INDEX "OnlineGame_status_deadlineAt_idx" ON "OnlineGame"("status", "deadlineAt");

-- CreateIndex
CREATE INDEX "OnlineGame_status_settledAt_idx" ON "OnlineGame"("status", "settledAt");

-- CreateIndex
CREATE INDEX "OnlineChatMessage_gameId_createdAt_idx" ON "OnlineChatMessage"("gameId", "createdAt");

-- AddForeignKey
ALTER TABLE "OnlineGame" ADD CONSTRAINT "OnlineGame_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineGame" ADD CONSTRAINT "OnlineGame_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "Round"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineGame" ADD CONSTRAINT "OnlineGame_pairingId_fkey" FOREIGN KEY ("pairingId") REFERENCES "Pairing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineGame" ADD CONSTRAINT "OnlineGame_boardPairingId_fkey" FOREIGN KEY ("boardPairingId") REFERENCES "BoardPairing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineChatMessage" ADD CONSTRAINT "OnlineChatMessage_gameId_fkey" FOREIGN KEY ("gameId") REFERENCES "OnlineGame"("id") ON DELETE CASCADE ON UPDATE CASCADE;
