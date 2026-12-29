-- Team leagues, Phase 2b (docs/plans/team-leagues.md, "Taken from Portal64"):
-- league regulations — per-division scoring, regulation options, play-off
-- places, target size, point deductions, the stored withdrawal round.
--
-- What survives: every row of every table, every existing column and value.
-- What changes: additive only.
--   Tournament: leagueMatchPointsWin / Draw / Loss / ForfeitLoss, targetSize,
--     playoffDivisionId — nullable, NULL for every existing row (= the scoring
--     system's own values, no target size, no play-off division);
--     leagueOutcomeHalfBoards, leagueWithdrawnLast, leagueForfeitDeduction,
--     promotionPlayoff, relegationPlayoff — NOT NULL DEFAULT false (a constant
--     default: catalog-only since PostgreSQL 11, no table rewrite; every
--     existing tournament keeps today's behaviour).
--   Team: withdrawnAfterRound — nullable, NULL for every existing team (a
--     withdrawn team's cutoff stays inferred from its results, as today).
--   New table TeamPenalty (empty).
-- Locks: ADD COLUMN takes ACCESS EXCLUSIVE on Tournament / Team for a
--   catalog-only change (milliseconds). The index on Tournament.playoffDivisionId
--   takes a SHARE lock (writes wait) for one scan of the table; its foreign key
--   takes SHARE ROW EXCLUSIVE and validates an all-NULL column (one scan). The
--   new table's indexes and keys touch no existing row. Production size
--   (thousands of tournaments, tens of thousands of teams): well under a
--   second in total.
-- Rollback: drop what was added —
--   DROP TABLE "TeamPenalty";
--   ALTER TABLE "Team" DROP COLUMN "withdrawnAfterRound";
--   ALTER TABLE "Tournament" DROP COLUMN "leagueMatchPointsWin", DROP COLUMN "leagueMatchPointsDraw",
--     DROP COLUMN "leagueMatchPointsLoss", DROP COLUMN "leagueMatchPointsForfeitLoss",
--     DROP COLUMN "leagueOutcomeHalfBoards", DROP COLUMN "leagueWithdrawnLast",
--     DROP COLUMN "leagueForfeitDeduction", DROP COLUMN "promotionPlayoff",
--     DROP COLUMN "relegationPlayoff", DROP COLUMN "targetSize", DROP COLUMN "playoffDivisionId";
--   then `npx prisma migrate resolve --rolled-back 20261219230000_team_leagues_regulations`.
--   Only the regulation settings and penalties written since are lost.
-- AlterTable
ALTER TABLE "Team" ADD COLUMN     "withdrawnAfterRound" INTEGER;

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "leagueForfeitDeduction" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "leagueMatchPointsDraw" DOUBLE PRECISION,
ADD COLUMN     "leagueMatchPointsForfeitLoss" DOUBLE PRECISION,
ADD COLUMN     "leagueMatchPointsLoss" DOUBLE PRECISION,
ADD COLUMN     "leagueMatchPointsWin" DOUBLE PRECISION,
ADD COLUMN     "leagueOutcomeHalfBoards" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "leagueWithdrawnLast" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "playoffDivisionId" TEXT,
ADD COLUMN     "promotionPlayoff" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "relegationPlayoff" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "targetSize" INTEGER;

-- CreateTable
CREATE TABLE "TeamPenalty" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "matchPoints" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "boardPoints" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL,
    "decidedOn" DATE NOT NULL,
    "fromRound" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeamPenalty_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TeamPenalty_tournamentId_idx" ON "TeamPenalty"("tournamentId");

-- CreateIndex
CREATE INDEX "TeamPenalty_teamId_idx" ON "TeamPenalty"("teamId");

-- CreateIndex
CREATE INDEX "Tournament_playoffDivisionId_idx" ON "Tournament"("playoffDivisionId");

-- AddForeignKey
ALTER TABLE "Tournament" ADD CONSTRAINT "Tournament_playoffDivisionId_fkey" FOREIGN KEY ("playoffDivisionId") REFERENCES "Tournament"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamPenalty" ADD CONSTRAINT "TeamPenalty_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamPenalty" ADD CONSTRAINT "TeamPenalty_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

