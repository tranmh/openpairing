-- Add ROUND_REOPENED audit event type for the "reopen a completed round to
-- correct a wrong result" flow. The reopen endpoint writes an audit entry of
-- this type, so the enum value must exist before that code runs in production.
--
-- Postgres-safe: ALTER TYPE ADD VALUE is non-rewriting (no table scan, no row
-- locks, no data change). ADD VALUE cannot run inside a transaction in older
-- Postgres; the canonical Prisma workaround is a standalone statement so the
-- executor auto-commits. We deliberately do NOT BEGIN/COMMIT here.
ALTER TYPE "AuditEventType" ADD VALUE IF NOT EXISTS 'ROUND_REOPENED';
