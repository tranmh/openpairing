-- Team leagues, Phase 2 (docs/plans/team-leagues.md): season, divisions, clubs.
--
-- What survives: every row of every table, every existing column and value.
-- What changes: additive only. New enum "EventKind"; new columns
--   Event.kind (NOT NULL DEFAULT 'STANDARD': a constant default, catalog-only
--   since PostgreSQL 11, no table rewrite; every existing event is STANDARD),
--   Event.seasonLabel, Event.previousSeasonId,
--   Tournament.leagueLevel / promotionSlots / relegationSlots /
--   leagueStrikeWithdrawnPercent / parentDivisionId,
--   Team.leagueClubId / clubTeamNumber — all nullable, NULL for every existing
--   row (no backfill: an existing event is no season, an existing tournament no
--   division, an existing team in no club); new tables LeagueClub, ClubVenue.
-- Locks: ADD COLUMN takes ACCESS EXCLUSIVE on Event / Tournament / Team for a
--   catalog-only change (milliseconds). The indexes on Tournament / Team take a
--   SHARE lock (writes wait) for one scan of the table; the foreign keys take
--   SHARE ROW EXCLUSIVE and validate all-NULL columns (one scan). Production
--   size (thousands of tournaments, tens of thousands of teams): well under a
--   second in total.
-- Rollback: drop what was added —
--   ALTER TABLE "Team" DROP COLUMN "leagueClubId", DROP COLUMN "clubTeamNumber";
--   ALTER TABLE "Tournament" DROP COLUMN "leagueLevel", DROP COLUMN "promotionSlots",
--     DROP COLUMN "relegationSlots", DROP COLUMN "leagueStrikeWithdrawnPercent",
--     DROP COLUMN "parentDivisionId";
--   ALTER TABLE "Event" DROP COLUMN "kind", DROP COLUMN "seasonLabel", DROP COLUMN "previousSeasonId";
--   DROP TABLE "ClubVenue"; DROP TABLE "LeagueClub"; DROP TYPE "EventKind";
--   then `npx prisma migrate resolve --rolled-back 20261219200000_team_leagues_season_divisions_clubs`.
--   Only the league data written since is lost.

-- CreateEnum
CREATE TYPE "EventKind" AS ENUM ('STANDARD', 'LEAGUE_SEASON');

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "kind" "EventKind" NOT NULL DEFAULT 'STANDARD',
ADD COLUMN     "previousSeasonId" TEXT,
ADD COLUMN     "seasonLabel" TEXT;

-- AlterTable
ALTER TABLE "Team" ADD COLUMN     "clubTeamNumber" INTEGER,
ADD COLUMN     "leagueClubId" TEXT;

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "leagueLevel" INTEGER,
ADD COLUMN     "leagueStrikeWithdrawnPercent" INTEGER,
ADD COLUMN     "parentDivisionId" TEXT,
ADD COLUMN     "promotionSlots" INTEGER,
ADD COLUMN     "relegationSlots" INTEGER;

-- CreateTable
CREATE TABLE "LeagueClub" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortName" TEXT,
    "zps" TEXT,
    "contactName" TEXT,
    "contactEmail" TEXT,
    "contactPhone" TEXT,
    "website" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT NOT NULL,

    CONSTRAINT "LeagueClub_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClubVenue" (
    "id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "city" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "clubId" TEXT NOT NULL,

    CONSTRAINT "ClubVenue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeagueClub_createdById_idx" ON "LeagueClub"("createdById");

-- CreateIndex
CREATE INDEX "LeagueClub_name_idx" ON "LeagueClub"("name");

-- CreateIndex
CREATE INDEX "LeagueClub_zps_idx" ON "LeagueClub"("zps");

-- CreateIndex
CREATE UNIQUE INDEX "ClubVenue_clubId_number_key" ON "ClubVenue"("clubId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Event_previousSeasonId_key" ON "Event"("previousSeasonId");

-- CreateIndex
CREATE INDEX "Team_leagueClubId_idx" ON "Team"("leagueClubId");

-- CreateIndex
CREATE INDEX "Tournament_parentDivisionId_idx" ON "Tournament"("parentDivisionId");

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_previousSeasonId_fkey" FOREIGN KEY ("previousSeasonId") REFERENCES "Event"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tournament" ADD CONSTRAINT "Tournament_parentDivisionId_fkey" FOREIGN KEY ("parentDivisionId") REFERENCES "Tournament"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Team" ADD CONSTRAINT "Team_leagueClubId_fkey" FOREIGN KEY ("leagueClubId") REFERENCES "LeagueClub"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeagueClub" ADD CONSTRAINT "LeagueClub_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubVenue" ADD CONSTRAINT "ClubVenue_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "LeagueClub"("id") ON DELETE CASCADE ON UPDATE CASCADE;

