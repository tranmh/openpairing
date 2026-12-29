-- Altbach day FINDING-15 (docs/plans/altbach-day-findings.md): the side a
-- board's white player sat for when the board was seated. The match score was
-- recomputed from the CURRENT home roster on every result entry, so a roster
-- change after a played board gave that board's point to the other team.
--
-- Impact: every row and column survives. Every existing board gets the side
-- the current rosters imply — the same inference the code used so far, now
-- with both rosters: white on the home roster → home; white on the away
-- roster → away; else black on the away roster → home; black on the home
-- roster → away; a team bye's board → home; else NULL (the readers fall back
-- to the same inference, `boardWhiteIsHome` in src/lib/pairing/team-score.ts).
-- Stored match scores are not touched.
-- Locks: the ADD COLUMN (nullable, no default) is catalog-only, a brief
-- ACCESS EXCLUSIVE; the UPDATE takes ROW EXCLUSIVE and writes a new version of
-- every BoardPairing row (one pass; boards are tens to hundreds per team
-- tournament, seconds for 10^5 rows). Writers of BoardPairing wait for the
-- UPDATE; readers are not blocked.
-- Rollback: ALTER TABLE "BoardPairing" DROP COLUMN "whiteIsHome";
--           (and DELETE FROM "_prisma_migrations" WHERE migration_name =
--           '20261203130000_add_board_pairing_white_is_home';) — together with
--           the code that writes the column.

-- AlterTable
ALTER TABLE "BoardPairing" ADD COLUMN "whiteIsHome" BOOLEAN;

-- Backfill
UPDATE "BoardPairing" AS bp
SET "whiteIsHome" = CASE
  WHEN EXISTS (SELECT 1 FROM "TeamMember" tm WHERE tm."playerId" = bp."whitePlayerId" AND tm."teamId" = tp."homeTeamId") THEN TRUE
  WHEN tp."awayTeamId" IS NOT NULL
   AND EXISTS (SELECT 1 FROM "TeamMember" tm WHERE tm."playerId" = bp."whitePlayerId" AND tm."teamId" = tp."awayTeamId") THEN FALSE
  WHEN bp."blackPlayerId" IS NOT NULL AND tp."awayTeamId" IS NOT NULL
   AND EXISTS (SELECT 1 FROM "TeamMember" tm WHERE tm."playerId" = bp."blackPlayerId" AND tm."teamId" = tp."awayTeamId") THEN TRUE
  WHEN bp."blackPlayerId" IS NOT NULL
   AND EXISTS (SELECT 1 FROM "TeamMember" tm WHERE tm."playerId" = bp."blackPlayerId" AND tm."teamId" = tp."homeTeamId") THEN FALSE
  WHEN tp."awayTeamId" IS NULL THEN TRUE
  ELSE NULL
END
FROM "TeamPairing" AS tp
WHERE tp.id = bp."teamPairingId";
