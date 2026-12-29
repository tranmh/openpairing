/**
 * UnratedPolicy branches of validatePairingInput / formatPreflightError.
 * preflight-validation.test.ts only exercises the default ESTIMATE_REQUIRED
 * path (policy omitted); SORT_TO_END, BLANKET_DEFAULT (configured and
 * misconfigured) and the blanket error formatting had no coverage.
 */
import { describe, it, expect } from "vitest";
import {
  validatePairingInput,
  formatPreflightError,
} from "../preflight-validation";

const unratedPair = [
  { id: "p1", rating: 0 },
  { id: "p2", rating: 1600 },
];
const names = [
  { id: "p1", name: "Alice" },
  { id: "p2", name: "Bob" },
];

describe("validatePairingInput — unrated policies", () => {
  it("ESTIMATE_REQUIRED (explicit) blocks rating 0", () => {
    const result = validatePairingInput(unratedPair, "NATIONAL_RATING", names, {
      unratedHandling: "ESTIMATE_REQUIRED",
      unratedDefaultRating: null,
    });
    expect(result?.code).toBe("NO_RATING_FOR_DISPLAY");
    expect(result?.affectedNames).toEqual(["Alice"]);
  });

  it("SORT_TO_END accepts rating 0 (engine sorts them last)", () => {
    const result = validatePairingInput(unratedPair, "NATIONAL_RATING", names, {
      unratedHandling: "SORT_TO_END",
      unratedDefaultRating: null,
    });
    expect(result).toBeNull();
  });

  it("BLANKET_DEFAULT with a configured default > 0 accepts rating 0", () => {
    const result = validatePairingInput(unratedPair, "NATIONAL_RATING", names, {
      unratedHandling: "BLANKET_DEFAULT",
      unratedDefaultRating: 1200,
    });
    expect(result).toBeNull();
  });

  it("BLANKET_DEFAULT with default null blocks with the misconfiguration code", () => {
    const result = validatePairingInput(unratedPair, "NATIONAL_RATING", names, {
      unratedHandling: "BLANKET_DEFAULT",
      unratedDefaultRating: null,
    });
    expect(result?.code).toBe("BLANKET_DEFAULT_NOT_CONFIGURED");
    expect(result?.count).toBe(1);
    expect(result?.affectedNames).toEqual(["Alice"]);
    expect(result?.remainingCount).toBe(0);
  });

  it("BLANKET_DEFAULT with default 0 is also misconfigured (0 is not a usable default)", () => {
    const result = validatePairingInput(unratedPair, "NATIONAL_RATING", names, {
      unratedHandling: "BLANKET_DEFAULT",
      unratedDefaultRating: 0,
    });
    expect(result?.code).toBe("BLANKET_DEFAULT_NOT_CONFIGURED");
  });

  it("BLANKET_DEFAULT misconfigured caps names at 5 and reports the remainder", () => {
    const players = Array.from({ length: 7 }, (_, i) => ({
      id: `p${i}`,
      rating: 0,
    }));
    const raw = players.map((p) => ({ id: p.id, name: p.id.toUpperCase() }));
    const result = validatePairingInput(players, "NATIONAL_RATING", raw, {
      unratedHandling: "BLANKET_DEFAULT",
      unratedDefaultRating: null,
    });
    expect(result?.code).toBe("BLANKET_DEFAULT_NOT_CONFIGURED");
    expect(result?.count).toBe(7);
    expect(result?.affectedNames).toHaveLength(5);
    expect(result?.remainingCount).toBe(2);
  });

  it("returns null for an empty player list regardless of policy", () => {
    expect(validatePairingInput([], "NATIONAL_RATING", [])).toBeNull();
    expect(
      validatePairingInput([], "NATIONAL_RATING", [], {
        unratedHandling: "BLANKET_DEFAULT",
        unratedDefaultRating: null,
      })
    ).toBeNull();
  });

  it("explicit null policy behaves like ESTIMATE_REQUIRED (legacy call sites)", () => {
    const result = validatePairingInput(unratedPair, "NATIONAL_RATING", names, null);
    expect(result?.code).toBe("NO_RATING_FOR_DISPLAY");
  });
});

describe("formatPreflightError — BLANKET_DEFAULT_NOT_CONFIGURED", () => {
  const tPairing = (key: string, values?: Record<string, string | number>) =>
    values ? `${key}::${JSON.stringify(values)}` : key;
  const tSortingDisplay = (key: string) => `<${key}>`;

  it("uses the blanket-misconfiguration message key with the count (no rating label)", () => {
    const out = formatPreflightError(
      {
        code: "BLANKET_DEFAULT_NOT_CONFIGURED",
        count: 2,
        sortingDisplay: "NATIONAL_RATING",
        affectedNames: ["Alice", "Bob"],
        remainingCount: 0,
      },
      tPairing,
      tSortingDisplay,
      "FIDE_STANDARD"
    );
    expect(out.error).toContain("preflightBlanketDefaultNotConfigured");
    expect(out.error).toContain('"count":2');
    expect(out.details).toEqual([
      'preflightNoRatingAffected::{"names":"Alice, Bob"}',
    ]);
  });
});
