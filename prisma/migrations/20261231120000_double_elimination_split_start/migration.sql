-- Double elimination: half of the field may start in the lower bracket
-- (docs/plans/double-elimination.md).
--
-- What survives: every row of every table, every value. Nothing is updated.
-- What changes: "Tournament" gets one column with a constant default,
--   "koAllStartUpper" (true: everybody starts in the upper bracket, as before).
--   Who starts where, when the director changes it by hand, is kept in the
--   existing column "Player"."koBracket" (unused until now, NULL everywhere).
-- Locks: ADD COLUMN with a constant default is catalog-only on PostgreSQL
--   >= 11 (no table rewrite): ACCESS EXCLUSIVE on "Tournament" for milliseconds.
-- Rollback (forward-fix preferred): drop the column, then
--   `prisma migrate resolve --rolled-back 20261231120000_double_elimination_split_start`.
--   Not while a tournament with a split start is being played.
-- Offline binary: the migration head moves; an older binary updates before it
--   syncs (as with every migration).

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "koAllStartUpper" BOOLEAN NOT NULL DEFAULT true;
