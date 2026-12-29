-- Team leagues, final review B3 (docs/plans/team-leagues.md, "Final review
-- fixes"): a club admin's reach over a team and over the club's squad list of
-- a season exists only where the division's director delegated the team to
-- the club's admins explicitly. Linking a team to a club grants nothing.
--
-- What survives: every row of every table, every column and value.
-- What changes: "Team" gets one column "clubAdminsDelegated" BOOLEAN NOT NULL
--   DEFAULT false: every existing team is not delegated (the club admins of
--   existing clubs lose their reach until a director ticks the box; the
--   feature is not deployed yet, so no grant in production is affected).
-- Locks: ALTER TABLE ... ADD COLUMN with a constant default is catalog-only
--   (PostgreSQL >= 11, the default is stored in the catalog, no rewrite):
--   ACCESS EXCLUSIVE on "Team" for milliseconds, no table scan.
-- Rollback: ALTER TABLE "Team" DROP COLUMN "clubAdminsDelegated";
--   then `prisma migrate resolve --rolled-back 20261220220000_team_leagues_club_admin_delegation`.
--   Rolled back, the old code ignores delegation (the Phase 5 rule).

-- AlterTable
ALTER TABLE "Team" ADD COLUMN "clubAdminsDelegated" BOOLEAN NOT NULL DEFAULT false;
