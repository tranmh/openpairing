import { describe, it, expect } from "vitest";

/**
 * Boundary cases of the pure rating-list metrics (`src/lib/rankings/`): the
 * DSB calendar-year age classes, the percentile cohort ladder, the linear
 * performance gap, the milestone pace and the movers baseline. Expected values
 * are worked out by hand from the module docs (DSB convention: U<N> = turns at
 * most N−1 in the reference year, S<N> = turns at least N).
 */

import { AGE_BRACKETS, birthYearRangeFor, isAgeBracket, YOUTH_BRACKETS } from "../age-brackets";
import { ageAdjustedRating, formatAgeAdjusted } from "../age-adjusted";
import { MIN_COHORT_SIZE, narrowestBracket, topSharePercent } from "../percentile";
import { linearPerformanceRating, MIN_PERF_GAMES, perfGap } from "../perf-gap";
import { ageAtCrossing, isMilestoneThreshold, MILESTONE_THRESHOLDS, pacePercentile } from "../milestones";
import { clampMoverLimit, moverWindowStart, resolveBaselineRating } from "../movers";
import { computeMoverDelta, moverChipCandidates, pickMoverChip } from "../mover-chip";
import { hasPercentileTrend, mergePercentileSeries } from "../percentile-series";

describe("age classes (DSB calendar-year convention, reference year 2026)", () => {
  it.each([
    ["U8", { minBirthYear: 2019 }],
    ["U10", { minBirthYear: 2017 }],
    ["U12", { minBirthYear: 2015 }],
    ["U14", { minBirthYear: 2013 }],
    ["U16", { minBirthYear: 2011 }],
    ["U18", { minBirthYear: 2009 }],
    ["U20", { minBirthYear: 2007 }],
    ["U25", { minBirthYear: 2002 }],
    ["S50", { maxBirthYear: 1976 }],
    ["S65", { maxBirthYear: 1961 }],
  ] as const)("%s covers %o", (bracket, range) => {
    expect(birthYearRangeFor(bracket, 2026)).toEqual(range);
  });

  it.each(["u14", "U9", "S60", "", "ALL", " U14"])("%j is not an age class", (value) => {
    expect(isAgeBracket(value)).toBe(false);
  });

  it("the youth classes are a prefix of all classes", () => {
    expect(AGE_BRACKETS.slice(0, YOUTH_BRACKETS.length)).toEqual([...YOUTH_BRACKETS]);
  });

  it.each([
    [2026, "U8"],
    [2019, "U8"],
    [2018, "U10"],
    [2017, "U10"],
    [2016, "U12"],
    [2013, "U14"],
    [2012, "U16"],
    [2011, "U16"],
    [2010, "U18"],
    [2008, "U20"],
    [2007, "U20"],
    [2006, "U25"],
    [2002, "U25"],
    [2001, "ALL"],
    [1977, "ALL"],
    [1976, "S50"],
    [1962, "S50"],
    [1961, "S65"],
    [1930, "S65"],
    [2030, "U8"],
  ] as const)("born %i → narrowest cohort %s", (birthYear, cohort) => {
    expect(narrowestBracket(birthYear, 2026)).toBe(cohort);
  });

  it.each([null, undefined])("an unknown birth year (%s) compares against everyone", (birthYear) => {
    expect(narrowestBracket(birthYear, 2026)).toBe("ALL");
  });
});

describe("percentile badge", () => {
  it.each([
    [97.3, 3],
    [100, 1],
    [99.5, 1],
    [99, 1],
    [98.9, 2],
    [50, 50],
    [50.1, 50],
    [0, 100],
  ])("percentile %s → Top %s %%", (percentile, top) => {
    expect(topSharePercent(percentile)).toBe(top);
  });

  it("a cohort needs at least 30 players", () => {
    expect(MIN_COHORT_SIZE).toBe(30);
  });
});

describe("age-adjusted rating", () => {
  it.each([
    [2000, 1800, 200],
    [1800, 2000, -200],
    [1500.4, 1500, 0],
    [1500.6, 1500, 1],
    [0, 1500, -1500],
    [1500, 0, 1500],
  ])("rating %s vs cohort median %s → %s", (rating, median, expected) => {
    expect(ageAdjustedRating(rating, median)).toBe(expected);
  });

  it.each([
    [null, 1500],
    [1500, null],
    [undefined, 1500],
    [1500, undefined],
  ])("a missing input (%s, %s) is null", (rating, median) => {
    expect(ageAdjustedRating(rating, median)).toBeNull();
  });

  it.each([
    [120, "+120"],
    [1, "+1"],
    [0, "0"],
    [-80, "-80"],
    [null, "—"],
    [undefined, "—"],
  ] as const)("%s is shown as %s", (score, text) => {
    expect(formatAgeAdjusted(score)).toBe(text);
  });

  it("a rounded -0 is shown as plain 0, never as '-0'", () => {
    expect(formatAgeAdjusted(ageAdjustedRating(1499.5, 1500))).toBe("0");
  });
});

