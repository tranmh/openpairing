-- The tournament-completed mail (docs/plans/player-journey-bundle.md, C1)
-- selects finished tournaments by when they finished: Tournament.completedAt,
-- written by the writers of COMPLETED and set back to NULL when the status
-- leaves COMPLETED; imports and copies never set it. The arbiter's "send now"
-- is audited with its own, non-public event type.
--
-- Impact:
--   Survives: every row and column.
--   Changes: one nullable column added, existing rows hold NULL (so no
--     tournament finished before this ships is ever mailed automatically);
--     the AuditEventType catalogue gains TOURNAMENT_COMPLETED_MAIL_SENT, no
--     backfill.
--   Lock: ACCESS EXCLUSIVE on "Tournament" for a metadata-only change,
--     milliseconds, no table rewrite; a brief lock on the enum type.
--   Rollback: ALTER TABLE "Tournament" DROP COLUMN "completedAt"; (the mail
--     job then needs the code reverted too). The enum value stays (PostgreSQL
--     cannot drop one; unused it is harmless).
-- Standalone statements, no BEGIN/COMMIT; the new enum value is not used
-- here (precedent: 20261129220000_add_round_pairing_system_and_type_converted_audit).
ALTER TYPE "AuditEventType" ADD VALUE IF NOT EXISTS 'TOURNAMENT_COMPLETED_MAIL_SENT';

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN "completedAt" TIMESTAMP(3);
