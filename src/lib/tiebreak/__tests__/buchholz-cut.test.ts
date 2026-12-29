import { describe, it, expect } from "vitest";
import { buildContext } from "../context";
import { calculateBuchholz, getVirtualScore } from "../buchholz";
import { tiebreakRegistry } from "../registry";
import type { PlayerData, RoundData, TournamentSettings } from "../types";

/**
 * Cut-parameter coverage for calculateBuchholz. Prior suites only exercised
 * cutWorst; cutBest, median (both cuts) and over-cutting were untested, as
 * was the BUCHHOLZ_CUT1 registry wrapper.
 */

const SETTINGS: TournamentSettings = {
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
};

function makePlayer(id: string, rank: number): PlayerData {
  return {
    id,
    name: id,
    ratingNational: 2000 - rank * 100,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank: rank,
    rankCorrection: null,
    pointsAdd: null,
    dwzIndex: null,
    birthDate: null,
  };
}

// Fixed 4-player all-play-all over 3 rounds, A strongest → D weakest.
// Final scores: A=3, B=2, C=1, D=0.
const players = [
  makePlayer("A", 1),
  makePlayer("B", 2),
  makePlayer("C", 3),
  makePlayer("D", 4),
];

const rounds: RoundData[] = [
  {
    roundNumber: 1,
    pairings: [
      { whitePlayerId: "A", blackPlayerId: "B", result: "WHITE_WIN" },
      { whitePlayerId: "C", blackPlayerId: "D", result: "WHITE_WIN" },
    ],
  },
  {
    roundNumber: 2,
    pairings: [
      { whitePlayerId: "A", blackPlayerId: "C", result: "WHITE_WIN" },
      { whitePlayerId: "B", blackPlayerId: "D", result: "WHITE_WIN" },
    ],
  },
  {
    roundNumber: 3,
    pairings: [
      { whitePlayerId: "A", blackPlayerId: "D", result: "WHITE_WIN" },
      { whitePlayerId: "B", blackPlayerId: "C", result: "WHITE_WIN" },
    ],
  },
];

const ctx = buildContext(players, rounds, SETTINGS);
// A's opponent scores (sorted asc): D=0, C=1, B=2. Raw Buchholz = 3.

describe("calculateBuchholz cut parameters", () => {
  it("raw (no cuts): sum of all opponent scores", () => {
    expect(calculateBuchholz(ctx, "A", {})).toBe(3); // 0+1+2
  });

  it("cutBest=1 drops the HIGHEST opponent score", () => {
    expect(calculateBuchholz(ctx, "A", { cutBest: 1 })).toBe(1); // 0+1
  });

  it("cutWorst=1 drops the LOWEST opponent score", () => {
    expect(calculateBuchholz(ctx, "A", { cutWorst: 1 })).toBe(3); // 1+2
  });

  it("median Buchholz (cutBest=1, cutWorst=1) keeps only the middle score", () => {
    expect(
      calculateBuchholz(ctx, "A", { cutBest: 1, cutWorst: 1 }),
    ).toBe(1);
  });

  it("cutWorst exceeding the number of rounds yields 0 (no negative window)", () => {
    expect(calculateBuchholz(ctx, "A", { cutWorst: 5 })).toBe(0);
  });

  it("cutBest exceeding the number of rounds yields 0", () => {
    expect(calculateBuchholz(ctx, "A", { cutBest: 5 })).toBe(0);
  });

  it("cutBest + cutWorst covering all rounds yields 0 (window collapses)", () => {
    expect(
      calculateBuchholz(ctx, "A", { cutBest: 2, cutWorst: 2 }),
    ).toBe(0);
  });

  it("returns 0 for a tournament with no rounds", () => {
    const empty = buildContext([makePlayer("Z", 1)], [], SETTINGS);
    expect(calculateBuchholz(empty, "Z", {})).toBe(0);
  });
});

describe("BUCHHOLZ_CUT1 registry wrapper", () => {
  it("applies cutWorst=1 by default (empty saved parameters)", () => {
    const cut1 = tiebreakRegistry.BUCHHOLZ_CUT1!;
    // D's opponent scores asc: C=1, B=2, A=3 → raw 6, cut-1 = 5.
    expect(calculateBuchholz(ctx, "D", {})).toBe(6);
    expect(cut1(ctx, "D", {})).toBe(5);
  });

  it("merges saved parameters on top of the cutWorst default", () => {
    const cut1 = tiebreakRegistry.BUCHHOLZ_CUT1!;
    // Player with a bye: virtual-round score comes from unplayedAs params.
    const byePlayers = [makePlayer("X", 1), makePlayer("Y", 2)];
    const byeRounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "X", blackPlayerId: "Y", result: "WHITE_WIN" },
        ],
      },
      {
        roundNumber: 2,
        pairings: [{ whitePlayerId: "X", blackPlayerId: null, result: "BYE" }],
      },
    ];
    const byeCtx = buildContext(byePlayers, byeRounds, SETTINGS);
    // X round scores with fixedValue 2: opponent Y = 0, virtual = 2.
    // cutWorst=1 drops the 0 → 2. (With the default own-score virtual the
    // virtual round would also be 2, but the dropped worst stays 0 either way;
    // fixedValue=5 makes the merge observable.)
    expect(cut1(byeCtx, "X", { unplayedAs: "fixed", fixedValue: 5 })).toBe(5);
    // Default (FIDE C.07 16.4): the bye's dummy has X's 2, capped at ½ × 2 rounds = 1.
    expect(cut1(byeCtx, "X", {})).toBe(1);
  });
});

describe("getVirtualScore fallback", () => {
  it("unknown unplayedAs mode falls back to the player's own score", () => {
    expect(
      getVirtualScore(ctx, "A", {
        unplayedAs: "bogus" as unknown as "fixed",
      }),
    ).toBe(3);
  });

  it("fixed mode without fixedValue falls back to 0", () => {
    expect(getVirtualScore(ctx, "A", { unplayedAs: "fixed" })).toBe(0);
  });
});
