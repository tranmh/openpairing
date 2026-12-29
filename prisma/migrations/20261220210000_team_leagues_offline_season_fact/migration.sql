-- Team leagues, Phase 6 review m1 (docs/plans/team-leagues.md, "Phase 6 review
-- fixes"): a division checked out to the offline binary keeps the fact that it
-- is a division of a league season, so its own public pages (division,
-- statistics, team, match card, their JSON, the kiosk match day) and its table
-- rule (open rounds count their decided matches) work on the laptop, which
-- holds no season.
--
-- What survives: every row of every table, every column and value.
-- What changes: "Tournament" gets one nullable column "remoteLeagueSeason"
--   (the binary's copy of the online fact, written by the checkout import;
--   NULL on the server, never read there). No default, no backfill, no rewrite.
-- Locks: ALTER TABLE ... ADD COLUMN of a nullable column without a default is
--   catalog-only (PostgreSQL >= 11): ACCESS EXCLUSIVE on "Tournament" for
--   milliseconds, no table scan.
-- Rollback: ALTER TABLE "Tournament" DROP COLUMN "remoteLeagueSeason";
--   then `prisma migrate resolve --rolled-back 20261220210000_team_leagues_offline_season_fact`.
--   Nothing online is lost; a binary loses the fact until its next checkout.

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN "remoteLeagueSeason" BOOLEAN;
