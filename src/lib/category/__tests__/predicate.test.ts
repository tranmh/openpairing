import { describe, test, expect } from "vitest";
import { playerMatchesCategory } from "../predicate";

describe("playerMatchesCategory", () => {
  describe("AGE (youth: born in cutoff year or later)", () => {
    test("includes player born exactly in cutoff year", () => {
      expect(
        playerMatchesCategory(
          { birthDate: new Date("2010-01-01"), rating: 1500 },
          { type: "AGE", maxValue: 2010 },
        ),
      ).toBe(true);
    });

    test("includes player born after cutoff year", () => {
      expect(
        playerMatchesCategory(
          { birthDate: new Date("2014-06-15"), rating: 1200 },
          { type: "AGE", maxValue: 2010 },
        ),
      ).toBe(true);
    });

    test("excludes player born before cutoff year", () => {
      expect(
        playerMatchesCategory(
          { birthDate: new Date("2009-12-31"), rating: 1500 },
          { type: "AGE", maxValue: 2010 },
        ),
      ).toBe(false);
    });

    test("excludes player without birthDate", () => {
      expect(
        playerMatchesCategory(
          { birthDate: null, rating: 1500 },
          { type: "AGE", maxValue: 2010 },
        ),
      ).toBe(false);
    });

    test("includes player born on Dec 31 of the cutoff year (year-based, not birthday-based)", () => {
      expect(
        playerMatchesCategory(
          { birthDate: new Date("2010-12-31T12:00:00"), rating: 1500 },
          { type: "AGE", maxValue: 2010 },
        ),
      ).toBe(true);
    });
  });

  describe("AGE_MIN (senior: born in cutoff year or earlier)", () => {
    test("includes player born exactly in cutoff year", () => {
      expect(
        playerMatchesCategory(
          { birthDate: new Date("1976-12-31"), rating: 2000 },
          { type: "AGE_MIN", maxValue: 1976 },
        ),
      ).toBe(true);
    });

    test("includes player born before cutoff year", () => {
      expect(
        playerMatchesCategory(
          { birthDate: new Date("1960-03-01"), rating: 2100 },
          { type: "AGE_MIN", maxValue: 1976 },
        ),
      ).toBe(true);
    });

    test("excludes player born after cutoff year", () => {
      expect(
        playerMatchesCategory(
          { birthDate: new Date("1980-06-15"), rating: 2000 },
          { type: "AGE_MIN", maxValue: 1976 },
        ),
      ).toBe(false);
    });

    test("excludes player without birthDate", () => {
      expect(
        playerMatchesCategory(
          { birthDate: null, rating: 2200 },
          { type: "AGE_MIN", maxValue: 1976 },
        ),
      ).toBe(false);
    });

    test("excludes player born on Jan 1 of the year after the cutoff (year-based boundary)", () => {
      expect(
        playerMatchesCategory(
          { birthDate: new Date("1977-01-01T12:00:00"), rating: 2000 },
          { type: "AGE_MIN", maxValue: 1976 },
        ),
      ).toBe(false);
    });
  });

  describe("RATING (under cap)", () => {
    test("includes player with rating below cap", () => {
      expect(
        playerMatchesCategory(
          { birthDate: null, rating: 1599 },
          { type: "RATING", maxValue: 1600 },
        ),
      ).toBe(true);
    });

    test("excludes player with rating equal to cap", () => {
      expect(
        playerMatchesCategory(
          { birthDate: null, rating: 1600 },
          { type: "RATING", maxValue: 1600 },
        ),
      ).toBe(false);
    });

    test("excludes player with rating above cap", () => {
      expect(
        playerMatchesCategory(
          { birthDate: null, rating: 1900 },
          { type: "RATING", maxValue: 1600 },
        ),
      ).toBe(false);
    });

    test("includes player with rating 0 (unrated) when cap is positive", () => {
      expect(
        playerMatchesCategory(
          { birthDate: null, rating: 0 },
          { type: "RATING", maxValue: 1600 },
        ),
      ).toBe(true);
    });
  });

  describe("RATING ranges (minValue ≤ rating < maxValue)", () => {
    test("includes player inside the range", () => {
      expect(
        playerMatchesCategory(
          { birthDate: null, rating: 1900 },
          { type: "RATING", minValue: 1850, maxValue: 2000 },
        ),
      ).toBe(true);
    });

    test("includes player exactly at the lower bound (inclusive)", () => {
      expect(
        playerMatchesCategory(
          { birthDate: null, rating: 1850 },
          { type: "RATING", minValue: 1850, maxValue: 2000 },
        ),
      ).toBe(true);
    });

    test("excludes player below the lower bound", () => {
      expect(
        playerMatchesCategory(
          { birthDate: null, rating: 1849 },
          { type: "RATING", minValue: 1850, maxValue: 2000 },
        ),
      ).toBe(false);
    });

    test("excludes player at the upper bound (exclusive)", () => {
      expect(
        playerMatchesCategory(
          { birthDate: null, rating: 2000 },
          { type: "RATING", minValue: 1850, maxValue: 2000 },
        ),
      ).toBe(false);
    });

    test("open-ended below still works when minValue is null", () => {
      expect(
        playerMatchesCategory(
          { birthDate: null, rating: 1200 },
          { type: "RATING", minValue: null, maxValue: 2000 },
        ),
      ).toBe(true);
    });

    test("open-ended below still works when minValue is undefined", () => {
      expect(
        playerMatchesCategory(
          { birthDate: null, rating: 1200 },
          { type: "RATING", maxValue: 2000 },
        ),
      ).toBe(true);
    });

    test("unrated (rating 0) excluded from a range with a positive lower bound", () => {
      expect(
        playerMatchesCategory(
          { birthDate: null, rating: 0 },
          { type: "RATING", minValue: 1850, maxValue: 2000 },
        ),
      ).toBe(false);
    });
  });
});
