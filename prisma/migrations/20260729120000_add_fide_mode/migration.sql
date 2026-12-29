-- FIDE Mode — hard lock with irreversible break-glass
-- (docs/plans/fide-endorsement.md, Workstream A).
--
-- Migration impact:
--   Survives: every existing row of every table, byte-for-byte. All existing
--             tournaments get "fideMode" = 'NONE', which is exactly today's
--             behavior everywhere (no lock, TRF stamps "FIDE-Mode: NO").
--   Changes:  new enum "FideModeStatus" (NONE | ACTIVE | REVOKED); two new
--             "Tournament" columns:
--               "fideMode"          NOT NULL DEFAULT 'NONE' — PG16 fast
--                                   default, catalog-only, no table rewrite;
--               "fideModeRevokedAt" nullable timestamp, set exactly once by a
--                                   break-glass revoke.
--             Two new "AuditEventType" values:
--               FIDE_MODE_ENABLED — arbiter switched a Swiss tournament to
--                                   FIDE mode before round 1;
--               FIDE_MODE_REVOKED — break-glass on a blocked action
--                                   irreversibly revoked the mode.
--   Lock:     ACCESS EXCLUSIVE on "Tournament" for the metadata-only ADD
--             COLUMN (sub-millisecond, no rewrite thanks to the constant
--             default) and on the enum types for the catalog writes.
--             ALTER TYPE ... ADD VALUE is non-rewriting: no table scan, no
--             row locks, no index rebuild.
--   Rollback: ALTER TABLE "Tournament" DROP COLUMN "fideMode",
--             DROP COLUMN "fideModeRevokedAt"; DROP TYPE "FideModeStatus";
--             then `npx prisma migrate resolve --rolled-back
--             20260729120000_add_fide_mode`. PostgreSQL cannot drop single
--             enum values, so the two unused "AuditEventType" labels stay in
--             place (harmless — nothing reads a value no row carries).
--
-- Postgres-safe form: no BEGIN/COMMIT — each ADD VALUE must be its own
-- auto-committed statement (they cannot share a transaction on older
-- Postgres), exactly like
-- prisma/migrations/20260726090000_add_stage_transition_audit_events.

-- CreateEnum
CREATE TYPE "FideModeStatus" AS ENUM ('NONE', 'ACTIVE', 'REVOKED');

-- AlterTable
ALTER TABLE "Tournament"
  ADD COLUMN "fideMode" "FideModeStatus" NOT NULL DEFAULT 'NONE',
  ADD COLUMN "fideModeRevokedAt" TIMESTAMP(3);

-- AlterEnum
ALTER TYPE "AuditEventType" ADD VALUE IF NOT EXISTS 'FIDE_MODE_ENABLED';

-- AlterEnum
ALTER TYPE "AuditEventType" ADD VALUE IF NOT EXISTS 'FIDE_MODE_REVOKED';
