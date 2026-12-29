import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * Static-analysis tests for the rating-list update endpoint.
 *
 * Mid-tournament edits are now allowed (the half-year-tournament use case),
 * so the old 409 guard has been removed. The remaining safety property is
 * that this endpoint MUST never touch the frozen Tournament-DWZ snapshot
 * (`Player.ratingNationalAtStart` / `ratingInternationalAtStart`) and MUST
 * persist a structured audit row when it changes ratings on a tournament
 * that already has non-PENDING rounds.
 *
 * See docs/plans/freeze-rating-at-tournament-start.md and
 * ~/.claude/plans/tingly-orbiting-starlight.md.
 */

const source = readFileSync(
  join(__dirname, "..", "update-ratings", "route.ts"),
  "utf-8",
);

describe("POST /api/tournaments/[id]/players/update-ratings", () => {
  it("counts only non-PENDING rounds before deciding whether to audit", () => {
    expect(source).toMatch(/db\.round\.count\(/);
    expect(source).toMatch(/status:\s*\{\s*not:\s*"PENDING"\s*\}/);
  });

  it("no longer rejects mid-tournament refreshes with 409", () => {
    expect(source).not.toContain('"TOURNAMENT_IN_PROGRESS"');
    expect(source).not.toMatch(/status:\s*409/);
  });

  it("does not require force=1 anymore", () => {
    expect(source).not.toContain('searchParams.get("force")');
  });

  it("never writes ratingNationalAtStart or ratingInternationalAtStart", () => {
    // The endpoint MUST only touch live rating fields. atStart is the frozen
    // tournament-start snapshot; this endpoint MUST NOT mutate it.
    expect(source).not.toMatch(/data\.ratingNationalAtStart\s*=/);
    expect(source).not.toMatch(/data\.ratingInternationalAtStart\s*=/);
    expect(source).not.toMatch(/ratingNationalAtStart:\s*[^/]/);
    expect(source).not.toMatch(/ratingInternationalAtStart:\s*[^/]/);
  });

  it("writes a structured audit row via logAudit when rounds exist", () => {
    expect(source).toContain('from "@/lib/audit"');
    expect(source).toContain("logAudit(");
    expect(source).toContain('"RATING_UPDATED_VIA_LIST"');
    expect(source).toContain("actorUserId");
  });

  it("commits player updates and the audit row in the same transaction", () => {
    // The audit must commit atomically with the row updates so a successful
    // mid-tournament refresh is always traceable. Both must live inside one
    // db.$transaction call.
    expect(source).toMatch(/db\.\$transaction\(async \(tx\)/);
  });
});
