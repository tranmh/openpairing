-- Team leagues, Phase 6 (docs/plans/team-leagues.md, "Phase 6 result"):
-- the division setting "minimum games" of the public player statistics.
--
-- What survives: every row of every table, every column and value.
-- What changes: "Tournament" gets one nullable column
--   "leagueStatsMinGames" (NULL = the default rule: half the rounds the
--   table counts, rounded up). No default, no backfill, no rewrite.
-- Locks: ALTER TABLE ... ADD COLUMN of a nullable column without a default is
--   catalog-only (PostgreSQL >= 11): ACCESS EXCLUSIVE on "Tournament" for
--   milliseconds, no table scan.
-- Rollback: ALTER TABLE "Tournament" DROP COLUMN "leagueStatsMinGames";
--   then `prisma migrate resolve --rolled-back 20261220200000_team_leagues_stats_min_games`.
--   Only the minimum-games values set since are lost.

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN "leagueStatsMinGames" INTEGER;
