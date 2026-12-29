-- Arbiter flexibility, Phase 3 (docs/plans/arbiter-flexibility.md): the type
-- of a tournament can change mid-event. Every conversion leaves a
-- TOURNAMENT_TYPE_CONVERTED audit entry, and every round records the system
-- that paired it (Round.pairingSystem), so the round list can show which
-- system paired each round of a converted tournament.
--
-- Impact: every row and column survives unchanged; no backfill (existing
-- rounds keep pairingSystem NULL and show nothing).
-- ALTER TYPE ... ADD VALUE is catalog-only (no table scan, a brief lock on
-- the type). ADD COLUMN of a nullable column without a default is
-- metadata-only on PostgreSQL 16: a brief ACCESS EXCLUSIVE on "Round" for
-- the catalog change, no rewrite.
-- Rollback: ALTER TABLE "Round" DROP COLUMN "pairingSystem";
--           the enum value stays (Postgres cannot drop one; unused it is harmless).
-- Standalone statements, no BEGIN/COMMIT (see 20260527205021).
ALTER TYPE "AuditEventType" ADD VALUE IF NOT EXISTS 'TOURNAMENT_TYPE_CONVERTED';

-- AlterTable
ALTER TABLE "Round" ADD COLUMN     "pairingSystem" "StagePairingSystem";
