-- Access slips (docs/plans/offline-single-binary.md, Phase 4): two audit event kinds.
-- Additive: one pg_enum row each, no table touched. Impact statement in the plan doc.
ALTER TYPE "AuditEventType" ADD VALUE 'ACCESS_SLIP_ISSUED';
ALTER TYPE "AuditEventType" ADD VALUE 'ACCESS_SLIP_REVOKED';
