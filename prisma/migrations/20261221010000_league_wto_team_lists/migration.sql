-- League WTO port, phases 2 + 3 (docs/plans/league-wto-port.md; rule text
-- docs/plans/league-wto-rules.md): the team lists of SVW WTO § 12 (1) / (3)
-- and the joint teams (Spielgemeinschaften) of § 7.
--
-- What survives: every row of every table, every value. Nothing is updated.
-- What changes:
--   1. "SquadEntry" gets "reserveTeamNumber" and "reserveRank" (INTEGER,
--      nullable, no default): the one other team of the club an entry is a
--      reserve of, and its place among that team's reserves. Existing entries
--      get NULL = no reserve place (a regular of "teamNumber", or — with
--      "teamNumber" NULL — on no team's list; the director gives them a team).
--   2. "Team" gets "secondLeagueClubId" (TEXT, nullable; foreign key to
--      "LeagueClub", ON DELETE SET NULL) and its index: the second club of a
--      joint team. Existing teams get NULL = no joint team.
--   Non-league tournaments: no value of theirs changes (the new Team column
--   is NULL for every team).
-- Locks: ADD COLUMN nullable without default is catalog-only (ACCESS
--   EXCLUSIVE on "SquadEntry" / "Team" for milliseconds, no rewrite).
--   CREATE INDEX on "Team" takes a SHARE lock (writes to "Team" wait while
--   the index builds: well under a second at the production row count).
--   ADD CONSTRAINT … FOREIGN KEY validates against an all-NULL column
--   (SHARE ROW EXCLUSIVE on "Team" and "LeagueClub", milliseconds).
-- Rollback (forward-fix preferred): ALTER TABLE "Team" DROP COLUMN
--   "secondLeagueClubId"; ALTER TABLE "SquadEntry" DROP COLUMN
--   "reserveTeamNumber", DROP COLUMN "reserveRank"; then
--   `prisma migrate resolve --rolled-back 20261221010000_league_wto_team_lists`
--   (before the phase-1 migration, newest first). The dropped values (reserve
--   places, second clubs) are in the pre-deploy backup only.
-- Offline binary: the migration head moves; an older binary updates before it
--   syncs (as with every migration).

-- AlterTable
ALTER TABLE "SquadEntry" ADD COLUMN     "reserveRank" INTEGER,
ADD COLUMN     "reserveTeamNumber" INTEGER;

-- AlterTable
ALTER TABLE "Team" ADD COLUMN     "secondLeagueClubId" TEXT;

-- CreateIndex
CREATE INDEX "Team_secondLeagueClubId_idx" ON "Team"("secondLeagueClubId");

-- AddForeignKey
ALTER TABLE "Team" ADD CONSTRAINT "Team_secondLeagueClubId_fkey" FOREIGN KEY ("secondLeagueClubId") REFERENCES "LeagueClub"("id") ON DELETE SET NULL ON UPDATE CASCADE;
