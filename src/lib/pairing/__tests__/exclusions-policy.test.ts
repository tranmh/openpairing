import { describe, expect, it } from "vitest";
import { exclusionsRoundStarted, exclusionsTakeEffect } from "../exclusions-policy";

/**
 * Exclusions (announced byes) are read only when a Swiss round is paired —
 * by the Swiss generation (a PENDING placeholder), the manual Swiss round
 * and regenerate (Swiss, and a round robin in manual mode, which regenerate
 * pairs with the Swiss engine). Anywhere else a stored exclusion has no
 * effect: EXCLUSIONS_NOT_SWISS / EXCLUSIONS_ROUND_STARTED
 * (docs/plans/arbiter-flexibility.md, Phase 4).
 */
describe("exclusionsTakeEffect", () => {
  it.each([
    ["SWISS", "standard", true],
    ["ROUND_ROBIN", "manual", true],
    ["ROUND_ROBIN", "standard", false],
    ["ROUND_ROBIN", "scheveningen", false],
    ["WAM", "manual", false],
    ["KNOCKOUT", "standard", false],
    ["PLACEMENT_BRACKET", "standard", false],
    ["SWISS_TEAM", "standard", false],
    ["RR_TEAM", "manual", false],
    ["KNOCKOUT_TEAM", "standard", false],
  ])("%s (rrMode %s) → %s", (system, rrMode, expected) => {
    expect(exclusionsTakeEffect(system, rrMode)).toBe(expected);
  });

  it("an unknown or missing system takes no exclusions", () => {
    expect(exclusionsTakeEffect(null, "manual")).toBe(false);
    expect(exclusionsTakeEffect(undefined, null)).toBe(false);
  });
});

describe("exclusionsRoundStarted", () => {
  it.each([
    ["PENDING", false],
    ["PAIRED", false],
    ["IN_PROGRESS", true],
    ["COMPLETED", true],
  ])("%s → %s", (status, expected) => {
    expect(exclusionsRoundStarted(status)).toBe(expected);
  });
});
