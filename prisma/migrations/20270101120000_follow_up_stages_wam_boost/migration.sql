-- Follow-up stages, split start by number, WAM rating boost
-- (docs/plans/follow-up-stages-and-wam-groups.md).
--
-- Impact: two nullable columns on "Tournament" and one column with a constant
--   default on "Player" (catalog change only, no row rewritten), two new
--   tables. No data changes; running tournaments behave as before.
-- Locks: ACCESS EXCLUSIVE on "Tournament" and "Player" for milliseconds.
-- Rollback: DROP TABLE "TournamentFollowUpPlan", "TournamentFollowUp"; drop
--   the three columns. The finals stay as ordinary tournaments.
-- Offline binary: the migration head moves; an older binary updates before it
--   syncs (as with every migration).

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "koLowerStartCount" INTEGER,
ADD COLUMN     "koUpperStartCount" INTEGER;

-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "wamRatingBoost" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "TournamentFollowUp" (
    "id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "filledAt" TIMESTAMP(3),
    "entrants" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sourceId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,

    CONSTRAINT "TournamentFollowUp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TournamentFollowUpPlan" (
    "tournamentId" TEXT NOT NULL,
    "rules" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TournamentFollowUpPlan_pkey" PRIMARY KEY ("tournamentId")
);

-- CreateIndex
CREATE UNIQUE INDEX "TournamentFollowUp_targetId_key" ON "TournamentFollowUp"("targetId");

-- CreateIndex
CREATE INDEX "TournamentFollowUp_sourceId_position_idx" ON "TournamentFollowUp"("sourceId", "position");

-- AddForeignKey
ALTER TABLE "TournamentFollowUp" ADD CONSTRAINT "TournamentFollowUp_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TournamentFollowUp" ADD CONSTRAINT "TournamentFollowUp_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TournamentFollowUpPlan" ADD CONSTRAINT "TournamentFollowUpPlan_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;
