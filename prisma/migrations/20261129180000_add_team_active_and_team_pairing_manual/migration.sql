-- Arbiter flexibility, Phase 2 (docs/plans/arbiter-flexibility.md).
-- Impact: every row and column survives; both columns are constant-default
-- adds, recorded in the catalog only on PostgreSQL 16 (no table rewrite, no
-- backfill). Lock: a brief ACCESS EXCLUSIVE per table for the catalog change.
-- Rollback: ALTER TABLE "Team" DROP COLUMN "active";
--           ALTER TABLE "TeamPairing" DROP COLUMN "isManual";

-- AlterTable
ALTER TABLE "Team" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "TeamPairing" ADD COLUMN     "isManual" BOOLEAN NOT NULL DEFAULT false;
