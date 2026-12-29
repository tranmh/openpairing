-- League WTO port, phase 5 (docs/plans/league-wto-port.md; rule text
-- docs/plans/league-wto-rules.md): a team withdrawn from a round robin after
-- the start (SVW WTO § 8 (2)). Below the threshold its matches are struck
-- (no write, as before); at or above it the matches it did not finish are
-- written lost by forfeit — and these flags say which rows that write made,
-- so a reinstatement resets exactly them.
--
-- What survives: every row of every table, every value. Nothing is updated.
-- What changes:
--   1. "BoardPairing" gets "withdrawalForfeit" (BOOLEAN NOT NULL DEFAULT
--      false): the board's forfeit was written by the withdrawal treatment.
--   2. "TeamPairing" gets "withdrawalForfeit" (BOOLEAN NOT NULL DEFAULT
--      false): the match was scored lost by forfeit by that treatment (also
--      a lineup division's match without boards, scored by its score alone).
--   Existing rows read false = nothing written by a withdrawal (no such
--   write existed before this migration).
--   Non-league tournaments: no value of theirs changes; the flag stays false.
-- Locks: ADD COLUMN with a constant (non-volatile) default is catalog-only on
--   PostgreSQL >= 11 (the default is stored in pg_attribute, no table
--   rewrite): ACCESS EXCLUSIVE on "BoardPairing" and "TeamPairing" for
--   milliseconds each, whatever their size.
-- Rollback (forward-fix preferred): ALTER TABLE "BoardPairing" DROP COLUMN
--   "withdrawalForfeit"; ALTER TABLE "TeamPairing" DROP COLUMN
--   "withdrawalForfeit"; then
--   `prisma migrate resolve --rolled-back 20261221030000_league_wto_withdrawal`
--   (newest first). Forfeits a withdrawal wrote stay as entered results (the
--   flags that let a reinstatement reset them are lost; the pre-deploy backup
--   has none).
-- Offline binary: the migration head moves; an older binary updates before it
--   syncs (as with every migration).

-- AlterTable
ALTER TABLE "BoardPairing" ADD COLUMN     "withdrawalForfeit" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "TeamPairing" ADD COLUMN     "withdrawalForfeit" BOOLEAN NOT NULL DEFAULT false;