describe("linear performance and the DWZ gap", () => {
  const games = (wins: number, draws: number, losses: number, avg = 2000) => ({
    sumOpponentRating: avg * (wins + draws + losses),
    wins,
    draws,
    losses,
  });

  it("needs 10 played games", () => {
    expect(MIN_PERF_GAMES).toBe(10);
    expect(linearPerformanceRating(games(9, 0, 0))).toBeNull();
    expect(linearPerformanceRating(games(10, 0, 0))).toBe(2400);
  });

  it.each([
    [games(10, 0, 0), 2400],
    [games(0, 0, 10), 1600],
    [games(0, 10, 0), 2000],
    [games(5, 5, 0), 2200],
    [games(5, 0, 5), 2000],
    [games(1, 10, 0), 2036],
    [games(0, 10, 1), 1964],
  ])("%o → %s", (input, expected) => {
    expect(linearPerformanceRating(input)).toBe(expected);
  });

  it("the average is rounded once, with the result term (2000.5 → 2001)", () => {
    expect(linearPerformanceRating({ sumOpponentRating: 20005, wins: 0, draws: 10, losses: 0 })).toBe(2001);
  });

  it.each([
    [games(5, 5, 0), 2100, 100],
    [games(0, 0, 10), 1800, -200],
    [games(0, 10, 0), 2000, 0],
  ])("gap of %o against DWZ %s → %s (negative gaps kept)", (input, dwz, gap) => {
    expect(perfGap(input, dwz)).toBe(gap);
  });

  it("no published DWZ, or too few games: no gap", () => {
    expect(perfGap(games(10, 0, 0), null)).toBeNull();
    expect(perfGap(games(10, 0, 0), undefined)).toBeNull();
    expect(perfGap(games(3, 0, 0), 2000)).toBeNull();
  });
});

describe("milestones", () => {
  it.each([1200, 1400, 1600, 1800, 2000, 2200])("%i is a milestone", (t) => {
    expect(isMilestoneThreshold(t)).toBe(true);
  });

  it.each([1000, 1300, 2400, 0, -1200])("%i is not", (t) => {
    expect(isMilestoneThreshold(t)).toBe(false);
  });

  it("the threshold list cannot be changed at run time", () => {
    expect(Object.isFrozen(MILESTONE_THRESHOLDS)).toBe(true);
  });

  it.each([
    ["2016-07-01T00:00:00Z", 2006, 10],
    ["2016-01-01T00:00:00Z", 2006, 9.5],
    ["2006-07-01T00:00:00Z", 2006, 0],
    ["2006-01-01T00:00:00Z", 2006, -0.5],
  ])("observed %s, born %i → age %s", (observed, birthYear, age) => {
    expect(ageAtCrossing(new Date(observed), birthYear)).toBe(age);
  });

  const cohort30 = Array.from({ length: 30 }, (_, i) => 10 + i); // 10 … 39

  it("a pool of 29 is too small", () => {
    expect(pacePercentile(20, cohort30.slice(1))).toBeNull();
  });

  it("faster than everyone older (strictly): age 20 in 10…39 → 19 of 30 → 63", () => {
    expect(pacePercentile(20, cohort30)).toBe(63);
  });

  it("the youngest ever is faster than all others but not than themself", () => {
    expect(pacePercentile(10, cohort30)).toBe(97);
  });

  it("the oldest beats nobody", () => {
    expect(pacePercentile(39, cohort30)).toBe(0);
  });

  it("non-finite ages are dropped before the size check", () => {
    expect(pacePercentile(20, [...cohort30.slice(1), Number.NaN])).toBeNull();
    expect(pacePercentile(20, [...cohort30, Number.POSITIVE_INFINITY])).toBe(63);
  });
});

