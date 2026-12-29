-- Team leagues, Phase 5 (docs/plans/team-leagues.md): captain and club
-- accounts, the match report workflow, the official score per board.
--
-- What survives: every row of every table, every existing column and value.
-- What changes: additive only, plus one relaxed NOT NULL.
--   Tournament: leagueReportEntrySide NOT NULL DEFAULT 'EITHER',
--     leagueReleaseLineups NOT NULL DEFAULT false, leagueReleaseResults NOT
--     NULL DEFAULT true (constant defaults: catalog-only since PostgreSQL 11,
--     no rewrite; with them every division behaves as today — no captain can
--     act before officials are invited, results stay public as entered),
--     leagueEntryWindowHours nullable (NULL = no window).
--   TeamPairing: reportStatus NOT NULL DEFAULT 'OPEN', reportLate NOT NULL
--     DEFAULT false (catalog-only), reportedById / reportedSide / reportedAt /
--     confirmedById / confirmedAt / approvedById / approvedAt nullable, NULL.
--     Existing matches are OPEN: nothing reads OPEN as "not decided" (the
--     table rule reads the boards as before; only CONFIRMED / APPROVED add a
--     decision, `reportDecidesMatch`).
--   BoardPairing: officialResult nullable, NULL (the result played counts).
--   MatchLineup: openBlocks TEXT[] DEFAULT '{}' (a constant default,
--     catalog-only): no stored lineup waits for the director.
--   ResultDispute: raisedByUserId, raisedBySide nullable, NULL;
--     raisedByPlayerId DROP NOT NULL (every existing row keeps its player).
--   New enums ClubOfficialRole, TeamOfficialRole, MatchReportStatus,
--     LeagueReportEntrySide; new tables ClubOfficial, TeamOfficial,
--     LeagueInvite (empty).
-- Locks: ADD COLUMN / DROP NOT NULL take ACCESS EXCLUSIVE on Tournament,
--   TeamPairing, BoardPairing, MatchLineup and ResultDispute for a
--   catalog-only change (milliseconds each: no rewrite, no scan — DROP NOT
--   NULL never scans). The new tables' indexes are built empty; their foreign
--   keys take SHARE ROW EXCLUSIVE on User, LeagueClub and Team to validate an
--   empty table (no scan of the referenced rows). Well under a second.
-- Rollback: drop what was added —
--   DROP TABLE "LeagueInvite"; DROP TABLE "TeamOfficial"; DROP TABLE "ClubOfficial";
--   ALTER TABLE "Tournament" DROP COLUMN "leagueReportEntrySide", DROP COLUMN "leagueEntryWindowHours",
--     DROP COLUMN "leagueReleaseLineups", DROP COLUMN "leagueReleaseResults";
--   ALTER TABLE "TeamPairing" DROP COLUMN "reportStatus", DROP COLUMN "reportedById",
--     DROP COLUMN "reportedSide", DROP COLUMN "reportedAt", DROP COLUMN "reportLate",
--     DROP COLUMN "confirmedById", DROP COLUMN "confirmedAt", DROP COLUMN "approvedById", DROP COLUMN "approvedAt";
--   ALTER TABLE "BoardPairing" DROP COLUMN "officialResult";
--   ALTER TABLE "MatchLineup" DROP COLUMN "openBlocks";
--   DELETE FROM "ResultDispute" WHERE "raisedByPlayerId" IS NULL;
--   ALTER TABLE "ResultDispute" DROP COLUMN "raisedByUserId", DROP COLUMN "raisedBySide",
--     ALTER COLUMN "raisedByPlayerId" SET NOT NULL;
--   DROP TYPE "LeagueReportEntrySide"; DROP TYPE "MatchReportStatus";
--   DROP TYPE "TeamOfficialRole"; DROP TYPE "ClubOfficialRole";
--   then `npx prisma migrate resolve --rolled-back 20261220180000_team_leagues_captains`.
--   Lost: the officials, invitations, report states, official scores and the
--   captains' disputes written since (the board results stay: captains wrote
--   them to the boards through the result entry).
-- CreateEnum
CREATE TYPE "ClubOfficialRole" AS ENUM ('CLUB_ADMIN');

