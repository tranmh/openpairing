-- Encounters in the individual Swiss system: two opponents play several games
-- in one round (docs/plans/swiss-encounters.md).
--
-- What survives: every row of every table, every value. Nothing is updated.
-- What changes:
--   1. Two new enum types, "EncounterMode" and "EncounterScoring".
--   2. "TiebreakType" gets ENCOUNTER_GAME_DIFFERENCE (no row uses it: the
--      standings calculator adds that column itself).
--   3. "Tournament" gets seven columns, all with constant defaults.
--      "encounterGames" = 1 means one game per round: existing tournaments
--      read, pair and score exactly as before.
--   4. "Pairing" gets the nullable "encounterResults" (JSONB): NULL for every
--      existing pairing and for every pairing outside an encounter round.
-- Locks: ADD COLUMN with a constant default, or nullable, is catalog-only on
--   PostgreSQL >= 11 (no table rewrite): ACCESS EXCLUSIVE on "Tournament" and
--   "Pairing" for milliseconds each. ALTER TYPE ... ADD VALUE does not lock
--   tables; the new value is not used in this migration.
-- Rollback (forward-fix preferred): drop the eight columns and the two new
--   enum types, then
--   `prisma migrate resolve --rolled-back 20261230120000_swiss_encounters`.
--   Single-game results of encounters are lost then (the outcome in "result"
--   stays). An enum value cannot be dropped in PostgreSQL; the unused
--   ENCOUNTER_GAME_DIFFERENCE does no harm.
-- Offline binary: the migration head moves; an older binary updates before it
--   syncs (as with every migration).

-- CreateEnum
CREATE TYPE "EncounterMode" AS ENUM ('FIXED_GAMES', 'BEST_OF');

-- CreateEnum
CREATE TYPE "EncounterScoring" AS ENUM ('GAMES', 'MATCH', 'MATCH_THEN_GAME_DIFFERENCE');

-- AlterEnum
ALTER TYPE "TiebreakType" ADD VALUE 'ENCOUNTER_GAME_DIFFERENCE';

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "encounterDrawsAllowed" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "encounterGames" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "encounterMode" "EncounterMode" NOT NULL DEFAULT 'FIXED_GAMES',
ADD COLUMN     "encounterPointsDraw" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
ADD COLUMN     "encounterPointsLoss" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "encounterPointsWin" DOUBLE PRECISION NOT NULL DEFAULT 1,
ADD COLUMN     "encounterScoring" "EncounterScoring" NOT NULL DEFAULT 'GAMES';

-- AlterTable
ALTER TABLE "Pairing" ADD COLUMN     "encounterResults" JSONB;
