import { describe, it, expect } from "vitest";
import { tournamentFormSchema, tournamentDefaults } from "../tournament";

// FIDE Mode schema rules (docs/plans/fide-endorsement.md, Workstream A).
// The schema pins the type-level rule only (ACTIVE requires SWISS); the
// stateful enable rules and transition irreversibility are route-side and
// covered by src/app/api/tournaments/[id]/__tests__/fide-mode-lock.test.ts.
const base = { ...tournamentDefaults, name: "Test Open" };

describe("tournamentFormSchema.fideMode", () => {
  it("defaults to NONE", () => {
    expect(tournamentDefaults.fideMode).toBe("NONE");
    const result = tournamentFormSchema.safeParse({ ...base, fideMode: undefined });
    expect(result.success).toBe(true);
  });

  it("accepts ACTIVE for an individual SWISS tournament", () => {
    const result = tournamentFormSchema.safeParse({
      ...base,
      type: "SWISS",
      fideMode: "ACTIVE",
    });
    expect(result.success).toBe(true);
  });

  it.each(["ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM"] as const)(
    "rejects ACTIVE for %s (FIDE mode is C.04 individual Dutch only)",
    (type) => {
      const result = tournamentFormSchema.safeParse({
        ...base,
        type,
        fideMode: "ACTIVE",
      });
      expect(result.success).toBe(false);
      expect(
        result.error!.issues.some((i) => i.path.join(".") === "fideMode"),
      ).toBe(true);
    },
  );

  it.each(["KNOCKOUT", "KNOCKOUT_TEAM"] as const)(
    "rejects ACTIVE for %s (outside C.04 entirely)",
    (type) => {
      const result = tournamentFormSchema.safeParse({
        ...base,
        type,
        fideMode: "ACTIVE",
        koBracketFormat: "SINGLE_ELIMINATION",
        koSeedingMethod: "BY_RATING",
      });
      expect(result.success).toBe(false);
      expect(
        result.error!.issues.some((i) => i.path.join(".") === "fideMode"),
      ).toBe(true);
    },
  );

  it("accepts NONE and REVOKED for any type (edit form round-trips a revoked tournament)", () => {
    for (const fideMode of ["NONE", "REVOKED"] as const) {
      const result = tournamentFormSchema.safeParse({ ...base, fideMode });
      expect(result.success).toBe(true);
    }
  });

  it("rejects unknown values", () => {
    const result = tournamentFormSchema.safeParse({
      ...base,
      fideMode: "ENABLED",
    });
    expect(result.success).toBe(false);
  });
});
