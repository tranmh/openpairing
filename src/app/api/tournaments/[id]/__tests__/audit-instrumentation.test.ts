import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * Static-analysis guard tests that protect the audit-trail instrumentation on
 * the CRITICAL-severity routes from being silently removed in a refactor.
 *
 * Pattern: each route file imports `logAudit` and calls it with the right
 * AuditEventType. We assert source contains those signals; if the audit ever
 * regresses, these tests fail before reviewers see the diff.
 */

function readRoute(...segments: string[]): string {
  return readFileSync(join(__dirname, "..", ...segments, "route.ts"), "utf-8");
}

// Driven through their handlers instead (route-characterization/):
// - PUT /api/tournaments/[id]: TOURNAMENT_SETTINGS_UPDATED with before/after on
//   the transaction (tournament-put-settings, "a renamed tournament"); no
//   TOURNAMENT_DELETED on DELETE (tournament-get-delete, "not started").
// - POST …/regenerate: ROUND_REGENERATED in the transaction with the previous
//   and the new pairings (regenerate, "full regenerate (SWISS)").
// - PATCH …/pairings: PAIRING_EDITED_MANUALLY in the transaction with
//   updatedCount / deletedCount / addedCount (pairings-patch and
//   team-pairings-patch, "write sequence").

describe("POST /api/tournaments/[id]/reset — TOURNAMENT_RESET audit", () => {
  const source = readRoute("reset");

  it("logs TOURNAMENT_RESET inside the same transaction as the deletes", () => {
    expect(source).toContain('"TOURNAMENT_RESET"');
    expect(source).toContain("logAudit");
    expect(source).toMatch(/db\.\$transaction\(async \(tx\)/);
  });

  it("logs the audit BEFORE the wipe so a failure rolls back the deletes", () => {
    // Within the transaction, logAudit must come before the deleteMany calls.
    // If audit fails, the deletes must not happen.
    const txMatch = source.match(/db\.\$transaction\(async \(tx\) => \{[\s\S]*?\}\)/);
    expect(txMatch).not.toBeNull();
    const tx = txMatch![0];
    const auditIdx = tx.indexOf("logAudit");
    const deleteIdx = tx.indexOf("deleteMany");
    expect(auditIdx).toBeGreaterThanOrEqual(0);
    expect(deleteIdx).toBeGreaterThan(auditIdx);
  });

  it("captures pre-reset summary in the meta payload", () => {
    expect(source).toMatch(/roundCount/);
    expect(source).toMatch(/registrationCount/);
  });
});

describe("PATCH /api/tournaments/[id]/result-submissions/[submissionId] — RESULT_OVERRIDDEN vs RESULT_SUBMISSION_DECIDED", () => {
  const source = readRoute("result-submissions", "[submissionId]");

  it("emits RESULT_OVERRIDDEN when the arbiter changes the claimed result", () => {
    expect(source).toContain('"RESULT_OVERRIDDEN"');
  });

  it("emits RESULT_SUBMISSION_DECIDED for plain approvals", () => {
    expect(source).toContain('"RESULT_SUBMISSION_DECIDED"');
  });

  it("differentiates by comparing action + claimedResult against final result", () => {
    expect(source).toMatch(/isOverride/);
    expect(source).toMatch(/claimedResult/);
  });
});

describe("PATCH /api/tournaments/[id]/disputes/[disputeId] — DISPUTE_RESOLVED audit", () => {
  const source = readRoute("disputes", "[disputeId]");

  it("logs DISPUTE_RESOLVED inside the resolution transaction", () => {
    expect(source).toContain('"DISPUTE_RESOLVED"');
    expect(source).toMatch(/db\.\$transaction\(async \(tx\)/);
  });

  it("captures status before/after AND the chosen finalResult", () => {
    // `before` is the dispute status re-read under the round lock (a dispute
    // gone under the lock answers 404), so a concurrent resolve is visible.
    expect(source).toMatch(/before:\s*\{\s*status:\s*statusBefore\s*\}/);
    expect(source).toMatch(/const statusBefore = locked\.status;/);
    expect(source).toMatch(/finalResult/);
  });
});

describe("Collaborator routes — COLLABORATOR_* audits (CRITICAL)", () => {
  const collabRoute = readRoute("collaborators");
  const collabIdRoute = readRoute("collaborators", "[collaboratorId]");

  it("POST collaborators logs COLLABORATOR_ADDED in the same transaction", () => {
    expect(collabRoute).toContain('"COLLABORATOR_ADDED"');
    expect(collabRoute).toMatch(/db\.\$transaction\(async \(tx\)/);
  });

  it("PUT [collaboratorId] logs COLLABORATOR_PERMISSION_CHANGED with before/after", () => {
    expect(collabIdRoute).toContain('"COLLABORATOR_PERMISSION_CHANGED"');
    expect(collabIdRoute).toMatch(/before:\s*\{\s*permission:\s*collaborator\.permission/);
  });

  it("DELETE [collaboratorId] logs COLLABORATOR_REMOVED before delete inside a transaction", () => {
    expect(collabIdRoute).toContain('"COLLABORATOR_REMOVED"');
    expect(collabIdRoute).toMatch(/db\.\$transaction\(async \(tx\)/);
    // Audit must precede the delete so a failed audit aborts the destructive op.
    const auditIdx = collabIdRoute.indexOf('"COLLABORATOR_REMOVED"');
    const deleteIdx = collabIdRoute.indexOf("tx.tournamentCollaborator.delete");
    expect(auditIdx).toBeGreaterThanOrEqual(0);
    expect(deleteIdx).toBeGreaterThan(auditIdx);
  });
});

describe("Lifecycle routes — TOURNAMENT_* audits", () => {
  it("restore logs TOURNAMENT_RESTORED in the restore transaction", () => {
    const source = readRoute("restore");
    expect(source).toContain('"TOURNAMENT_RESTORED"');
  });

  it("copy logs TOURNAMENT_COPIED on the source AND TOURNAMENT_CREATED on the new tournament", () => {
    const source = readRoute("copy");
    expect(source).toContain('"TOURNAMENT_COPIED"');
    expect(source).toContain('"TOURNAMENT_CREATED"');
  });

  it("split logs TOURNAMENT_SPLIT on the source AND TOURNAMENT_CREATED per child", () => {
    const source = readRoute("split");
    expect(source).toContain('"TOURNAMENT_SPLIT"');
    expect(source).toContain('"TOURNAMENT_CREATED"');
  });
});
