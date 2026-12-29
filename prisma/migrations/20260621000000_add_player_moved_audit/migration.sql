-- Add PLAYER_MOVED audit event type for the "move player(s) between two
-- tournaments in the same event (both pre-start)" flow. The move endpoint
-- writes two audit entries of this type (one per tournament), so the enum
-- value must exist before that code runs in production.
--
-- Postgres-safe: ALTER TYPE ADD VALUE is non-rewriting (no table scan, no row
-- locks, no data change). ADD VALUE cannot run inside a transaction in older
-- Postgres; the canonical Prisma workaround is a standalone statement so the
-- executor auto-commits. We deliberately do NOT BEGIN/COMMIT here.
ALTER TYPE "AuditEventType" ADD VALUE IF NOT EXISTS 'PLAYER_MOVED';
