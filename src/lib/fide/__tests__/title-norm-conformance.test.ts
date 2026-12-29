// RISK-018 — title-norm.ts vs the OFFICIAL FIDE Title Regulations.
//
// Spec source (fetched 2026-07-07): FIDE Handbook B.01 "FIDE Title
// Regulations", handbook.fide.com/chapter/B012024:
//   1.4.1  a norm must cover at least 9 games (7 only for specific team
//          championships, 8-as-9 only for the World Cup) — the module rates
//          generic tournaments, so 7-game IM/WGM/WIM norms are false
//          positives.
//   1.4.5  at least 50% of opponents must be title-holders EXCLUDING CM and
//          WCM; a GM norm needs at least 1/3 (minimum 3) GM opponents, an IM
//          norm 1/3 (minimum 3) IMs-or-GMs, etc. — the module counts CM/WCM
//          as titled and checks only the flat minimum of 3, never the 1/3.
//   1.4.3/1.4.4  at least TWO federations other than the APPLICANT's; at
//          most 3/5 of opponents from the applicant's federation and at most
//          2/3 from any one federation — the module has no notion of the
//          applicant's federation and caps every federation at 60%.
//   1.4.6  unrated opponents are considered rated 1400, and (at most) one
//          lowest-rated opponent is raised to the norm's rating floor —
//          the module feeds raw 0 ratings into the average.
//
// Existing title-norm.test.ts pins several of the deviating behaviours
// (e.g. "passes IM with 7 games") — per audit rules those pins are NOT
// edited; they must be re-derived as part of the triaged fix.

import { describe, it, expect } from "vitest";
import {
  checkMinGames,
  checkTitledOpponents,
  checkFederationDiversity,
  calculateNormEligibility,
  type NormOpponent,
} from "../title-norm";

const opp = (
  title: string | null,
  federation = "GER",
  ratingInternational = 2400,
): NormOpponent => ({ title, federation, ratingInternational });

describe("checkMinGames — official minimum is 9 games for every norm (triage needed)", () => {
  it.fails("IM norm with 7 games must FAIL the games check (1.4.1)", () => {
    expect(checkMinGames(7, "IM").passed).toBe(false);
  });

  it.fails("WGM norm with 8 games must FAIL the games check (1.4.1)", () => {
    expect(checkMinGames(8, "WGM").passed).toBe(false);
  });

  it("guard: 9 games pass for every norm type under both readings", () => {
    for (const t of ["GM", "IM", "WGM", "WIM"] as const) {
      expect(checkMinGames(9, t).passed).toBe(true);
    }
  });
});

describe("checkTitledOpponents — official TH set excludes CM/WCM; 1/3 fraction (triage needed)", () => {
  it.fails("CM opponents must not count toward the 50% title-holder rule (1.4.5)", () => {
    // 9 opponents: 3 GM + 2 CM + 4 untitled.
    // Code: titled = 5 ≥ ceil(9/2) → passes. Official: TH excl. CM = 3 < 5 → fails.
    const opponents = [
      opp("GM"), opp("GM"), opp("GM"),
      opp("CM"), opp("CM"),
      opp(null), opp(null), opp(null), opp(null),
    ];
    expect(checkTitledOpponents(opponents, "GM").passed).toBe(false);
  });

  it.fails("GM norm vs 12 opponents needs 1/3 = 4 GMs, not the flat minimum of 3 (1.4.5)", () => {
    // 12 opponents: 3 GM + 9 IM. Code: 3 ≥ 3 and 12/12 titled → passes.
    // Official: 1/3 of 12 = 4 GMs required → fails.
    const opponents = [
      opp("GM"), opp("GM"), opp("GM"),
      ...Array.from({ length: 9 }, () => opp("IM")),
    ];
    expect(checkTitledOpponents(opponents, "GM").passed).toBe(false);
  });

  it("guard: 3 GMs among 9 opponents with 50%+ titled passes under both readings (3 ≥ 9/3)", () => {
    const opponents = [
      opp("GM"), opp("GM"), opp("GM"),
      opp("IM"), opp("FM"),
      opp(null), opp(null), opp(null), opp(null),
    ];
    expect(checkTitledOpponents(opponents, "GM").passed).toBe(true);
  });
});

describe("checkFederationDiversity — official caps are applicant-relative (triage needed)", () => {
  it.fails("6 of 9 opponents from ONE FOREIGN federation is allowed (≤ 2/3 per 1.4.4)", () => {
    // Applicant is (say) GER; 6 USA + 2 FRA + 1 ESP opponents. Official:
    // max 2/3 from one federation → 6/9 ok; ≥ 2 non-applicant federations ok.
    // Code caps ANY federation at 60% and cannot know the applicant's
    // federation (the signature lacks it) → fails today.
    const opponents = [
      ...Array.from({ length: 6 }, () => opp("IM", "USA")),
      opp("IM", "FRA"), opp("IM", "FRA"), opp("IM", "ESP"),
    ];
    expect(checkFederationDiversity(opponents).passed).toBe(true);
  });

  it("guard: 3 balanced federations pass under both readings", () => {
    const opponents = [
      opp("IM", "USA"), opp("IM", "USA"), opp("IM", "USA"),
      opp("IM", "FRA"), opp("IM", "FRA"), opp("IM", "FRA"),
      opp("IM", "ESP"), opp("IM", "ESP"), opp("IM", "ESP"),
    ];
    expect(checkFederationDiversity(opponents).passed).toBe(true);
  });
});

describe("calculateNormEligibility — unrated opponents (triage needed)", () => {
  it.fails("an unrated opponent counts as 1400 in the rating average (1.4.6.4)", () => {
    // 9 opponents: eight 2300-rated IMs + one unrated. IM norm requires an
    // average of 2230 (and a floor adjustment could lift the unrated
    // opponent further to 2050 per 1.4.6.3).
    //   Official (1400 substitute): (8·2300 + 1400) / 9 = 2200 → still fails,
    //   so use 2350s: (8·2350 + 1400) / 9 = 2244 ≥ 2230 → PASSES officially.
    //   Code (raw 0): (8·2350 + 0) / 9 = 2089 → fails the average check.
    const opponents = [
      ...Array.from({ length: 8 }, () => opp("IM", "USA", 2350)),
      opp(null, "FRA", 0),
    ];
    const result = calculateNormEligibility(
      { name: "Hero", id: "p1", ratingInternational: 2400, sex: "m" },
      opponents,
      7,
    );
    const im = result.norms.find((n) => n.normType === "IM")!;
    const avgCheck = im.checks.find((c) => c.name === "Average opponent rating")!;
    expect(avgCheck.passed).toBe(true);
  });
});