-- CreateEnum
CREATE TYPE "TeamOfficialRole" AS ENUM ('CAPTAIN', 'DEPUTY', 'MAIL_RECIPIENT');

-- CreateEnum
CREATE TYPE "MatchReportStatus" AS ENUM ('OPEN', 'ENTERED', 'CONFIRMED', 'DISPUTED', 'APPROVED');

-- CreateEnum
CREATE TYPE "LeagueReportEntrySide" AS ENUM ('EITHER', 'HOME');

-- AlterTable
ALTER TABLE "BoardPairing" ADD COLUMN     "officialResult" "GameResult";

-- AlterTable
ALTER TABLE "MatchLineup" ADD COLUMN     "openBlocks" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "ResultDispute" ADD COLUMN     "raisedBySide" "LineupSide",
ADD COLUMN     "raisedByUserId" TEXT,
ALTER COLUMN "raisedByPlayerId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "TeamPairing" ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "approvedById" TEXT,
ADD COLUMN     "confirmedAt" TIMESTAMP(3),
ADD COLUMN     "confirmedById" TEXT,
ADD COLUMN     "reportLate" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reportStatus" "MatchReportStatus" NOT NULL DEFAULT 'OPEN',
ADD COLUMN     "reportedAt" TIMESTAMP(3),
ADD COLUMN     "reportedById" TEXT,
ADD COLUMN     "reportedSide" "LineupSide";

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "leagueEntryWindowHours" INTEGER,
ADD COLUMN     "leagueReleaseLineups" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "leagueReleaseResults" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "leagueReportEntrySide" "LeagueReportEntrySide" NOT NULL DEFAULT 'EITHER';

-- CreateTable
CREATE TABLE "ClubOfficial" (
    "id" TEXT NOT NULL,
    "role" "ClubOfficialRole" NOT NULL DEFAULT 'CLUB_ADMIN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "userId" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,

    CONSTRAINT "ClubOfficial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamOfficial" (
    "id" TEXT NOT NULL,
    "role" "TeamOfficialRole" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "userId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,

    CONSTRAINT "TeamOfficial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeagueInvite" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "teamId" TEXT,
    "teamRole" "TeamOfficialRole",
    "clubRole" "ClubOfficialRole",
    "invitedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "acceptedById" TEXT,
    "revokedAt" TIMESTAMP(3),
    "clubId" TEXT,

    CONSTRAINT "LeagueInvite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClubOfficial_userId_idx" ON "ClubOfficial"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ClubOfficial_clubId_userId_role_key" ON "ClubOfficial"("clubId", "userId", "role");

-- CreateIndex
CREATE INDEX "TeamOfficial_userId_idx" ON "TeamOfficial"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "TeamOfficial_teamId_userId_role_key" ON "TeamOfficial"("teamId", "userId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "LeagueInvite_tokenHash_key" ON "LeagueInvite"("tokenHash");

-- CreateIndex
CREATE INDEX "LeagueInvite_email_createdAt_idx" ON "LeagueInvite"("email", "createdAt");

-- CreateIndex
CREATE INDEX "LeagueInvite_teamId_idx" ON "LeagueInvite"("teamId");

-- CreateIndex
CREATE INDEX "LeagueInvite_clubId_idx" ON "LeagueInvite"("clubId");

-- AddForeignKey
ALTER TABLE "ClubOfficial" ADD CONSTRAINT "ClubOfficial_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubOfficial" ADD CONSTRAINT "ClubOfficial_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "LeagueClub"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamOfficial" ADD CONSTRAINT "TeamOfficial_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamOfficial" ADD CONSTRAINT "TeamOfficial_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeagueInvite" ADD CONSTRAINT "LeagueInvite_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "LeagueClub"("id") ON DELETE CASCADE ON UPDATE CASCADE;

