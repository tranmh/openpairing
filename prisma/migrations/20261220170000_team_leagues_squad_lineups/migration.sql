-- Team leagues, Phase 4 (docs/plans/team-leagues.md): squad lists and
-- per-match lineups.
--
-- What survives: every row of every table, every existing column and value.
-- What changes: additive only.
--   Event: squadDeadline, participationDeadline, squadGuestQuota,
--     squadLockInAppearances, squadMaxRosters — nullable, NULL for every
--     event (no squad rule).
--   Tournament: leagueLineups — NOT NULL DEFAULT false (a constant default:
--     catalog-only since PostgreSQL 11, no table rewrite; every tournament
--     keeps building boards from its team members, as today);
--     leagueLineupRules — nullable TEXT (JSON text), NULL (the default rules).
--   Team: participationConfirmedAt, squadSnapshot — nullable, NULL.
--   Player: squadEntryId — nullable, NULL (no player comes from a squad list
--     yet); no index (every read filters by tournamentId first).
--   New enums SquadEntryStatus, LineupSide; new tables SquadEntry and
--     MatchLineup (empty).
-- Locks: ADD COLUMN takes ACCESS EXCLUSIVE on Event / Tournament / Team /
--   Player for a catalog-only change (milliseconds; Player is the largest
--   table, no rewrite and no scan). The indexes and foreign keys are on the
--   two new, empty tables; their foreign keys take SHARE ROW EXCLUSIVE on
--   Event, LeagueClub, User, Tournament and TeamPairing for a validation of
--   an empty table (no scan of the referenced table's rows). Well under a
--   second in total.
-- Rollback: drop what was added —
--   DROP TABLE "MatchLineup"; DROP TABLE "SquadEntry";
--   DROP TYPE "LineupSide"; DROP TYPE "SquadEntryStatus";
--   ALTER TABLE "Player" DROP COLUMN "squadEntryId";
--   ALTER TABLE "Team" DROP COLUMN "participationConfirmedAt", DROP COLUMN "squadSnapshot";
--   ALTER TABLE "Tournament" DROP COLUMN "leagueLineups", DROP COLUMN "leagueLineupRules";
--   ALTER TABLE "Event" DROP COLUMN "squadDeadline", DROP COLUMN "participationDeadline",
--     DROP COLUMN "squadGuestQuota", DROP COLUMN "squadLockInAppearances", DROP COLUMN "squadMaxRosters";
--   then `npx prisma migrate resolve --rolled-back 20261220170000_team_leagues_squad_lineups`.
--   Only the squad lists, lineups and participation confirmations written
--   since are lost; the boards built from lineups stay (they are BoardPairing
--   rows) and the Player rows materialised from a squad list stay players.
-- CreateEnum
CREATE TYPE "SquadEntryStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "LineupSide" AS ENUM ('HOME', 'AWAY');

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "participationDeadline" TIMESTAMP(3),
ADD COLUMN     "squadDeadline" TIMESTAMP(3),
ADD COLUMN     "squadGuestQuota" INTEGER,
ADD COLUMN     "squadLockInAppearances" INTEGER,
ADD COLUMN     "squadMaxRosters" INTEGER;

-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "squadEntryId" TEXT;

-- AlterTable
ALTER TABLE "Team" ADD COLUMN     "participationConfirmedAt" TIMESTAMP(3),
ADD COLUMN     "squadSnapshot" JSONB;

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "leagueLineupRules" TEXT,
ADD COLUMN     "leagueLineups" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "SquadEntry" (
    "id" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "birthDate" TIMESTAMP(3),
    "fideId" TEXT,
    "nationalId" TEXT,
    "pkz" TEXT,
    "dwzIndex" INTEGER,
    "email" TEXT,
    "title" TEXT,
    "federation" TEXT,
    "sex" TEXT,
    "ratingNational" INTEGER NOT NULL DEFAULT 0,
    "ratingInternational" INTEGER NOT NULL DEFAULT 0,
    "teamNumber" INTEGER,
    "isGuest" BOOLEAN NOT NULL DEFAULT false,
    "validFrom" TIMESTAMP(3),
    "validUntil" TIMESTAMP(3),
    "status" "SquadEntryStatus" NOT NULL DEFAULT 'PENDING',
    "approvedAt" TIMESTAMP(3),
    "lateEntry" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "eventId" TEXT NOT NULL,
    "leagueClubId" TEXT NOT NULL,
    "approvedById" TEXT,

    CONSTRAINT "SquadEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchLineup" (
    "id" TEXT NOT NULL,
    "side" "LineupSide" NOT NULL,
    "entries" JSONB NOT NULL,
    "acceptedRules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "submittedById" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "teamPairingId" TEXT NOT NULL,

    CONSTRAINT "MatchLineup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SquadEntry_eventId_leagueClubId_rank_idx" ON "SquadEntry"("eventId", "leagueClubId", "rank");

-- CreateIndex
CREATE INDEX "SquadEntry_leagueClubId_idx" ON "SquadEntry"("leagueClubId");

-- CreateIndex
CREATE INDEX "SquadEntry_approvedById_idx" ON "SquadEntry"("approvedById");

-- CreateIndex
CREATE INDEX "MatchLineup_tournamentId_idx" ON "MatchLineup"("tournamentId");

-- CreateIndex
CREATE UNIQUE INDEX "MatchLineup_teamPairingId_side_key" ON "MatchLineup"("teamPairingId", "side");

-- AddForeignKey
ALTER TABLE "SquadEntry" ADD CONSTRAINT "SquadEntry_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadEntry" ADD CONSTRAINT "SquadEntry_leagueClubId_fkey" FOREIGN KEY ("leagueClubId") REFERENCES "LeagueClub"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadEntry" ADD CONSTRAINT "SquadEntry_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchLineup" ADD CONSTRAINT "MatchLineup_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchLineup" ADD CONSTRAINT "MatchLineup_teamPairingId_fkey" FOREIGN KEY ("teamPairingId") REFERENCES "TeamPairing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

