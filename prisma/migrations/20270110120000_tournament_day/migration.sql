-- Round clock, hall plan and players' reports (docs/plans/tournament-day.md).
--
-- Impact: additive. Two nullable columns, three new tables. No row is rewritten.
-- Locks: ACCESS EXCLUSIVE on RoundSchedule for the catalogue change only; the
-- foreign keys take a short SHARE ROW EXCLUSIVE lock on Tournament, Player and
-- User (the new tables are empty).
-- Rollback: drop the three tables and the two columns.

-- AlterTable
ALTER TABLE "RoundSchedule" ADD COLUMN     "graceMinutes" INTEGER,
ADD COLUMN     "pausedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PlayerReport" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "roundNumber" INTEGER,
    "gameId" TEXT,
    "kind" TEXT NOT NULL,
    "minutes" INTEGER,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "handledBy" TEXT,
    "handledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlayerReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HallPlan" (
    "tournamentId" TEXT NOT NULL,
    "layout" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HallPlan_pkey" PRIMARY KEY ("tournamentId")
);

-- CreateTable
CREATE TABLE "HallPlanTemplate" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "layout" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HallPlanTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlayerReport_tournamentId_status_idx" ON "PlayerReport"("tournamentId", "status");

-- CreateIndex
CREATE INDEX "PlayerReport_playerId_idx" ON "PlayerReport"("playerId");

-- CreateIndex
CREATE UNIQUE INDEX "HallPlanTemplate_userId_name_key" ON "HallPlanTemplate"("userId", "name");

-- AddForeignKey
ALTER TABLE "PlayerReport" ADD CONSTRAINT "PlayerReport_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerReport" ADD CONSTRAINT "PlayerReport_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HallPlan" ADD CONSTRAINT "HallPlan_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HallPlanTemplate" ADD CONSTRAINT "HallPlanTemplate_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
