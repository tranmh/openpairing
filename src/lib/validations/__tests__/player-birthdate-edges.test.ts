import { describe, it, expect } from "vitest";
import {
  isValidBirthDateInput,
  normalizeBirthDate,
  playerFormSchema,
} from "../player";

/**
 * Calendar-boundary and normalization pins for the player birthDate helpers.
 * Unlike the crash-guard in registration.ts, player.ts implements a strict
 * calendar check (UTC round-trip), so impossible days must be REJECTED here
 * even though Node's lenient Date parser would roll them over.
 */
describe("isValidBirthDateInput — calendar boundaries", () => {
  it("accepts a real leap day and rejects fake ones", () => {
    expect(isValidBirthDateInput("2000-02-29")).toBe(true); // 2000 divisible by 400
    expect(isValidBirthDateInput("1996-02-29")).toBe(true);
    expect(isValidBirthDateInput("1900-02-29")).toBe(false); // 1900 NOT a leap year
    expect(isValidBirthDateInput("2001-02-29")).toBe(false);
  });

  it("rejects rollover-prone impossible days (strict, unlike new Date)", () => {
    expect(isValidBirthDateInput("1966-02-31")).toBe(false);
    expect(isValidBirthDateInput("1966-04-31")).toBe(false);
    expect(isValidBirthDateInput("1966-03-00")).toBe(false);
    expect(isValidBirthDateInput("1966-00-15")).toBe(false);
  });

  it("requires zero-padded YYYY-MM-DD (no 1-digit month/day)", () => {
    expect(isValidBirthDateInput("1966-3-01")).toBe(false);
    expect(isValidBirthDateInput("1966-03-1")).toBe(false);
    expect(isValidBirthDateInput("1966-03-01")).toBe(true);
  });

  it("pins the year window 1900..current for both input forms", () => {
    const thisYear = new Date().getFullYear();
    expect(isValidBirthDateInput("1900")).toBe(true);
    expect(isValidBirthDateInput("1899")).toBe(false);
    expect(isValidBirthDateInput(String(thisYear))).toBe(true);
    expect(isValidBirthDateInput(String(thisYear + 1))).toBe(false);
    expect(isValidBirthDateInput("1900-01-01")).toBe(true);
    expect(isValidBirthDateInput("1899-12-31")).toBe(false);
  });
});

describe("normalizeBirthDate", () => {
  it("expands a year-only value to January 1st UTC", () => {
    expect(normalizeBirthDate("1966")!.toISOString()).toBe("1966-01-01T00:00:00.000Z");
  });

  it("parses a full date at UTC midnight", () => {
    expect(normalizeBirthDate("1966-03-21")!.toISOString()).toBe("1966-03-21T00:00:00.000Z");
  });

  it("maps empty/undefined/null to null", () => {
    expect(normalizeBirthDate("")).toBeNull();
    expect(normalizeBirthDate(undefined)).toBeNull();
    expect(normalizeBirthDate(null)).toBeNull();
  });
});

describe("playerFormSchema — adjacent field pins", () => {
  it("ratings default to 0 and reject negatives/non-integers", () => {
    const parsed = playerFormSchema.parse({ name: "P1" });
    expect(parsed.ratingNational).toBe(0);
    expect(parsed.ratingInternational).toBe(0);
    expect(playerFormSchema.safeParse({ name: "P1", ratingNational: -1 }).success).toBe(false);
    expect(playerFormSchema.safeParse({ name: "P1", ratingInternational: 1850.5 }).success).toBe(false);
  });

  it("accepts unicode names (umlauts, CJK, RTL)", () => {
    for (const name of ["Müller, Jörg", "李明", "محمد"]) {
      expect(playerFormSchema.safeParse({ name }).success).toBe(true);
    }
  });

  it("rejects number-typed birthDate (no coercion — string schema)", () => {
    expect(playerFormSchema.safeParse({ name: "P1", birthDate: 1966 }).success).toBe(false);
  });
});
