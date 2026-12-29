import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { requireHandlerSource, type HttpMethod } from "@/test/route-source";

/**
 * Static-analysis tests for the destructive tournament endpoints
 * (reset, impact-summary; the DELETE is characterized behaviourally).
 *
 * The endpoints are dangerous; these tests guard the safety-critical
 * properties so a future refactor can't silently drop them:
 *   - auth + permission guards
 *   - server-side slug confirmation
 *   - reset uses createAutoBackup before deletion
 *   - reset deletes only the expected child models and sets status=SETUP
 *   - reset does NOT delete players, teams, or config tables
 */

const resetSource = readFileSync(
  join(__dirname, "..", "reset", "route.ts"),
  "utf-8",
);
const impactSummarySource = readFileSync(
  join(__dirname, "..", "impact-summary", "route.ts"),
  "utf-8",
);

function postHandler(source: string, name: HttpMethod = "POST") {
  return requireHandlerSource(source, name);
}

describe("POST /api/tournaments/[id]/reset", () => {
  const handler = postHandler(resetSource);

  it("calls requireTournamentAccess and requireOwnerPermission", () => {
    expect(handler).toContain("requireTournamentAccess");
    expect(handler).toContain("requireOwnerPermission");
  });

  it("verifies the typed slug against tournament.publicSlug", () => {
    expect(handler).toContain("publicSlug");
    expect(handler).toContain("confirmSlug");
    // The handler must compare the two before deleting anything.
    const slugCheck = handler.indexOf("confirmSlug !== tournament.publicSlug");
    const firstDelete = handler.indexOf("deleteMany");
    expect(slugCheck).toBeGreaterThan(-1);
    expect(firstDelete).toBeGreaterThan(slugCheck);
  });

  it("creates an auto-backup before mutating data", () => {
    expect(handler).toContain('createAutoBackup');
    expect(handler).toContain('"RESET"');
    const backupCall = handler.indexOf("createAutoBackup");
    const firstDelete = handler.indexOf("deleteMany");
    expect(backupCall).toBeLessThan(firstDelete);
  });

  it("deletes only rounds, forbidden pairs, registrations, check-ins, magic-link tokens", () => {
    // Accept either `db.X.deleteMany` or `tx.X.deleteMany` — reset moved inside
    // a $transaction(async (tx) => {...}) when audit logging was added.
    expect(handler).toMatch(/(?:db|tx)\.round\.deleteMany/);
    expect(handler).toMatch(/(?:db|tx)\.forbiddenPair\.deleteMany/);
    expect(handler).toMatch(/(?:db|tx)\.registration\.deleteMany/);
    expect(handler).toMatch(/(?:db|tx)\.checkIn\.deleteMany/);
    expect(handler).toMatch(/(?:db|tx)\.magicLinkToken\.deleteMany/);
  });

  it("does NOT delete players, teams, team members, or configuration", () => {
    expect(handler).not.toMatch(/(?:db|tx)\.player\.deleteMany/);
    expect(handler).not.toMatch(/(?:db|tx)\.team\.deleteMany/);
    expect(handler).not.toMatch(/(?:db|tx)\.teamMember\.deleteMany/);
    expect(handler).not.toMatch(/(?:db|tx)\.tiebreakConfig\.deleteMany/);
    expect(handler).not.toMatch(/(?:db|tx)\.categoryConfig\.deleteMany/);
    expect(handler).not.toMatch(/(?:db|tx)\.roundSchedule\.deleteMany/);
    expect(handler).not.toMatch(/(?:db|tx)\.reportLayout\.deleteMany/);
    expect(handler).not.toMatch(/(?:db|tx)\.prizeConfig\.deleteMany/);
  });

  it("resets tournament status to SETUP", () => {
    expect(handler).toMatch(/status:\s*"SETUP"/);
  });

  it("runs deletions and the status update inside a single $transaction", () => {
    expect(handler).toContain("db.$transaction");
    // The status update must be inside the transaction array, not before/after.
    const txStart = handler.indexOf("db.$transaction");
    const statusUpdate = handler.indexOf('status: "SETUP"');
    expect(statusUpdate).toBeGreaterThan(txStart);
  });
});

// DELETE /api/tournaments/[id] (owner guard, confirmSlug from the URL, 400
// when missing, compared before the delete) is driven through its handler:
// route-characterization/tournament-get-delete.characterization.test.ts.

describe("GET /api/tournaments/[id]/impact-summary", () => {
  const handler = postHandler(impactSummarySource, "GET");

  it("requires tournament read access (read-enabled since arbiter read-only)", () => {
    expect(handler).toContain("requireTournamentReadAccess");
  });

  it("returns the publicSlug so the dialog knows what to compare against", () => {
    expect(handler).toContain("publicSlug");
  });

  it("returns counts for the entities that will be lost", () => {
    expect(handler).toContain("players");
    expect(handler).toContain("teams");
    expect(handler).toContain("roundsList");
    expect(handler).toContain("registrations");
    expect(handler).toContain("backups");
    expect(handler).toContain("db.pairing.count");
  });

  it("returns the autoBackup flag so the UI can warn when disabled", () => {
    expect(handler).toContain("autoBackup");
  });
});
