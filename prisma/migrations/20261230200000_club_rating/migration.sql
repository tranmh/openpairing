-- A club's own rating and games between members outside tournaments
-- (docs/plans/club-rating.md).
--
-- What survives: every existing row and value; no existing column changes.
-- What changes: four new enum types and five new, empty tables. A club
--   without a "ClubRatingSettings" row uses the defaults (1500 / 20).
-- Locks: CREATE TABLE touches no existing data. The foreign keys to
--   "LeagueClub", "User" and "Tournament" take SHARE ROW EXCLUSIVE on those
--   tables for milliseconds (the referencing tables are empty: nothing to
--   check).
-- Rollback: drop the five tables and the four types, then
--   `prisma migrate resolve --rolled-back 20261230200000_club_rating`.
--   Members, their games and the club ratings are lost then; tournaments are
--   not touched.
-- Offline binary: the migration head moves; an older binary updates before it
--   syncs (as with every migration). The tables stay empty there.

-- CreateEnum
CREATE TYPE "ClubRatingVariant" AS ENUM ('PER_MODE', 'COMBINED');

-- CreateEnum
CREATE TYPE "ClubGameConfirmation" AS ENUM ('OPPONENT', 'IMMEDIATE', 'ADMIN');

-- CreateEnum
CREATE TYPE "ClubGameStatus" AS ENUM ('PENDING', 'CONFIRMED', 'DISPUTED', 'REJECTED');

-- CreateTable
CREATE TABLE "ClubRatingSettings" (
    "startRating" INTEGER NOT NULL DEFAULT 1500,
    "kFactor" DOUBLE PRECISION NOT NULL DEFAULT 20,
    "variant" "ClubRatingVariant" NOT NULL DEFAULT 'PER_MODE',
    "weightStandard" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "weightRapid" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "weightBlitz" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "gameConfirmation" "ClubGameConfirmation" NOT NULL DEFAULT 'OPPONENT',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "clubId" TEXT NOT NULL,

    CONSTRAINT "ClubRatingSettings_pkey" PRIMARY KEY ("clubId")
);

-- CreateTable
CREATE TABLE "ClubMember" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "fideId" TEXT,
    "nationalId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "inviteTokenHash" TEXT,
    "inviteExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "clubId" TEXT NOT NULL,
    "userId" TEXT,

    CONSTRAINT "ClubMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClubTournament" (
    "id" TEXT NOT NULL,
    "countsForRating" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clubId" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,

    CONSTRAINT "ClubTournament_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClubTournamentPlayer" (
    "playerId" TEXT NOT NULL,
    "memberId" TEXT,
    "clubTournamentId" TEXT NOT NULL,

    CONSTRAINT "ClubTournamentPlayer_pkey" PRIMARY KEY ("clubTournamentId","playerId")
);

-- CreateTable
CREATE TABLE "ClubGame" (
    "id" TEXT NOT NULL,
    "mode" "TimeControlType" NOT NULL,
    "result" "GameResult" NOT NULL,
    "playedAt" DATE NOT NULL,
    "status" "ClubGameStatus" NOT NULL,
    "confirmation" "ClubGameConfirmation" NOT NULL,
    "createdByMemberId" TEXT NOT NULL,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "disputeReason" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "clubId" TEXT NOT NULL,
    "whiteMemberId" TEXT NOT NULL,
    "blackMemberId" TEXT NOT NULL,

    CONSTRAINT "ClubGame_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClubMember_inviteTokenHash_key" ON "ClubMember"("inviteTokenHash");

-- CreateIndex
CREATE INDEX "ClubMember_userId_idx" ON "ClubMember"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ClubMember_clubId_userId_key" ON "ClubMember"("clubId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "ClubTournament_tournamentId_key" ON "ClubTournament"("tournamentId");

-- CreateIndex
CREATE INDEX "ClubTournament_clubId_idx" ON "ClubTournament"("clubId");

-- CreateIndex
CREATE INDEX "ClubGame_clubId_status_playedAt_idx" ON "ClubGame"("clubId", "status", "playedAt");

-- CreateIndex
CREATE INDEX "ClubGame_whiteMemberId_idx" ON "ClubGame"("whiteMemberId");

-- CreateIndex
CREATE INDEX "ClubGame_blackMemberId_idx" ON "ClubGame"("blackMemberId");

-- AddForeignKey
ALTER TABLE "ClubRatingSettings" ADD CONSTRAINT "ClubRatingSettings_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "LeagueClub"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubMember" ADD CONSTRAINT "ClubMember_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "LeagueClub"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubMember" ADD CONSTRAINT "ClubMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubTournament" ADD CONSTRAINT "ClubTournament_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "LeagueClub"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubTournament" ADD CONSTRAINT "ClubTournament_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubTournamentPlayer" ADD CONSTRAINT "ClubTournamentPlayer_clubTournamentId_fkey" FOREIGN KEY ("clubTournamentId") REFERENCES "ClubTournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubGame" ADD CONSTRAINT "ClubGame_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "LeagueClub"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubGame" ADD CONSTRAINT "ClubGame_whiteMemberId_fkey" FOREIGN KEY ("whiteMemberId") REFERENCES "ClubMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubGame" ADD CONSTRAINT "ClubGame_blackMemberId_fkey" FOREIGN KEY ("blackMemberId") REFERENCES "ClubMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

