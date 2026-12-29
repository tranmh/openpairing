import { describe, it, expect } from "vitest";
import { buildContext } from "../context";
import { calculateBuchholz, calculateBuchholzSum } from "../buchholz";
import {
  calculatePerformance,
  calculateAvgOpponentPerformance,
} from "../performance";
import type { PlayerData, RoundData, TournamentSettings } from "../types";

const SETTINGS: TournamentSettings = {
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
};

function makePlayer(id: string, rank: number, ratingNational: number): PlayerData {
  return {
    id,
    name: id,
    ratingNational,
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

// A fixed 4-player all-play-all over 3 rounds, A strongest → D weakest.
//   R1: A>B, C>D
//   R2: A>C, B>D
//   R3: A>D, B>C
// Final scores: A=3, B=2, C=1, D=0.
const players: PlayerData[] = [
  makePlayer("A", 1, 1600),
  makePlayer("B", 2, 1500),
  makePlayer("C", 3, 1400),
  makePlayer("D", 4, 1300),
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

describe("calculateBuchholzSum (Buchholzsumme)", () => {
  const ctx = buildContext(players, rounds, SETTINGS);

  it("matches the raw per-opponent Buchholz total (sanity on the bracket)", () => {
    // Raw Buchholz of each player = sum of opponents' total scores.
    expect(calculateBuchholz(ctx, "A", {})).toBe(3); // B(2)+C(1)+D(0)
    expect(calculateBuchholz(ctx, "B", {})).toBe(4); // A(3)+D(0)+C(1)
    expect(calculateBuchholz(ctx, "C", {})).toBe(5); // D(0)+A(3)+B(2)
    expect(calculateBuchholz(ctx, "D", {})).toBe(6); // C(1)+B(2)+A(3)
  });

  it("A = sum of opponents' raw Buchholz = Buc(B)+Buc(C)+Buc(D) = 4+5+6 = 15", () => {
    expect(calculateBuchholzSum(ctx, "A")).toBe(15);
  });

  it("B = Buc(A)+Buc(D)+Buc(C) = 3+6+5 = 14", () => {
    expect(calculateBuchholzSum(ctx, "B")).toBe(14);
  });

  it("returns 0 for a player with no opponents", () => {
    const lonely = buildContext(
      [makePlayer("Z", 1, 1500)],
      [],
      SETTINGS,
    );
    expect(calculateBuchholzSum(lonely, "Z")).toBe(0);
  });

  it("excludes the player's own forfeited games from the opponent set", () => {
    // A's R1 game vs B becomes a forfeit win → B drops out of A's opponent set,
    // so A's Buchholz-sum = Buc(C)+Buc(D) only.
    const ff: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "A", blackPlayerId: "B", result: "WHITE_WIN_FORFEIT" },
          { whitePlayerId: "C", blackPlayerId: "D", result: "WHITE_WIN" },
        ],
      },
      rounds[1],
      rounds[2],
    ];
    const ctxFf = buildContext(players, ff, SETTINGS);
    const expected =
      calculateBuchholz(ctxFf, "C", {}) + calculateBuchholz(ctxFf, "D", {});
    expect(calculateBuchholzSum(ctxFf, "A")).toBe(expected);
  });
});

describe("calculateAvgOpponentPerformance (Ø Leistung der Gegner)", () => {
  const ctx = buildContext(players, rounds, SETTINGS);

  it("matches the per-opponent performance ratings (sanity on the bracket)", () => {
    // FIDE C.07 art. 10.2: ARO (rounded) + Table 8.1.1 dp.
    expect(calculatePerformance(ctx, "A")).toBe(2200); // 3 wins, ARO 1400 + 800
    expect(calculatePerformance(ctx, "B")).toBe(1558); // ARO 1433 + dp(.67) 125
    expect(calculatePerformance(ctx, "C")).toBe(1342); // ARO 1467 − 125
    expect(calculatePerformance(ctx, "D")).toBe(700); // 3 losses, ARO 1500 − 800
  });

  it("A = mean(Perf(B),Perf(C),Perf(D)) = round((1558+1342+700)/3) = 1200", () => {
    expect(calculateAvgOpponentPerformance(ctx, "A")).toBe(1200);
  });

  it("B = mean(Perf(A),Perf(D),Perf(C)) = round((2200+700+1342)/3) = 1414", () => {
    expect(calculateAvgOpponentPerformance(ctx, "B")).toBe(1414);
  });

  it("is single-level: averages opponents' OWN performance, not recursive", () => {
    // Equivalent hand-roll: mean of calculatePerformance over A's opponents.
    const oppIds = ["B", "C", "D"];
    const manual = Math.round(
      oppIds.reduce((s, id) => s + calculatePerformance(ctx, id), 0) /
        oppIds.length,
    );
    expect(calculateAvgOpponentPerformance(ctx, "A")).toBe(manual);
  });

  it("returns 0 for a player with no opponents", () => {
    const lonely = buildContext(
      [makePlayer("Z", 1, 1500)],
      [],
      SETTINGS,
    );
    expect(calculateAvgOpponentPerformance(lonely, "Z")).toBe(0);
  });

  it("excludes the player's own forfeited games from the opponent set", () => {
    // A forfeits vs B in R1 → B excluded from A's opponents.
    const ff: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "A", blackPlayerId: "B", result: "WHITE_WIN_FORFEIT" },
          { whitePlayerId: "C", blackPlayerId: "D", result: "WHITE_WIN" },
        ],
      },
      rounds[1],
      rounds[2],
    ];
    const ctxFf = buildContext(players, ff, SETTINGS);
    const expected = Math.round(
      (calculatePerformance(ctxFf, "C") + calculatePerformance(ctxFf, "D")) / 2,
    );
    expect(calculateAvgOpponentPerformance(ctxFf, "A")).toBe(expected);
  });
});
