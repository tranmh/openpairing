import { describe, test, expect } from "vitest";
import {
  MILESTONE_THRESHOLDS,
  isMilestoneThreshold,
  ageAtCrossing,
  pacePercentile,
} from "../milestones";
import { MIN_COHORT_SIZE } from "../percentile";

describe("MILESTONE_THRESHOLDS", () => {
  test("is the frozen 1200..2200 list", () => {
    expect([...MILESTONE_THRESHOLDS]).toEqual([1200, 1400, 1600, 1800, 2000, 2200]);
  });

  test("is frozen against mutation", () => {
    expect(Object.isFrozen(MILESTONE_THRESHOLDS)).toBe(true);
  });

  test("isMilestoneThreshold accepts the six values and rejects others", () => {
    for (const t of [1200, 1400, 1600, 1800, 2000, 2200]) {
      expect(isMilestoneThreshold(t)).toBe(true);
    }
    for (const t of [1000, 1300, 1500, 2100, 2400, 0, -1600]) {
      expect(isMilestoneThreshold(t)).toBe(false);
    }
  });
});

describe("ageAtCrossing (July-1 convention, one decimal)", () => {
  test("exactly on 1 July of a later year is a whole number of years", () => {
    // 1 July 2016 vs 1 July 2004 = 12.0 years.
    expect(ageAtCrossing(new Date(Date.UTC(2016, 6, 1)), 2004)).toBe(12.0);
  });

  test("a mid-year crossing rounds to one decimal", () => {
    // 1 Jan 2016 is ~11.5 y after 1 July 2004 (11.503... → 11.5).
    const age = ageAtCrossing(new Date(Date.UTC(2016, 0, 1)), 2004);
    expect(age).toBeCloseTo(11.5, 5);
  });

  test("year boundary just before the July anchor gives ~0 for same-year birth", () => {
    // 1 July 2010 for a 2010 birth year = 0.0.
    expect(ageAtCrossing(new Date(Date.UTC(2010, 6, 1)), 2010)).toBe(0);
  });

  test("mirrors the SQL divisor (365.25-day years), not calendar years", () => {
    // ~10 years after the anchor, one decimal.
    const age = ageAtCrossing(new Date(Date.UTC(2020, 6, 1)), 2010);
    expect(age).toBe(10);
  });
});

describe("pacePercentile", () => {
  const cohort30 = Array.from({ length: MIN_COHORT_SIZE }, (_, i) => 10 + i * 0.1);

  test("returns null when the pool is smaller than MIN_COHORT_SIZE", () => {
    const small = Array.from({ length: MIN_COHORT_SIZE - 1 }, () => 12);
    expect(pacePercentile(11, small)).toBeNull();
  });

  test("counts strictly-older crossings (>= boundary is NOT counted as faster)", () => {
    // 30 ages: exactly one equal to the subject's age, the rest split.
    const ages = [
      ...Array(10).fill(9), // younger than 11 → not older
      11, // equal → not counted (strict >)
      ...Array(19).fill(13), // older than 11 → counted
    ];
    // older = 19, total = 30 → 63.3 → round 63.
    expect(pacePercentile(11, ages)).toBe(63);
  });

  test("youngest-ever crosser is faster than ~everyone", () => {
    // subject age below all 30 others → older = 30, total = 30 → 100.
    expect(pacePercentile(5, cohort30)).toBe(100);
  });

  test("oldest-ever crosser is faster than nobody", () => {
    expect(pacePercentile(100, cohort30)).toBe(0);
  });

  test("ignores null/NaN entries in the pool count", () => {
    const withHoles = [...cohort30, NaN, Number.POSITIVE_INFINITY];
    // Infinity is not finite → filtered; NaN filtered. Pool stays 30.
    expect(pacePercentile(5, withHoles as number[])).toBe(100);
  });

  test("empty pool → null", () => {
    expect(pacePercentile(12, [])).toBeNull();
  });
});
