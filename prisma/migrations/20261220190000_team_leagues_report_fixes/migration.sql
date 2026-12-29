-- Team leagues, Phase 5 review fixes (docs/plans/team-leagues.md, "Phase 5
-- review fixes").
--
-- What survives: every row of every table, every column and value. No data
-- is rewritten (review M2 needs no backfill: the report columns exist only
-- on this branch's Phase 5 migration, so every match written before it is
-- OPEN; a complete OPEN match counts as decided by its boards, and a captain
-- cannot enter over its results — REPORT_RESULTS_BY_DIRECTOR, in code).
-- What changes:
--   LeagueInvite: a new index ("invitedById", "createdAt") for the
--     per-inviter invitation limit (review m5).
--   ResultDispute: a CHECK that exactly one raiser is set — a player (portal)
--     or a user (a league team official) (review m23). Every existing row
--     satisfies it: before Phase 5 "raisedByPlayerId" was NOT NULL; a
--     captain dispute writes "raisedByUserId" and no player; the erasure
--     blanks a captain dispute's text and keeps "raisedByUserId"; a player's
--     deletion cascades to the row.
-- Locks:
--   CREATE INDEX: SHARE on "LeagueInvite" for the build (blocks writes to
--     that table only; milliseconds — a small table).
--   ADD CONSTRAINT ... NOT VALID: ACCESS EXCLUSIVE on "ResultDispute" for a
--     catalog-only change (no scan). VALIDATE CONSTRAINT: SHARE UPDATE
--     EXCLUSIVE while it scans "ResultDispute" (reads and writes continue).
--     A violating row would fail the VALIDATE (none expected; the migration
--     then rolls back as a whole).
-- Rollback:
--   DROP INDEX "LeagueInvite_invitedById_createdAt_idx";
--   ALTER TABLE "ResultDispute" DROP CONSTRAINT "ResultDispute_one_raiser_check";

-- CreateIndex
CREATE INDEX "LeagueInvite_invitedById_createdAt_idx" ON "LeagueInvite"("invitedById", "createdAt");

-- Exactly one raiser per dispute (not expressible in schema.prisma).
ALTER TABLE "ResultDispute"
  ADD CONSTRAINT "ResultDispute_one_raiser_check"
  CHECK ((("raisedByPlayerId" IS NOT NULL)::int + ("raisedByUserId" IS NOT NULL)::int) = 1) NOT VALID;
ALTER TABLE "ResultDispute" VALIDATE CONSTRAINT "ResultDispute_one_raiser_check";
