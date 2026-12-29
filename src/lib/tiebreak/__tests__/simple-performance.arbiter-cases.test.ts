import {
  calculateGamesAsBlack,
  calculateManuallyInput,
  calculatePoints,
  calculateRatingAvgOpponents,
  calculateRatingSumOpponents,
  calculateVictories,
} from "../simple";
import { calculateAvgOpponentPerformance, calculatePerformance } from "../performance";
import { T1_PLAYERS, T1_ROUNDS, T2_ROUNDS, T3_ROUNDS, bye, ctxOf, g, player } from "./arbiter-tb-helpers";

/**
 * The single-number tiebreaks of FIDE C.07 an arbiter reads off the
 * crosstable: games won at the board, games with black, opponents' ratings,
 * tournament performance, the manual correction.
 */

const T1 = ctxOf(T1_PLAYERS, T1_ROUNDS);
const T3_PLAYERS = T1_PLAYERS; // same four, A 2000 … D 1700
const T3 = ctxOf(T3_PLAYERS, T3_ROUNDS);

describe("Number of wins (games won at the board)", () => {
  it.each([
    ["A", 2],
    ["B", 1],
    ["C", 0],
    ["D", 0],
  ])("T1: %s won %d", (id, v) => {
    expect(calculateVictories(T1, id)).toBe(v);
  });

  it("a win with black counts (A won D-A 0-1)", () => {
    const ctx = ctxOf(["A", "D"], [[g("D", "A", "0-1")]]);
    expect(calculateVictories(ctx, "A")).toBe(1);
  });

  it("a forfeit win is not a game won", () => {
    expect(calculateVictories(T3, "A")).toBe(1); // R1 forfeit, R2 won at the board
  });

  it("a full-point bye is not a game won", () => {
    const T2 = ctxOf(["A", "B", "C"], T2_ROUNDS);
    expect(calculateVictories(T2, "A")).toBe(2);
    expect(calculateVictories(T2, "B")).toBe(0);
    expect(calculateVictories(T2, "C")).toBe(0);
  });

  it("double round robin: both wins against the same opponent count", () => {
    const ctx = ctxOf(["A", "B"], [[g("A", "B", "1-0")], [g("B", "A", "0-1")]]);
    expect(calculateVictories(ctx, "A")).toBe(2);
  });

  it("the points system does not change a count", () => {
    expect(calculateVictories(ctxOf(["A", "B", "C", "D"], T1_ROUNDS, { scale: "GAME_POINTS_3_1_0" }), "A")).toBe(2);
  });

  it("a player who never played: 0", () => {
    expect(calculateVictories(ctxOf(["A", "B", "C", "D", "E"], T1_ROUNDS), "E")).toBe(0);
  });
});

describe("Games played with black (FIDE: unplayed games count with neither colour)", () => {
  it.each([
    ["A", 1],
    ["B", 1],
    ["C", 2],
    ["D", 2],
  ])("T1: %s played %d with black", (id, v) => {
    expect(calculateGamesAsBlack(T1, id)).toBe(v);
  });

  it("T2: each player had black once; a bye is no game", () => {
    const T2 = ctxOf(["A", "B", "C"], T2_ROUNDS);
    for (const id of ["A", "B", "C"]) expect(calculateGamesAsBlack(T2, id)).toBe(1);
  });

  it("a forfeit loss on the black side is not a game with black", () => {
    expect(calculateGamesAsBlack(T3, "B")).toBe(0); // R1 forfeit as black, R2 white
    expect(calculateGamesAsBlack(T3, "D")).toBe(2); // two real games with black
  });

  it.each(["--", "=f", "-+"] as const)("a %s result is not a game with black", (code) => {
    const ctx = ctxOf(["A", "B"], [[g("A", "B", code)]]);
    expect(calculateGamesAsBlack(ctx, "B")).toBe(0);
  });

  it("a game left NOT_PLAYED in a closed round is not a game with black", () => {
    const ctx = ctxOf(["A", "B"], [[g("A", "B", "1-0")], [g("A", "B", "np")]]);
    expect(calculateGamesAsBlack(ctx, "B")).toBe(1);
  });
});

