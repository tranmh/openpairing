import { describe, it, expect } from "vitest";
import { calculateBoardPerformanceFromData } from "../board-performance";
import type { GameResult } from "@/generated/prisma/client";

interface BoardPairingInput {
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: GameResult;
  whitePlayerName: string;
  blackPlayerName: string | null;
  whitePlayerRating: number;
  blackPlayerRating: number;
  homeTeamId: string;
  homeTeamName: string;
  awayTeamId: string | null;
  awayTeamName: string | null;
  whiteIsHome?: boolean | null;
}

describe("calculateBoardPerformanceFromData", () => {
  const pairings: BoardPairingInput[] = [
    // Round 1: Board 1, Team A (player1 white) beats Team B (player3 black)
    {
      boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p3",
      result: "WHITE_WIN", whitePlayerName: "Alice", blackPlayerName: "Charlie",
      whitePlayerRating: 2400, blackPlayerRating: 2300,
      homeTeamId: "a", homeTeamName: "Alpha", awayTeamId: "b", awayTeamName: "Beta",
    },
    // Round 1: Board 2, Team A (player2 white) draws Team B (player4 black)
    {
      boardNumber: 2, whitePlayerId: "p2", blackPlayerId: "p4",
      result: "DRAW", whitePlayerName: "Bob", blackPlayerName: "Diana",
      whitePlayerRating: 2200, blackPlayerRating: 2100,
      homeTeamId: "a", homeTeamName: "Alpha", awayTeamId: "b", awayTeamName: "Beta",
    },
    // Round 2: Board 1, Team B (player3 white) draws Team A (player1 black)
    {
      boardNumber: 1, whitePlayerId: "p3", blackPlayerId: "p1",
      result: "DRAW", whitePlayerName: "Charlie", blackPlayerName: "Alice",
      whitePlayerRating: 2300, blackPlayerRating: 2400,
      homeTeamId: "b", homeTeamName: "Beta", awayTeamId: "a", awayTeamName: "Alpha",
    },
    // Round 2: Board 2, Team B (player4 white) beats Team A (player2 black)
    {
      boardNumber: 2, whitePlayerId: "p4", blackPlayerId: "p2",
      result: "WHITE_WIN", whitePlayerName: "Diana", blackPlayerName: "Bob",
      whitePlayerRating: 2100, blackPlayerRating: 2200,
      homeTeamId: "b", homeTeamName: "Beta", awayTeamId: "a", awayTeamName: "Alpha",
    },
  ];

  it("groups by board number and calculates scores", () => {
    const result = calculateBoardPerformanceFromData(pairings, 2);
    expect(result).toHaveLength(2); // 2 boards

    const board1 = result.find((b) => b.boardNumber === 1)!;
    expect(board1.entries).toHaveLength(2);
    // Alice: 1 win + 0.5 draw = 1.5/2 = 75%
    const alice = board1.entries.find((e) => e.playerId === "p1")!;
    expect(alice.score).toBe(1.5);
    expect(alice.gamesPlayed).toBe(2);
    expect(alice.percentage).toBe(75);
    // Charlie: 0 loss + 0.5 draw = 0.5/2 = 25%
    const charlie = board1.entries.find((e) => e.playerId === "p3")!;
    expect(charlie.score).toBe(0.5);
    expect(charlie.percentage).toBe(25);
  });

  it("sorts entries by score descending", () => {
    const result = calculateBoardPerformanceFromData(pairings, 2);
    const board1 = result.find((b) => b.boardNumber === 1)!;
    expect(board1.entries[0].playerId).toBe("p1"); // Alice has higher score
    expect(board1.entries[1].playerId).toBe("p3");
  });

  it("handles bye boards (no black player)", () => {
    const byePairings: BoardPairingInput[] = [{
      boardNumber: 1, whitePlayerId: "p1", blackPlayerId: null,
      result: "BYE", whitePlayerName: "Alice", blackPlayerName: null,
      whitePlayerRating: 2400, blackPlayerRating: 0,
      homeTeamId: "a", homeTeamName: "Alpha", awayTeamId: null, awayTeamName: null,
    }];
    const result = calculateBoardPerformanceFromData(byePairings, 1);
    const board1 = result.find((b) => b.boardNumber === 1)!;
    expect(board1.entries).toHaveLength(1);
    expect(board1.entries[0].score).toBe(1);
    expect(board1.entries[0].gamesPlayed).toBe(1);
  });

  it("skips NOT_PLAYED pairings entirely (no gamesPlayed, no entries)", () => {
    const notPlayed: BoardPairingInput[] = [{
      boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p3",
      result: "NOT_PLAYED", whitePlayerName: "Alice", blackPlayerName: "Charlie",
      whitePlayerRating: 2400, blackPlayerRating: 2300,
      homeTeamId: "a", homeTeamName: "Alpha", awayTeamId: "b", awayTeamName: "Beta",
    }];
    const result = calculateBoardPerformanceFromData(notPlayed, 1);
    expect(result[0].entries).toHaveLength(0);
  });

  it("emits empty rows for boards without pairings up to boardCount", () => {
    const result = calculateBoardPerformanceFromData(pairings, 4);
    expect(result).toHaveLength(4);
    expect(result.map((r) => r.boardNumber)).toEqual([1, 2, 3, 4]);
    expect(result[2].entries).toEqual([]);
    expect(result[3].entries).toEqual([]);
  });

  it("rounds percentages to whole numbers (0.5/3 → 17%)", () => {
    const base = {
      boardNumber: 1, whitePlayerName: "W", blackPlayerName: "B",
      whitePlayerRating: 2000, blackPlayerRating: 2000,
      homeTeamId: "a", homeTeamName: "Alpha", awayTeamId: "b", awayTeamName: "Beta",
    };
    const threeGames: BoardPairingInput[] = [
      { ...base, whitePlayerId: "x", blackPlayerId: "o1", result: "DRAW" },
      { ...base, whitePlayerId: "x", blackPlayerId: "o2", result: "BLACK_WIN" },
      { ...base, whitePlayerId: "x", blackPlayerId: "o3", result: "BLACK_WIN" },
    ];
    const result = calculateBoardPerformanceFromData(threeGames, 1);
    const x = result[0].entries.find((e) => e.playerId === "x")!;
    expect(x.score).toBe(0.5);
    expect(x.gamesPlayed).toBe(3);
    expect(x.percentage).toBe(17); // Math.round(16.66…)
  });

  it("breaks equal scores by higher percentage (fewer games first)", () => {
    const base = {
      boardNumber: 1, whitePlayerName: "W", blackPlayerName: "B",
      whitePlayerRating: 2000, blackPlayerRating: 2000,
      homeTeamId: "a", homeTeamName: "Alpha", awayTeamId: "b", awayTeamName: "Beta",
    };
    const mixed: BoardPairingInput[] = [
      // "one" scores 1/1 = 100%
      { ...base, whitePlayerId: "one", blackPlayerId: "o1", result: "WHITE_WIN" },
      // "two" scores 1/2 = 50% (a win and a loss)
      { ...base, whitePlayerId: "two", blackPlayerId: "o2", result: "WHITE_WIN" },
      { ...base, whitePlayerId: "two", blackPlayerId: "o3", result: "BLACK_WIN" },
    ];
    const result = calculateBoardPerformanceFromData(mixed, 1);
    const ids = result[0].entries.map((e) => e.playerId);
    expect(ids.indexOf("one")).toBeLessThan(ids.indexOf("two"));
    const one = result[0].entries.find((e) => e.playerId === "one")!;
    const two = result[0].entries.find((e) => e.playerId === "two")!;
    expect(one.score).toBe(1);
    expect(two.score).toBe(1);
    expect(one.percentage).toBe(100);
    expect(two.percentage).toBe(50);
  });

  // altbach-day FINDING-15: a board's players are listed under the team they
  // sat for (`BoardPairing.whiteIsHome`), so the away team's white player on
  // board 2 is not credited to the home team.
  it("lists each player under the team they sat for, the away player on white included", () => {
    const rows: BoardPairingInput[] = [
      {
        boardNumber: 2, whitePlayerId: "away2", blackPlayerId: "home2",
        result: "WHITE_WIN", whitePlayerName: "Away Two", blackPlayerName: "Home Two",
        whitePlayerRating: 2000, blackPlayerRating: 2000,
        homeTeamId: "a", homeTeamName: "Alpha", awayTeamId: "b", awayTeamName: "Beta",
        whiteIsHome: false,
      },
    ];
    const board2 = calculateBoardPerformanceFromData(rows, 2).find((b) => b.boardNumber === 2)!;
    const team = (id: string) => board2.entries.find((e) => e.playerId === id)!.teamName;
    expect(team("away2")).toBe("Beta");
    expect(team("home2")).toBe("Alpha");
  });
});
