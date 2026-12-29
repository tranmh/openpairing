import { describe, it, expect } from "vitest";
import {
  winRateByBand,
  colorBalanceByTournament,
  overallColorBalance,
  topOpponents,
  type LifetimeGame,
} from "../lifetime-stats";

function g(partial: Partial<LifetimeGame>): LifetimeGame {
  return {
    tournamentId: "t",
    opponentName: "Opponent",
    opponentRating: 1600,
    isWhite: true,
    score: 1,
    ...partial,
  };
}

describe("winRateByBand", () => {
  it("returns empty array when no games", () => {
    expect(winRateByBand([])).toEqual([]);
  });

  it("groups games into the four canonical bands", () => {
    const out = winRateByBand([
      g({ opponentRating: 1400, score: 1 }), // <1500 win
      g({ opponentRating: 1499, score: 0 }), // <1500 loss
      g({ opponentRating: 1500, score: 1 }), // 1500-1799 win
      g({ opponentRating: 1799, score: 0.5 }), // 1500-1799 draw
      g({ opponentRating: 1800, score: 1 }), // 1800-2099 win
      g({ opponentRating: 2099, score: 0 }), // 1800-2099 loss
      g({ opponentRating: 2100, score: 0.5 }), // 2100+ draw
    ]);
    expect(out).toHaveLength(4);
    expect(out.find((b) => b.label === "<1500")).toMatchObject({ total: 2, wins: 1, losses: 1 });
    expect(out.find((b) => b.label === "1500–1799")).toMatchObject({
      total: 2,
      wins: 1,
      draws: 1,
      losses: 0,
    });
    expect(out.find((b) => b.label === "1800–2099")).toMatchObject({ total: 2, wins: 1, losses: 1 });
    expect(out.find((b) => b.label === "2100+")).toMatchObject({ total: 1, draws: 1 });
  });

  it("computes win-rate as (wins + 0.5 * draws) / total", () => {
    const out = winRateByBand([
      g({ opponentRating: 1600, score: 1 }),
      g({ opponentRating: 1700, score: 0.5 }),
      g({ opponentRating: 1700, score: 0 }),
      g({ opponentRating: 1700, score: 0 }),
    ]);
    const band = out.find((b) => b.label === "1500–1799");
    expect(band?.winRate).toBeCloseTo(0.375); // (1 + 0.5*1) / 4
  });

  it("excludes games against unrated opponents (rating 0)", () => {
    const out = winRateByBand([
      g({ opponentRating: 0, score: 1 }),
      g({ opponentRating: 1500, score: 1 }),
    ]);
    expect(out.reduce((s, b) => s + b.total, 0)).toBe(1);
  });
});

describe("colorBalanceByTournament", () => {
  it("returns one entry per tournament with white share", () => {
    const out = colorBalanceByTournament([
      g({ tournamentId: "t1", isWhite: true }),
      g({ tournamentId: "t1", isWhite: false }),
      g({ tournamentId: "t1", isWhite: true }),
      g({ tournamentId: "t2", isWhite: false }),
      g({ tournamentId: "t2", isWhite: false }),
    ]);
    const t1 = out.find((e) => e.tournamentId === "t1");
    const t2 = out.find((e) => e.tournamentId === "t2");
    expect(t1?.whiteShare).toBeCloseTo(2 / 3);
    expect(t2?.whiteShare).toBe(0);
  });

  it("returns empty for no games", () => {
    expect(colorBalanceByTournament([])).toEqual([]);
  });
});

describe("overallColorBalance", () => {
  it("computes overall white % across all games", () => {
    const out = overallColorBalance([
      g({ isWhite: true }),
      g({ isWhite: true }),
      g({ isWhite: true }),
      g({ isWhite: false }),
    ]);
    expect(out).toEqual({ totalGames: 4, whiteCount: 3, blackCount: 1, whiteShare: 0.75 });
  });

  it("zero games", () => {
    expect(overallColorBalance([])).toEqual({
      totalGames: 0,
      whiteCount: 0,
      blackCount: 0,
      whiteShare: 0,
    });
  });
});

describe("topOpponents", () => {
  it("returns the top N opponents by game count", () => {
    const out = topOpponents(
      [
        g({ opponentName: "Anna", score: 1 }),
        g({ opponentName: "Anna", score: 0.5 }),
        g({ opponentName: "Anna", score: 0 }),
        g({ opponentName: "Bob", score: 1 }),
        g({ opponentName: "Bob", score: 1 }),
        g({ opponentName: "Charlie", score: 0 }),
      ],
      2
    );
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ name: "Anna", count: 3, wins: 1, draws: 1, losses: 1 });
    expect(out[1]).toMatchObject({ name: "Bob", count: 2, wins: 2 });
  });

  it("excludes BYE opponents (null name)", () => {
    const out = topOpponents(
      [
        g({ opponentName: "Anna", score: 1 }),
        g({ opponentName: null, score: 1 }), // BYE
      ],
      5
    );
    expect(out).toHaveLength(1);
    expect(out[0].name).toBe("Anna");
  });

  it("ties broken alphabetically by name", () => {
    const out = topOpponents(
      [
        g({ opponentName: "Charlie", score: 1 }),
        g({ opponentName: "Anna", score: 1 }),
        g({ opponentName: "Bob", score: 1 }),
      ],
      5
    );
    expect(out.map((o) => o.name)).toEqual(["Anna", "Bob", "Charlie"]);
  });

  it("returns at most n entries", () => {
    const out = topOpponents(
      Array.from({ length: 10 }, (_, i) => g({ opponentName: `P${i}`, score: 1 })),
      3
    );
    expect(out).toHaveLength(3);
  });
});
