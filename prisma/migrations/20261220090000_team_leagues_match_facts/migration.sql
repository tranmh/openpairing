-- Team leagues, Phase 3 (docs/plans/team-leagues.md): match dates, venues,
-- postponement; draw numbers and the schedule options of a division.
--
-- What survives: every row of every table, every existing column and value.
-- What changes: additive only.
--   Tournament: scheduleSwapHomeAway, postponeOnlyEarlier — NOT NULL DEFAULT
--     false; scheduleLastRounds — NOT NULL DEFAULT 'standard';
--     scheduleReturnLeg — NOT NULL DEFAULT 'fide' (constant defaults:
--     catalog-only since PostgreSQL 11, no table rewrite; every existing
--     tournament keeps the FIDE C.05 schedule as today); postponeNoticeDays —
--     nullable, NULL (no notice rule).
--   Team: drawNumber — nullable, NULL for every team (the Berger numbers stay
--     the starting order, as today).
--   RoundSchedule: isCentral — NOT NULL DEFAULT false; centralVenueId and
--     the venue snapshot — nullable, NULL; updatedAt — NOT NULL DEFAULT
--     CURRENT_TIMESTAMP (a stable default, evaluated once: catalog-only, no
--     rewrite; existing rows read the migration's time).
--   TeamPairing: scheduledAt, venueId, venue snapshot, hostClubId,
--     postponedFrom, clubRemark, directorRemark, factsChangedAt — nullable,
--     NULL for every match (its date and venue are the round's, as today).
--   New enum PostponementStatus, new table PostponementRequest (empty).
-- Locks: ADD COLUMN takes ACCESS EXCLUSIVE on Tournament / Team /
--   RoundSchedule / TeamPairing for a catalog-only change (milliseconds). The
--   indexes on TeamPairing.venueId / hostClubId and RoundSchedule.centralVenueId
--   take a SHARE lock (writes wait) for one scan of the table; their foreign
--   keys take SHARE ROW EXCLUSIVE and validate all-NULL columns (one scan
--   each). TeamPairing is the largest (one row per team match: tens of
--   thousands in production) — well under a second in total.
-- Rollback: drop what was added —
--   DROP TABLE "PostponementRequest"; DROP TYPE "PostponementStatus";
--   ALTER TABLE "TeamPairing" DROP COLUMN "scheduledAt", DROP COLUMN "venueId",
--     DROP COLUMN "venueNumber", DROP COLUMN "venueName", DROP COLUMN "venueAddress",
--     DROP COLUMN "hostClubId", DROP COLUMN "postponedFrom", DROP COLUMN "clubRemark",
--     DROP COLUMN "directorRemark", DROP COLUMN "factsChangedAt";
--   ALTER TABLE "RoundSchedule" DROP COLUMN "isCentral", DROP COLUMN "centralVenueId",
--     DROP COLUMN "centralVenueNumber", DROP COLUMN "centralVenueName",
--     DROP COLUMN "centralVenueAddress", DROP COLUMN "updatedAt";
--   ALTER TABLE "Team" DROP COLUMN "drawNumber";
--   ALTER TABLE "Tournament" DROP COLUMN "scheduleSwapHomeAway", DROP COLUMN "scheduleLastRounds",
--     DROP COLUMN "scheduleReturnLeg", DROP COLUMN "postponeOnlyEarlier", DROP COLUMN "postponeNoticeDays";
--   then `npx prisma migrate resolve --rolled-back 20261220090000_team_leagues_match_facts`.
--   Only the match dates, venues, postponements and draw numbers written since are lost.
-- CreateEnum
CREATE TYPE "PostponementStatus" AS ENUM ('REQUESTED', 'CONSENTED', 'DECLINED', 'APPROVED', 'REFUSED', 'WITHDRAWN');

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "postponeNoticeDays" INTEGER,
ADD COLUMN     "postponeOnlyEarlier" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "scheduleLastRounds" TEXT NOT NULL DEFAULT 'standard',
ADD COLUMN     "scheduleReturnLeg" TEXT NOT NULL DEFAULT 'fide',
ADD COLUMN     "scheduleSwapHomeAway" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Team" ADD COLUMN     "drawNumber" INTEGER;

-- AlterTable
ALTER TABLE "RoundSchedule" ADD COLUMN     "centralVenueAddress" TEXT,
ADD COLUMN     "centralVenueId" TEXT,
ADD COLUMN     "centralVenueName" TEXT,
ADD COLUMN     "centralVenueNumber" INTEGER,
ADD COLUMN     "isCentral" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "TeamPairing" ADD COLUMN     "clubRemark" TEXT,
ADD COLUMN     "directorRemark" TEXT,
ADD COLUMN     "factsChangedAt" TIMESTAMP(3),
ADD COLUMN     "hostClubId" TEXT,
ADD COLUMN     "postponedFrom" TIMESTAMP(3),
ADD COLUMN     "scheduledAt" TIMESTAMP(3),
ADD COLUMN     "venueAddress" TEXT,
ADD COLUMN     "venueId" TEXT,
ADD COLUMN     "venueName" TEXT,
ADD COLUMN     "venueNumber" INTEGER;

-- CreateTable
CREATE TABLE "PostponementRequest" (
    "id" TEXT NOT NULL,
    "status" "PostponementStatus" NOT NULL DEFAULT 'REQUESTED',
    "proposedAt" TIMESTAMP(3) NOT NULL,
    "previousAt" TIMESTAMP(3),
    "reason" TEXT,
    "requestedByTeamId" TEXT,
    "consentNote" TEXT,
    "consentAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "decidedAt" TIMESTAMP(3),
    "blocksAccepted" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "teamPairingId" TEXT NOT NULL,
    "requestedById" TEXT,
    "consentById" TEXT,
    "decidedById" TEXT,

    CONSTRAINT "PostponementRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PostponementRequest_tournamentId_status_idx" ON "PostponementRequest"("tournamentId", "status");

-- CreateIndex
CREATE INDEX "PostponementRequest_teamPairingId_idx" ON "PostponementRequest"("teamPairingId");

-- CreateIndex
CREATE INDEX "PostponementRequest_requestedById_idx" ON "PostponementRequest"("requestedById");

-- CreateIndex
CREATE INDEX "PostponementRequest_consentById_idx" ON "PostponementRequest"("consentById");

-- CreateIndex
CREATE INDEX "PostponementRequest_decidedById_idx" ON "PostponementRequest"("decidedById");

-- CreateIndex
CREATE INDEX "RoundSchedule_centralVenueId_idx" ON "RoundSchedule"("centralVenueId");

-- CreateIndex
CREATE INDEX "TeamPairing_venueId_idx" ON "TeamPairing"("venueId");

-- CreateIndex
CREATE INDEX "TeamPairing_hostClubId_idx" ON "TeamPairing"("hostClubId");

-- AddForeignKey
ALTER TABLE "RoundSchedule" ADD CONSTRAINT "RoundSchedule_centralVenueId_fkey" FOREIGN KEY ("centralVenueId") REFERENCES "ClubVenue"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamPairing" ADD CONSTRAINT "TeamPairing_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "ClubVenue"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamPairing" ADD CONSTRAINT "TeamPairing_hostClubId_fkey" FOREIGN KEY ("hostClubId") REFERENCES "LeagueClub"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostponementRequest" ADD CONSTRAINT "PostponementRequest_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostponementRequest" ADD CONSTRAINT "PostponementRequest_teamPairingId_fkey" FOREIGN KEY ("teamPairingId") REFERENCES "TeamPairing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostponementRequest" ADD CONSTRAINT "PostponementRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostponementRequest" ADD CONSTRAINT "PostponementRequest_consentById_fkey" FOREIGN KEY ("consentById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostponementRequest" ADD CONSTRAINT "PostponementRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

