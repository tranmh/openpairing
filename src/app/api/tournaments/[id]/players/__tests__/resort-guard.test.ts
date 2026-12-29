import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * Static-analysis tests for the starting-rank resort endpoint.
 *
 * Pre-R1 the endpoint behaves frictionlessly. Once non-PENDING rounds exist:
 *   1. Round-Robin / RR_TEAM tournaments are rejected outright (Berger
 *      schedule is bound to the seed at generation time).
 *   2. Other tournament types require a `confirmSlug` body that matches
 *      `Tournament.publicSlug` (matches the tournament-delete pattern).
 *   3. A successful mid-tournament resort writes a STARTING_RANK_REGENERATED
 *      audit row in the same transaction.
 *
 * See ~/.claude/plans/tingly-orbiting-starlight.md.
 */

const source = readFileSync(
  join(__dirname, "..", "resort", "route.ts"),
  "utf-8",
);

describe("POST /api/tournaments/[id]/players/resort", () => {
  it("uses non-PENDING round count to detect mid-tournament", () => {
    expect(source).toMatch(/db\.round\.count\(/);
    expect(source).toMatch(/status:\s*\{\s*not:\s*"PENDING"\s*\}/);
  });

  it("rejects every schedule-bound type mid-tournament — not just ROUND_ROBIN", () => {
    // Tournament types whose pairings or bracket are derived from the seed at
    // generation time. Re-deriving startingRank after R1 silently invalidates
    // pairings already on the board.
    //   ROUND_ROBIN / RR_TEAM — Berger schedule
    //   WAM                   — groups + KO bracket assigned by seed at start
    //   KNOCKOUT / KNOCKOUT_TEAM — single/double-elim bracket drawn from seed
    // SWISS / SWISS_TEAM are the only types where mid-tournament resort is
    // even coherent (still non-FIDE-conform; gated by confirmSlug).
    expect(source).toContain('"ROUND_ROBIN"');
    expect(source).toContain('"RR_TEAM"');
    expect(source).toContain('"WAM"');
    expect(source).toContain('"KNOCKOUT"');
    expect(source).toContain('"KNOCKOUT_TEAM"');
    expect(source).toContain('"REGENERATE_BLOCKED_SCHEDULE_BOUND"');
    expect(source).toMatch(/status:\s*409/);
  });

  it("requires confirmSlug to match publicSlug when mid-tournament", () => {
    expect(source).toContain("confirmSlug");
    expect(source).toContain("publicSlug");
  });

  it("does NOT require confirmSlug pre-R1", () => {
    // The pre-R1 path must keep working without a body; the resort button on
    // the players page calls it that way today.
    expect(source).toContain("isMidTournament");
  });

  it("imports and calls logAudit with STARTING_RANK_REGENERATED", () => {
    expect(source).toContain('from "@/lib/audit"');
    expect(source).toContain("logAudit(");
    expect(source).toContain('"STARTING_RANK_REGENERATED"');
  });

  it("commits row updates and the audit row in one transaction", () => {
    expect(source).toMatch(/db\.\$transaction\(async \(tx\)/);
  });
});