describe("Rating sum / average of the opponents (ARO)", () => {
  it.each([
    ["A", 5400, 1800],
    ["B", 5500, 1833], // 1833.33
    ["C", 5600, 1867], // 1866.67
    ["D", 5700, 1900],
  ])("T1: %s — sum %d, average %d", (id, sum, avg) => {
    expect(calculateRatingSumOpponents(T1, id)).toBe(sum);
    expect(calculateRatingAvgOpponents(T1, id)).toBe(avg);
  });

  it("forfeits are left out of both the sum and the average", () => {
    expect(calculateRatingSumOpponents(T3, "A")).toBe(1800); // only C
    expect(calculateRatingAvgOpponents(T3, "A")).toBe(1800);
    expect(calculateRatingAvgOpponents(T3, "B")).toBe(1700); // only D
  });

  it("no opponent at the board (only byes / never played) → 0, not NaN", () => {
    const ctx = ctxOf([player("A", 2000), player("B", 1900), player("C", 1800)], [[g("A", "B", "1-0"), bye("C")]]);
    expect(calculateRatingSumOpponents(ctx, "C")).toBe(0);
    expect(calculateRatingAvgOpponents(ctx, "C")).toBe(0);
  });

  it("the average is rounded to the nearest point (x.5 up)", () => {
    const ctx = ctxOf(
      [player("A", 2000), player("B", 1900), player("C", 1801)],
      [[g("A", "B", "1-0")], [g("A", "C", "1-0")]],
    );
    expect(calculateRatingAvgOpponents(ctx, "A")).toBe(1851); // 1850.5
  });

  it("the rating frozen at round 1 is used, not one updated mid-event", () => {
    const ctx = ctxOf(
      [player("A", 2000), player("B", 2100, { ratingNationalAtStart: 1900 })],
      [[g("A", "B", "1-0")]],
    );
    expect(calculateRatingSumOpponents(ctx, "A")).toBe(1900);
  });

  it("a start rating frozen at 0 (then unrated) falls back to the live rating", () => {
    const ctx = ctxOf(
      [player("A", 2000), player("B", 1650, { ratingNationalAtStart: 0 })],
      [[g("A", "B", "1-0")]],
    );
    expect(calculateRatingSumOpponents(ctx, "A")).toBe(1650);
  });

  it.each([
    ["INTERNATIONAL_RATING", 2200],
    ["NATIONAL_RATING", 1900],
    ["RATING_MAX", 2200],
    ["INT_THEN_NAT_RATING", 2200],
  ] as const)("sorting display %s reads %d", (sortingDisplay, v) => {
    const ctx = ctxOf(
      [player("A", 2000), player("B", 1900, { ratingInternational: 2200 })],
      [[g("A", "B", "=")]],
      { settings: { sortingDisplay } },
    );
    expect(calculateRatingSumOpponents(ctx, "A")).toBe(v);
  });

  it("INT_THEN_NAT falls back to the national rating when there is no Elo", () => {
    const ctx = ctxOf([player("A", 2000), player("B", 1900)], [[g("A", "B", "=")]], {
      settings: { sortingDisplay: "INT_THEN_NAT_RATING" },
    });
    expect(calculateRatingSumOpponents(ctx, "A")).toBe(1900);
  });

  it("an unrated opponent counts as the configured default under BLANKET_DEFAULT", () => {
    const players = [player("A", 2000), player("B", 1800), player("U", 0)];
    const rounds = [[g("A", "U", "1-0")], [g("A", "B", "=")]];
    const ctx = ctxOf(players, rounds, { settings: { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: 1400 } });
    expect(calculateRatingSumOpponents(ctx, "A")).toBe(3200);
    expect(calculateRatingAvgOpponents(ctx, "A")).toBe(1600);
  });

  it("BLANKET_DEFAULT without a default rating leaves the unrated opponent at 0", () => {
    const ctx = ctxOf([player("A", 2000), player("U", 0)], [[g("A", "U", "1-0")]], {
      settings: { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: null },
    });
    expect(calculateRatingSumOpponents(ctx, "A")).toBe(0);
  });
});

