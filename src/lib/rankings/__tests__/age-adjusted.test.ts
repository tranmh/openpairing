import { describe, test, expect } from "vitest";
import { ageAdjustedRating, formatAgeAdjusted } from "../age-adjusted";

describe("ageAdjustedRating", () => {
  test("is the rating minus the cohort median", () => {
    // A 1600 player in a cohort whose median is 1150 → +450 for their age.
    expect(ageAdjustedRating(1600, 1150)).toBe(450);
    // Below the median → negative.
    expect(ageAdjustedRating(900, 1150)).toBe(-250);
    // Exactly average → 0.
    expect(ageAdjustedRating(1150, 1150)).toBe(0);
  });

  test("contract: the median is already integer-rounded (matches the SQL), so the difference is exact", () => {
    // refresh-rankings.ts rounds percentile_cont(0.5) to an int BEFORE
    // subtracting; callers mirror that, so the result is a plain integer diff.
    expect(ageAdjustedRating(1600, 1513)).toBe(87);
    expect(ageAdjustedRating(1500, 1513)).toBe(-13);
  });

  test("is monotonic in rating for a fixed cohort median", () => {
    expect(ageAdjustedRating(1601, 1150)!).toBe(
      ageAdjustedRating(1600, 1150)! + 1,
    );
  });

  test("returns null when the rating is missing", () => {
    expect(ageAdjustedRating(null, 1150)).toBeNull();
    expect(ageAdjustedRating(undefined, 1150)).toBeNull();
  });

  test("returns null when the cohort median is missing (thin/no cohort)", () => {
    expect(ageAdjustedRating(1600, null)).toBeNull();
    expect(ageAdjustedRating(1600, undefined)).toBeNull();
  });

  test("a zero rating is a real value, not treated as missing", () => {
    // Unrated (0) is filtered upstream; the pure function must not swallow 0.
    expect(ageAdjustedRating(0, 1150)).toBe(-1150);
  });
});

describe("formatAgeAdjusted", () => {
  test("prefixes a + on gains, keeps the - on losses", () => {
    expect(formatAgeAdjusted(120)).toBe("+120");
    expect(formatAgeAdjusted(-80)).toBe("-80");
    expect(formatAgeAdjusted(0)).toBe("0");
  });

  test("renders a missing score as an em-dash", () => {
    expect(formatAgeAdjusted(null)).toBe("—");
    expect(formatAgeAdjusted(undefined)).toBe("—");
  });
});
