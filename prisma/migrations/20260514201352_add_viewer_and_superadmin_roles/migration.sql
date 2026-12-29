-- Add VIEWER (reserved stub for the upcoming read-only role) and SUPER_ADMIN
-- (system-level role: only one allowed to promote others into the admin tier
-- and the only role with access to /api/admin/system + the backup-purge job).
--
-- Postgres-safe: ALTER TYPE ADD VALUE is non-rewriting. ADD VALUE statements
-- cannot run inside a transaction in older Postgres; the canonical Prisma
-- workaround is to wrap them in standalone statements so the executor
-- auto-commits between them. We deliberately do NOT BEGIN/COMMIT here.
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'SUPER_ADMIN';
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'VIEWER';

-- Promote the legacy bootstrap admin(s) so the route gating that was added
-- alongside this migration (/api/admin/system, /api/admin/jobs/backup-purge,
-- promote-to-ADMIN) doesn't lock the system-admin out of their own console
-- on the next deploy.
--
-- Implementation note: isSystemAdmin has historically been the single
-- "you-are-the-bootstrap-row" signal. Every row that carries it gets the
-- new SUPER_ADMIN role; ordinary ADMINs created via the user-management UI
-- (which never sets isSystemAdmin) stay as plain ADMIN.
UPDATE "User" SET "role" = 'SUPER_ADMIN' WHERE "isSystemAdmin" = true;
