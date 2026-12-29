import { describe, test, expect } from "vitest";
import {
  narrowestBracket,
  topSharePercent,
  MIN_COHORT_SIZE,
} from "../percentile";
import { AGE_BRACKETS, birthYearRangeFor } from "../age-brackets";

describe("narrowestBracket", () => {
  const REF = 2026;

  test("unknown birth year falls back to the ALL cohort", () => {
    expect(narrowestBracket(null, REF)).toBe("ALL");
  });

  test("youth: smallest U-bracket containing the birth year wins", () => {
    expect(narrowestBracket(2019, REF)).toBe("U8"); // turns 7
    expect(narrowestBracket(2018, REF)).toBe("U10"); // turns 8
    expect(narrowestBracket(2013, REF)).toBe("U14"); // turns 13
    expect(narrowestBracket(2012, REF)).toBe("U16"); // turns 14
    expect(narrowestBracket(2011, REF)).toBe("U16"); // turns 15
    expect(narrowestBracket(2010, REF)).toBe("U18"); // turns 16
    expect(narrowestBracket(2007, REF)).toBe("U20"); // turns 19
    expect(narrowestBracket(2002, REF)).toBe("U25"); // turns 24
  });

  test("adults between 25 and 49 have no bracket → ALL", () => {
    expect(narrowestBracket(2001, REF)).toBe("ALL"); // turns 25
    expect(narrowestBracket(1977, REF)).toBe("ALL"); // turns 49
  });

  test("seniors: S50 from 50, S65 from 65 (S65 wins over S50)", () => {
    expect(narrowestBracket(1976, REF)).toBe("S50"); // turns 50
    expect(narrowestBracket(1962, REF)).toBe("S50"); // turns 64
    expect(narrowestBracket(1961, REF)).toBe("S65"); // turns 65
    expect(narrowestBracket(1930, REF)).toBe("S65");
  });

  test("a future birth year (dirty data) still lands in the youngest bracket", () => {
    expect(narrowestBracket(REF + 1, REF)).toBe("U8");
  });

  test("agrees with birthYearRangeFor on every bracket boundary", () => {
    for (const bracket of AGE_BRACKETS) {
      const range = birthYearRangeFor(bracket, REF);
      if (range.minBirthYear !== undefined) {
        // The boundary year belongs to this bracket or a narrower one.
        const got = narrowestBracket(range.minBirthYear, REF);
        expect(got.startsWith("U")).toBe(true);
        expect(
          birthYearRangeFor(got as (typeof AGE_BRACKETS)[number], REF)
            .minBirthYear,
        ).toBeGreaterThanOrEqual(range.minBirthYear);
      }
      if (range.maxBirthYear !== undefined) {
        expect(["S50", "S65"]).toContain(
          narrowestBracket(range.maxBirthYear, REF),
        );
      }
    }
  });
});

describe("topSharePercent", () => {
  test("converts a percentile into badge-ready 'Top X %'", () => {
    expect(topSharePercent(97)).toBe(3);
    expect(topSharePercent(97.3)).toBe(3); // ceil(2.7)
    expect(topSharePercent(50)).toBe(50);
    expect(topSharePercent(12.5)).toBe(88);
    expect(topSharePercent(0)).toBe(100);
  });

  test("never says 'Top 0 %' — the best player is Top 1 %", () => {
    expect(topSharePercent(100)).toBe(1);
    expect(topSharePercent(99.95)).toBe(1);
  });
});

describe("MIN_COHORT_SIZE", () => {
  test("is the documented threshold of 30", () => {
    expect(MIN_COHORT_SIZE).toBe(30);
  });
});
