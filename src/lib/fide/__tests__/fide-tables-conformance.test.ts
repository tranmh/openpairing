// RISK-016 — fide-tables.ts vs the OFFICIAL FIDE Rating Regulations tables.
// FIXED 2026-12-15: fide-tables.ts now holds both official tables; the
// former it.fails pins below assert the official values. The notes that
// follow describe the drift as it was.
//
// Spec source (fetched 2026-07-07): FIDE Handbook B.02 "FIDE Rating
// Regulations", handbook.fide.com/chapter/B022024 —
//   Table 8.1.1  fractional score p  → rating difference dp
//     (…, .64→102, .67→125, .75→193, .90→366, .99→677, 1.00→800, …)
//   Table 8.1.2  rating difference D → scoring probability PD
//     0–3 .50 | 4–10 .51 | … | 198–206 .76 | 207–215 .77 | 216–225 .78 |
//     226–235 .79 | 236–245 .80 | 246–256 .81 | 257–267 .82 | 268–278 .83 |
//     279–290 .84 | 291–302 .85 | 303–315 .86 | 316–328 .87 | 329–344 .88 |
//     345–357 .89 | 358–374 .90 | 375–391 .91 | 392–411 .92 | 412–432 .93 |
//     433–456 .94 | 457–484 .95 | 485–517 .96 | 518–559 .97 | 560–619 .98 |
//     620–735 .99 | >735 1.0
//
// The FIDE_TABLE constant matches the official range starts EXACTLY for
// p = .50 … .76 (dp 0 … 198) and then drifts: .77 starts at 208 instead of
// 207, growing to 445 instead of 392 for .92 and 736 instead of 620 for .99.
// getRatingDifference additionally returns the RANGE-START of the closest
// entry instead of the official 8.1.1 dp values (99 vs 102 for p=.64, 189 vs
// 193 for p=.75, …). calculatePerformanceRating (title-norm.ts) feeds these
// dp values into every norm-eligibility report and IT1 certificate, so a
// performance a few points above/below a norm threshold can flip.
//
// The existing fide-tables.test.ts pins the deviating values (0.84 @ 300,
// 0.90 @ 400, 0.92 @ 445, 99 @ 0.64) — per audit rules those pins are NOT
// edited; they must be re-derived as part of the triaged fix.

import { describe, it, expect } from "vitest";
import { getExpectedScore, getRatingDifference } from "../fide-tables";
import { calculatePerformanceRating } from "../title-norm";

describe("getExpectedScore — agreement with official Table 8.1.2 (guards a fix must keep)", () => {
  it("matches the official table across the aligned range 0…206", () => {
    expect(getExpectedScore(0)).toBe(0.5);
    expect(getExpectedScore(3)).toBe(0.5); // official 0–3
    expect(getExpectedScore(4)).toBe(0.51); // official 4–10
    expect(getExpectedScore(100)).toBe(0.64); // official 99–106
    expect(getExpectedScore(198)).toBe(0.76); // official 198–206
    expect(getExpectedScore(206)).toBe(0.76);
  });
});

describe("getExpectedScore — official Table 8.1.2 values (fixed: official table)", () => {
  it("dp=207 → 0.77 (official range 207–215; code range starts at 208)", () => {
    expect(getExpectedScore(207)).toBe(0.77);
  });

  it("dp=300 → 0.85 (official range 291–302; code returns 0.84)", () => {
    expect(getExpectedScore(300)).toBe(0.85);
  });

  it("dp=400 → 0.92 (official range 392–411; code returns 0.90)", () => {
    expect(getExpectedScore(400)).toBe(0.92);
  });

  it("dp=445 → 0.94 (official range 433–456; code returns 0.92)", () => {
    expect(getExpectedScore(445)).toBe(0.94);
  });

  it("dp=-300 → 0.15 for the lower-rated side (1 − 0.85)", () => {
    expect(getExpectedScore(-300)).toBe(0.15);
  });
});

describe("getRatingDifference — official Table 8.1.1 values (fixed: official table)", () => {
  it("p=0.64 → dp 102 (code returns the range-start 99)", () => {
    expect(getRatingDifference(0.64)).toBe(102);
  });

  it("p=0.75 → dp 193 (code returns 189)", () => {
    expect(getRatingDifference(0.75)).toBe(193);
  });

  it("p=0.90 → dp 366 (code returns 398)", () => {
    expect(getRatingDifference(0.9)).toBe(366);
  });

  it("p=0.99 → dp 677 (code returns 736)", () => {
    expect(getRatingDifference(0.99)).toBe(677);
  });
});

describe("calculatePerformanceRating — consumer-visible dp deviation (triage needed)", () => {
  it("6/9 vs a 2400 field → Rp 2525 per 8.1.1 (p .67 → dp 125); code yields 2522", () => {
    // p = 6/9 = 0.6667 → nearest tabulated p = .67 → official dp 125.
    const ratings = Array<number>(9).fill(2400);
    expect(calculatePerformanceRating(6, ratings)).toBe(2525);
  });

  it("guard: 50% score performance equals the field average under both tables", () => {
    expect(calculatePerformanceRating(4.5, Array<number>(9).fill(2345))).toBe(2345);
  });
});
