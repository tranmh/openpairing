-- Explained blocks (docs/plans/arbiter-flexibility.md, Phase 1): an arbiter
-- who acknowledges an overridable block (reopen a completed tournament, one
-- more round than planned, an unsorted starting list) leaves a
-- BLOCK_OVERRIDDEN entry; a stuck round completed by force leaves
-- ROUND_STATUS_FORCED.
--
-- Impact: every row survives; no column, default or backfill changes.
-- ALTER TYPE ... ADD VALUE is non-rewriting (no table scan, catalog-only, a
-- brief lock on the type). Rollback: none, forward-fix only (Postgres cannot
-- drop an enum value; the values stay unused if the feature is reverted).
-- Standalone statements, no BEGIN/COMMIT (see 20260527205021).
ALTER TYPE "AuditEventType" ADD VALUE IF NOT EXISTS 'BLOCK_OVERRIDDEN';
ALTER TYPE "AuditEventType" ADD VALUE IF NOT EXISTS 'ROUND_STATUS_FORCED';
