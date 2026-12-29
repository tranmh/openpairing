import { describe, test, expect } from "vitest";
import {
  AGE_BRACKETS,
  birthYearRangeFor,
  isAgeBracket,
} from "../age-brackets";

describe("birthYearRangeFor", () => {
  // DSB convention: U14 in 2026 = born 2013 or later (turns at most 13).
  test("U14 covers players who turn at most 13 in the reference year", () => {
    expect(birthYearRangeFor("U14", 2026)).toEqual({ minBirthYear: 2013 });
  });

  test("U8 is the youngest bracket", () => {
    expect(birthYearRangeFor("U8", 2026)).toEqual({ minBirthYear: 2019 });
  });

  test("U25 covers players who turn at most 24", () => {
    expect(birthYearRangeFor("U25", 2026)).toEqual({ minBirthYear: 2002 });
  });

  // Senioren 50 in 2026 = born 1976 or earlier (turns at least 50).
  test("S50 covers players who turn at least 50", () => {
    expect(birthYearRangeFor("S50", 2026)).toEqual({ maxBirthYear: 1976 });
  });

  test("S65 covers players who turn at least 65", () => {
    expect(birthYearRangeFor("S65", 2026)).toEqual({ maxBirthYear: 1961 });
  });

  test("youth and senior brackets never overlap for adjacent ages", () => {
    // A 1976-born player is S50 but not U25; a 2013-born player is U14/U16/…
    const s50 = birthYearRangeFor("S50", 2026);
    const u25 = birthYearRangeFor("U25", 2026);
    expect(s50.maxBirthYear!).toBeLessThan(u25.minBirthYear!);
  });

  test("every declared bracket yields a one-sided range", () => {
    for (const bracket of AGE_BRACKETS) {
      const range = birthYearRangeFor(bracket, 2026);
      const bounds = [range.minBirthYear, range.maxBirthYear].filter(
        (b) => b !== undefined,
      );
      expect(bounds).toHaveLength(1);
      expect(Number.isInteger(bounds[0])).toBe(true);
    }
  });
});

describe("isAgeBracket", () => {
  test("accepts every declared bracket and rejects junk", () => {
    for (const bracket of AGE_BRACKETS) expect(isAgeBracket(bracket)).toBe(true);
    expect(isAgeBracket("U13")).toBe(false);
    expect(isAgeBracket("u14")).toBe(false);
    expect(isAgeBracket("")).toBe(false);
    expect(isAgeBracket("S100")).toBe(false);
  });
});