describe("Performance rating", () => {
  it.each([
    // FIDE C.07 art. 10.2: ARO + dp of B.02 Table 8.1.1 (p rounded to .01)
    ["A", 2073], // ARO 1800, 2.5 / 3 = .83 → +273
    ["B", 1833], // ARO 1833.33 → 1833, 50 % → 0
    ["C", 1867], // ARO 1866.67 → 1867, 50 % → 0
    ["D", 1627], // ARO 1900, 0.5 / 3 = .17 → −273
  ])("T1: %s performs %d", (id, v) => {
    expect(calculatePerformance(T1, id)).toBe(v);
  });

  it("100 % is ARO + 800, 0 % is ARO − 800 (Table 8.1.1: shown notionally as 800)", () => {
    const ctx = ctxOf(
      [player("A", 1700), player("B", 1800), player("C", 2000)],
      [[g("A", "B", "1-0")], [g("C", "A", "0-1")]],
    );
    expect(calculatePerformance(ctx, "A")).toBe(2700); // ARO 1900 + 800
    expect(calculatePerformance(ctx, "B")).toBe(900); // ARO 1700 − 800
    expect(calculatePerformance(ctx, "C")).toBe(900);
  });

  it("75 % is ARO + 193 (Table 8.1.1), not + 200 as a linear formula gives", () => {
    // A (2000) vs four 1800s: 3 wins, 1 loss = .75 → dp 193
    const ctx = ctxOf(
      [player("A", 2000), player("B", 1800), player("C", 1800), player("D", 1800), player("E", 1800)],
      [[g("A", "B", "1-0")], [g("C", "A", "0-1")], [g("A", "D", "1-0")], [g("E", "A", "1-0")]],
    );
    expect(calculatePerformance(ctx, "A")).toBe(1993);
  });

  it("2 / 3 is rounded to .67 → +125; ARO 1833.5 is rounded up to 1834", () => {
    // A beats B (1800), loses to C (1867), beats D (1900)
    const ctx = ctxOf(
      [player("A", 2000), player("B", 1800), player("C", 1867), player("D", 1900)],
      [[g("A", "B", "1-0")], [g("C", "A", "1-0")], [g("A", "D", "1-0")]],
    );
    // ARO (1800 + 1867 + 1900) / 3 = 1855.67 → 1856; 2 / 3 → .67 → +125
    expect(calculatePerformance(ctx, "A")).toBe(1981);
    const half = ctxOf([player("A", 2000), player("B", 1800), player("C", 1867)], [[g("A", "B", "1-0")], [g("C", "A", "1-0")]]);
    expect(calculatePerformance(half, "A")).toBe(1834); // ARO 1833.5 rounded up, 50 % → 0
  });

  it("one draw: the performance is the opponent's rating", () => {
    const ctx = ctxOf([player("A", 1500), player("B", 2000)], [[g("A", "B", "=")]]);
    expect(calculatePerformance(ctx, "A")).toBe(2000);
    expect(calculatePerformance(ctx, "B")).toBe(1500);
  });

  it("forfeits are not games for the performance", () => {
    expect(calculatePerformance(T3, "A")).toBe(2600); // only the win against C (1800): 100 % → +800
    expect(calculatePerformance(T3, "B")).toBe(1700); // only the draw against D
  });

  it("only forfeits / byes / no games → 0", () => {
    const ctx = ctxOf([player("A", 2000), player("B", 1900), player("C", 1800)], [[g("A", "B", "+-"), bye("C")]]);
    expect(calculatePerformance(ctx, "A")).toBe(0);
    expect(calculatePerformance(ctx, "B")).toBe(0);
    expect(calculatePerformance(ctx, "C")).toBe(0);
  });

  it.each(["MATCH_POINTS_2_1_0", "GAME_POINTS_3_1_0"] as const)(
    "%s: the performance uses the game result, not the tournament points",
    (scale) => {
      const ctx = ctxOf(T1_PLAYERS, T1_ROUNDS, { scale });
      expect(calculatePerformance(ctx, "A")).toBe(2073);
      expect(calculatePerformance(ctx, "D")).toBe(1627);
    },
  );

  it("an unrated opponent counts as the blanket default", () => {
    const ctx = ctxOf([player("A", 2000), player("U", 0)], [[g("A", "U", "=")]], {
      settings: { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: 1500 },
    });
    expect(calculatePerformance(ctx, "A")).toBe(1500);
  });
});

describe("Average performance of the opponents", () => {
  it.each([
    ["A", 1776], // (1833 + 1867 + 1627) / 3 = 1775.67
    ["B", 1856], // (2073 + 1627 + 1867) / 3 = 1855.67
    ["C", 1844], // (1627 + 2073 + 1833) / 3 = 1844.33
    ["D", 1924], // (1867 + 1833 + 2073) / 3 = 1924.33
  ])("T1: %s has %d", (id, v) => {
    expect(calculateAvgOpponentPerformance(T1, id)).toBe(v);
  });

  it("the forfeit opponent is left out", () => {
    // T3: A's only game at the board is C; C's performance = ARO (D 1700, A 2000) 1850, 50 % → 1850
    expect(calculateAvgOpponentPerformance(T3, "A")).toBe(1850);
  });

  it("no games → 0", () => {
    expect(calculateAvgOpponentPerformance(ctxOf(["A"], []), "A")).toBe(0);
  });
});

describe("Points and the manual correction", () => {
  it("points are the score, points added by the arbiter included", () => {
    const ctx = ctxOf([...T1_PLAYERS.slice(0, 3), player("D", 1700, { pointsAdd: -0.5 })], T1_ROUNDS);
    expect(calculatePoints(ctx, "A")).toBe(2.5);
    expect(calculatePoints(ctx, "D")).toBe(0);
  });

  it.each([
    [null, 0],
    [3, 3],
    [-1, -1],
    [0, 0],
  ])("rank correction %s → %d", (rankCorrection, v) => {
    const ctx = ctxOf([player("A", 0, { rankCorrection })], []);
    expect(calculateManuallyInput(ctx, "A")).toBe(v);
  });

  it("an unknown player id gives 0 for every simple tiebreak", () => {
    expect(calculatePoints(T1, "Z")).toBe(0);
    expect(calculateManuallyInput(T1, "Z")).toBe(0);
    expect(calculateVictories(T1, "Z")).toBe(0);
    expect(calculateRatingAvgOpponents(T1, "Z")).toBe(0);
  });
});