describe("movers", () => {
  it.each([
    [undefined, 50],
    [Number.NaN, 50],
    [Number.POSITIVE_INFINITY, 50],
    [0, 1],
    [-5, 1],
    [1.9, 1],
    [50.7, 50],
    [100, 100],
    [101, 100],
  ])("limit %s → %s", (limit, expected) => {
    expect(clampMoverLimit(limit)).toBe(expected);
  });

  it("the window opens exactly N×24 h before now", () => {
    const now = new Date("2026-12-15T10:00:00Z");
    expect(moverWindowStart(30, now).toISOString()).toBe("2026-11-15T10:00:00.000Z");
    expect(moverWindowStart(0, now).getTime()).toBe(now.getTime());
  });

  it.each([
    [{ ratingBeforeWindow: 1800, inWindowCount: 0, firstInWindowRating: null }, 1800],
    [{ ratingBeforeWindow: 1800, inWindowCount: 3, firstInWindowRating: 1900 }, 1800],
    [{ ratingBeforeWindow: null, inWindowCount: 2, firstInWindowRating: 1900 }, 1900],
    [{ ratingBeforeWindow: null, inWindowCount: 1, firstInWindowRating: 1900 }, null],
    [{ ratingBeforeWindow: null, inWindowCount: 2, firstInWindowRating: null }, null],
  ])("baseline of %o → %s", (input, expected) => {
    expect(resolveBaselineRating(input)).toBe(expected);
  });

  const start = new Date("2026-11-15T00:00:00Z");
  const snap = (rating: number, iso: string) => ({ rating, observedAt: new Date(iso) });

  it("a snapshot exactly at the window start counts inside the window", () => {
    expect(
      computeMoverDelta([snap(1800, "2026-10-01T00:00:00Z"), snap(1850, "2026-11-15T00:00:00Z")], start),
    ).toEqual({ currentRating: 1850, previousRating: 1800, delta: 50 });
  });

  it("input order does not matter", () => {
    expect(
      computeMoverDelta([snap(1900, "2026-12-01T00:00:00Z"), snap(1800, "2026-10-01T00:00:00Z"), snap(1850, "2026-11-20T00:00:00Z")], start),
    ).toEqual({ currentRating: 1900, previousRating: 1800, delta: 100 });
  });

  it("nothing inside the window: not a mover", () => {
    expect(computeMoverDelta([snap(1800, "2026-10-01T00:00:00Z")], start)).toBeNull();
  });

  it("one snapshot inside, none before (newcomer): no baseline", () => {
    expect(computeMoverDelta([snap(1800, "2026-12-01T00:00:00Z")], start)).toBeNull();
  });

  it("a rating of 0 (dropped from the list) is not a movement endpoint", () => {
    expect(computeMoverDelta([snap(0, "2026-10-01T00:00:00Z"), snap(1500, "2026-12-01T00:00:00Z")], start)).toBeNull();
    expect(computeMoverDelta([snap(1500, "2026-10-01T00:00:00Z"), snap(0, "2026-12-01T00:00:00Z")], start)).toBeNull();
  });

  it("a loss is a negative delta", () => {
    expect(computeMoverDelta([snap(1900, "2026-10-01T00:00:00Z"), snap(1850, "2026-12-01T00:00:00Z")], start)?.delta).toBe(-50);
  });

  const d = (delta: number) => ({ currentRating: 1500 + delta, previousRating: 1500, delta });

  it("exactly the minimum gain (30) earns the chip, 29 does not", () => {
    expect(pickMoverChip([{ type: "DWZ", delta: d(30) }])?.delta).toBe(30);
    expect(pickMoverChip([{ type: "DWZ", delta: d(29) }])).toBeNull();
  });

  it("a tie goes to DWZ (the earlier candidate)", () => {
    const chip = pickMoverChip([
      { type: "DWZ", delta: d(40) },
      { type: "FIDE_STANDARD", delta: d(40) },
    ]);
    expect(chip?.type).toBe("DWZ");
    expect(chip?.href).toBe("/public/players/movers");
  });

  it("the bigger FIDE gain wins and links its own board", () => {
    const chip = pickMoverChip([
      { type: "DWZ", delta: d(35) },
      { type: "FIDE_STANDARD", delta: d(60) },
    ]);
    expect(chip).toMatchObject({ type: "FIDE_STANDARD", delta: 60, href: "/public/players/movers?type=FIDE_STANDARD" });
  });

  it("losses never earn the chip", () => {
    expect(pickMoverChip([{ type: "DWZ", delta: d(-100) }, { type: "FIDE_STANDARD", delta: null }])).toBeNull();
  });

  it("candidates: DWZ first, ids trimmed, missing ids skipped", () => {
    expect(moverChipCandidates({ pkz: " 10012345 ", fideId: "4611111 " })).toEqual([
      { type: "DWZ", subjectKey: "10012345" },
      { type: "FIDE_STANDARD", subjectKey: "4611111" },
    ]);
    expect(moverChipCandidates({ pkz: null, fideId: "" })).toEqual([]);
  });
});

describe("percentile history chart", () => {
  const p = (iso: string, percentile: number) => ({ observedAt: new Date(iso), percentile });
  const empty = { DWZ: [], FIDE_STANDARD: [], FIDE_RAPID: [], FIDE_BLITZ: [] };

  it("points of one date merge into one row; rows are sorted by date", () => {
    const merged = mergePercentileSeries({
      ...empty,
      DWZ: [p("2026-03-01", 80), p("2026-01-01", 70)],
      FIDE_STANDARD: [p("2026-01-01", 60)],
    } as never);
    expect(merged.map((r) => [r.observedAt.toISOString().slice(0, 10), r.DWZ, r.FIDE_STANDARD])).toEqual([
      ["2026-01-01", 70, 60],
      ["2026-03-01", 80, undefined],
    ]);
  });

  it("no series: no row, no trend", () => {
    expect(mergePercentileSeries(empty as never)).toEqual([]);
    expect(hasPercentileTrend(empty as never)).toBe(false);
  });

  it("a trend needs two points in one series (one point in each of two series is not a line)", () => {
    expect(hasPercentileTrend({ ...empty, DWZ: [p("2026-01-01", 1)], FIDE_BLITZ: [p("2026-02-01", 2)] } as never)).toBe(false);
    expect(hasPercentileTrend({ ...empty, FIDE_RAPID: [p("2026-01-01", 1), p("2026-02-01", 2)] } as never)).toBe(true);
  });
});
