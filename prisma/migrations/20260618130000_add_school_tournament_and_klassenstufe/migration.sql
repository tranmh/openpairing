-- School tournament (Schülerturnier / SSGT) support.
--
-- Migration impact:
--   * Additive only — two new columns, no data rewrite, no backfill.
--   * `Tournament.isSchoolTournament` defaults to false, so every existing
--     tournament keeps its current (non-school) behaviour.
--   * `Player.klassenstufe` is nullable; existing players read as NULL until
--     edited. Lock is a brief ACCESS EXCLUSIVE for the metadata-only ADD
--     COLUMN (Postgres adds a nullable / constant-default column without a
--     full table rewrite).
--   * Rollback: DROP COLUMN "isSchoolTournament" / "klassenstufe".

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN "isSchoolTournament" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Player" ADD COLUMN "klassenstufe" TEXT;
