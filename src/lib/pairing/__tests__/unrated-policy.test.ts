import { describe, it, expect } from "vitest";
import { applyUnratedPolicy, isUnratedPolicyConfigured } from "../unrated";

// Direct pins for the unrated-policy helpers. unrated-handling.test.ts covers
// them only through playersToPairingInput/validatePairingInput;
// isUnratedPolicyConfigured had no test at all.

describe("applyUnratedPolicy", () => {
  it("leaves positive ratings untouched under every policy", () => {
    expect(applyUnratedPolicy(1500)).toBe(1500);
    expect(applyUnratedPolicy(1500, null)).toBe(1500);
    expect(
      applyUnratedPolicy(1500, { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: 800 }),
    ).toBe(1500);
    expect(
      applyUnratedPolicy(1, { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: 800 }),
    ).toBe(1); // boundary: 1 is a (weird but) positive rating — no substitution
  });

  it("substitutes 0 only under BLANKET_DEFAULT with a positive default", () => {
    expect(
      applyUnratedPolicy(0, { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: 800 }),
    ).toBe(800);
    expect(
      applyUnratedPolicy(0, { unratedHandling: "ESTIMATE_REQUIRED", unratedDefaultRating: 800 }),
    ).toBe(0);
    expect(
      applyUnratedPolicy(0, { unratedHandling: "SORT_TO_END", unratedDefaultRating: 800 }),
    ).toBe(0);
    expect(applyUnratedPolicy(0)).toBe(0);
    expect(applyUnratedPolicy(0, null)).toBe(0);
  });

  it("misconfigured BLANKET_DEFAULT (null / zero / negative default) substitutes nothing", () => {
    expect(
      applyUnratedPolicy(0, { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: null }),
    ).toBe(0);
    expect(
      applyUnratedPolicy(0, { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: 0 }),
    ).toBe(0);
    expect(
      applyUnratedPolicy(0, { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: -400 }),
    ).toBe(0); // never propagate a negative default into the pairing input
  });

  it("negative input ratings are treated like unrated (<= 0) and substituted", () => {
    expect(
      applyUnratedPolicy(-1, { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: 800 }),
    ).toBe(800);
  });
});

describe("isUnratedPolicyConfigured", () => {
  it("missing policy is considered configured (legacy call sites)", () => {
    expect(isUnratedPolicyConfigured()).toBe(true);
    expect(isUnratedPolicyConfigured(null)).toBe(true);
  });

  it("ESTIMATE_REQUIRED and SORT_TO_END never need a default", () => {
    expect(
      isUnratedPolicyConfigured({ unratedHandling: "ESTIMATE_REQUIRED", unratedDefaultRating: null }),
    ).toBe(true);
    expect(
      isUnratedPolicyConfigured({ unratedHandling: "SORT_TO_END", unratedDefaultRating: null }),
    ).toBe(true);
  });

  it("BLANKET_DEFAULT requires a positive default", () => {
    expect(
      isUnratedPolicyConfigured({ unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: 800 }),
    ).toBe(true);
    expect(
      isUnratedPolicyConfigured({ unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: null }),
    ).toBe(false);
    expect(
      isUnratedPolicyConfigured({ unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: 0 }),
    ).toBe(false);
    expect(
      isUnratedPolicyConfigured({ unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: -100 }),
    ).toBe(false);
  });

  it("agrees with applyUnratedPolicy: configured ⇒ no unrated player stays at 0", () => {
    const policies = [
      { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: 800 },
      { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: null },
      { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: 0 },
    ] as const;
    for (const policy of policies) {
      const substituted = applyUnratedPolicy(0, policy) > 0;
      expect(substituted).toBe(isUnratedPolicyConfigured(policy));
    }
  });
});
