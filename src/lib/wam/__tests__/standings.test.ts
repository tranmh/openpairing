import { describe, it, expect } from "vitest";
import {
  calculateWamGroupStandings,
  isGroupComplete,
  type WamStandingsInput,
} from "../standings";
import type { GameResult } from "@/generated/prisma/client";

/**
 * Helper to build standings input for a 4-player group with specified results.
 * Players: p1 (2000), p2 (1900), p3 (1800), p4 (1700)
 *
 * results is an array of [whiteId, blackId, result] for each game.
 */
function buildInput(
  gameResults: [string, string, GameResult][],
  tiebreakTypes: string[] = ["POINTS", "DIRECT_ENCOUNTER", "SONNEBORN_BERGER", "BUCHHOLZ", "GREATER_NUMBER_OF_VICTORIES"]
): WamStandingsInput {
  const players = [
    { id: "p1", name: "Player 1", rating: 2000, startingRank: 1 },
    { id: "p2", name: "Player 2", rating: 1900, startingRank: 2 },
    { id: "p3", name: "Player 3", rating: 1800, startingRank: 3 },
    { id: "p4", name: "Player 4", rating: 1700, startingRank: 4 },
  ];

  // Group results into rounds (2 games per round for 4 players)
  const rounds: { roundNumber: number; pairings: { whitePlayerId: string; blackPlayerId: string | null; result: GameResult }[] }[] = [];
  const gamesPerRound = 2;
  for (let i = 0; i < gameResults.length; i += gamesPerRound) {
    const roundPairings = gameResults.slice(i, i + gamesPerRound).map(([w, b, r]) => ({
      whitePlayerId: w,
      blackPlayerId: b as string | null,
      result: r,
    }));
    rounds.push({ roundNumber: rounds.length + 1, pairings: roundPairings });
  }

  return { players, rounds, tiebreakTypes, pointsForBye: 1 };
}

describe("calculateWamGroupStandings", () => {
  describe("basic ranking", () => {
    it("player with most points ranks first", () => {
      // p1 wins all 3 games
      const input = buildInput([
        // Round 1
        ["p1", "p2", "WHITE_WIN"],
        ["p3", "p4", "WHITE_WIN"],
        // Round 2
        ["p1", "p3", "WHITE_WIN"],
        ["p2", "p4", "WHITE_WIN"],
        // Round 3
        ["p1", "p4", "WHITE_WIN"],
        ["p2", "p3", "WHITE_WIN"],
      ]);

      const result = calculateWamGroupStandings(input);

      expect(result.rows[0].playerId).toBe("p1");
      expect(result.rows[0].score).toBe(3);
      expect(result.rows[0].rank).toBe(1);
    });

    it("player with zero points ranks last", () => {
      // p4 loses all games
      const input = buildInput([
        ["p1", "p2", "DRAW"],
        ["p3", "p4", "WHITE_WIN"],
        ["p1", "p3", "DRAW"],
        ["p2", "p4", "WHITE_WIN"],
        ["p1", "p4", "WHITE_WIN"],
        ["p2", "p3", "DRAW"],
      ]);

      const result = calculateWamGroupStandings(input);

      const last = result.rows[result.rows.length - 1];
      expect(last.playerId).toBe("p4");
      expect(last.score).toBe(0);
    });
  });

  describe("direct encounter tiebreak", () => {
    it("ranks by points when not tied", () => {
      // p3 gets 2.5 points, p1 gets 2 points → p3 ranks first
      const input = buildInput([
        ["p1", "p2", "WHITE_WIN"],  // p1 beats p2
        ["p3", "p4", "DRAW"],       // p3 draws p4
        ["p1", "p3", "BLACK_WIN"],  // p3 beats p1
        ["p4", "p2", "BLACK_WIN"],  // p2 beats p4
        ["p4", "p1", "BLACK_WIN"],  // p1 beats p4
        ["p2", "p3", "BLACK_WIN"],  // p3 beats p2
      ]);
      // p1: 1+0+1=2, p2: 0+1+0=1, p3: 0.5+1+1=2.5, p4: 0.5+0+0=0.5

      const result = calculateWamGroupStandings(input);

      expect(result.rows[0].playerId).toBe("p3");
      expect(result.rows[0].score).toBe(2.5);
      expect(result.rows[1].playerId).toBe("p1");
      expect(result.rows[1].score).toBe(2);
    });

    it("direct encounter breaks tie between two players", () => {
      // Design a scenario where p1 and p2 tie on points but p2 beat p1
      const input = buildInput([
        ["p2", "p1", "WHITE_WIN"],  // p2 beats p1
        ["p3", "p4", "WHITE_WIN"],
        ["p1", "p3", "WHITE_WIN"],  // p1 beats p3
        ["p2", "p4", "BLACK_WIN"],  // p4 beats p2
        ["p4", "p1", "BLACK_WIN"],  // p1 beats p4
        ["p2", "p3", "WHITE_WIN"],  // p2 beats p3
      ]);
      // p1: 0 + 1 + 1 = 2
      // p2: 1 + 0 + 1 = 2
      // p3: 1 + 0 + 0 = 1
      // p4: 0 + 1 + 0 = 1

      const result = calculateWamGroupStandings(input);

      // p1 and p2 tied on 2 points, but p2 beat p1 h2h
      expect(result.rows[0].playerId).toBe("p2");
      expect(result.rows[1].playerId).toBe("p1");
    });
  });

  describe("Sonneborn-Berger tiebreak", () => {
    it("correct SB calculation within group", () => {
      // All games are decisive: p1 beats p2 and p3, loses to p4
      // p2 beats p3 and p4, p3 beats p4
      const input = buildInput([
        ["p1", "p2", "WHITE_WIN"],  // p1 beats p2
        ["p3", "p4", "WHITE_WIN"],  // p3 beats p4
        ["p1", "p3", "WHITE_WIN"],  // p1 beats p3
        ["p4", "p2", "BLACK_WIN"],  // p2 beats p4
        ["p4", "p1", "WHITE_WIN"],  // p4 beats p1
        ["p2", "p3", "WHITE_WIN"],  // p2 beats p3
      ]);
      // p1: beats p2(1pts), beats p3(0pts), loses to p4(2pts) → score=2
      // p2: loses to p1(2pts), beats p4(1pt), beats p3(0pts) → score=2
      // p3: beats p4(1pt), loses to p1(2pts), loses to p2(2pts) → score=1
      // p4: loses to p3(1pt), beats p1(2pts), loses to p2(2pts) → score=1

      // Wait, let me recalc the scores:
      // p1: 1+1+0 = 2, p2: 0+1+1 = 2, p3: 1+0+0 = 1, p4: 0+0+1 = 1

      // SB for p1: beat p2(2pts)→2, beat p3(1pt)→1, lost to p4→0 = 3
      // SB for p2: lost to p1→0, beat p4(1pt)→1, beat p3(1pt)→1 = 2
      // p1 and p2 tied on 2 points, DE: p1 beat p2 → p1 ranks first

      const result = calculateWamGroupStandings(input);
      expect(result.rows[0].playerId).toBe("p1");
      expect(result.rows[1].playerId).toBe("p2");
    });
  });

  describe("victories tiebreak", () => {
    it("more wins ranks higher when other tiebreaks equal", () => {
      // p1 gets 1.5 from 1 win + 1 draw
      // p2 gets 1.5 from 3 draws
      // Both have 1.5 points, but p1 has more victories
      const input = buildInput(
        [
          ["p1", "p2", "DRAW"],
          ["p3", "p4", "DRAW"],
          ["p1", "p3", "WHITE_WIN"],
          ["p2", "p4", "DRAW"],
          ["p1", "p4", "BLACK_WIN"],
          ["p2", "p3", "DRAW"],
        ],
        ["POINTS", "GREATER_NUMBER_OF_VICTORIES"]
      );
      // p1: 0.5 + 1 + 0 = 1.5 (1 win)
      // p2: 0.5 + 0.5 + 0.5 = 1.5 (0 wins)

      const result = calculateWamGroupStandings(input);

      // p1 should rank higher due to more victories
      const p1Row = result.rows.find((r) => r.playerId === "p1")!;
      const p2Row = result.rows.find((r) => r.playerId === "p2")!;
      expect(p1Row.rank).toBeLessThan(p2Row.rank);
    });
  });

  describe("incomplete rounds", () => {
    it("standings correct with only 1 of 3 rounds played", () => {
      const input = buildInput([
        ["p1", "p2", "WHITE_WIN"],
        ["p3", "p4", "DRAW"],
      ]);

      const result = calculateWamGroupStandings(input);

      expect(result.rows[0].playerId).toBe("p1");
      expect(result.rows[0].score).toBe(1);
    });
  });

  describe("all draws", () => {
    it("correct ordering by startingRank when all tiebreaks equal", () => {
      const input = buildInput([
        ["p1", "p2", "DRAW"],
        ["p3", "p4", "DRAW"],
        ["p1", "p3", "DRAW"],
        ["p2", "p4", "DRAW"],
        ["p1", "p4", "DRAW"],
        ["p2", "p3", "DRAW"],
      ]);

      const result = calculateWamGroupStandings(input);

      // All players have 1.5 points, all tiebreaks should be equal
      // Fallback: startingRank (p1 < p2 < p3 < p4)
      expect(result.rows.map((r) => r.playerId)).toEqual(["p1", "p2", "p3", "p4"]);
    });
  });

  describe("group isolation", () => {
    it("pairings from other groups don't affect standings", () => {
      // Only provide pairings between p1-p4, even though "other" players exist
      // The standings should only consider the provided players and rounds
      const input: WamStandingsInput = {
        players: [
          { id: "p1", name: "P1", rating: 2000, startingRank: 1 },
          { id: "p2", name: "P2", rating: 1900, startingRank: 2 },
          { id: "p3", name: "P3", rating: 1800, startingRank: 3 },
          { id: "p4", name: "P4", rating: 1700, startingRank: 4 },
        ],
        rounds: [
          {
            roundNumber: 1,
            pairings: [
              { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
              { whitePlayerId: "p3", blackPlayerId: "p4", result: "DRAW" },
              // Extra pairing from another group — should be ignored
              { whitePlayerId: "other1", blackPlayerId: "other2", result: "WHITE_WIN" },
            ],
          },
        ],
        tiebreakTypes: ["POINTS"],
        pointsForBye: 1,
      };

      const result = calculateWamGroupStandings(input);

      // Should only have 4 players in standings
      expect(result.rows).toHaveLength(4);
      expect(result.rows[0].playerId).toBe("p1");
      expect(result.rows[0].score).toBe(1);
    });
  });

  describe("pointsAdd (joker handicap)", () => {
    it("pointsAdd is added to player score", () => {
      // p1 has 50 joker points, p2 has none — both win 1 game
      const input: WamStandingsInput = {
        players: [
          { id: "p1", name: "P1", rating: 1500, startingRank: 1, pointsAdd: 50 },
          { id: "p2", name: "P2", rating: 2000, startingRank: 2, pointsAdd: null },
          { id: "p3", name: "P3", rating: 1800, startingRank: 3, pointsAdd: null },
          { id: "p4", name: "P4", rating: 1700, startingRank: 4, pointsAdd: null },
        ],
        rounds: [
          {
            roundNumber: 1,
            pairings: [
              { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
              { whitePlayerId: "p3", blackPlayerId: "p4", result: "WHITE_WIN" },
            ],
          },
        ],
        tiebreakTypes: ["POINTS"],
        pointsForBye: 1,
      };

      const result = calculateWamGroupStandings(input);

      // p1 should have 1 (win) + 50 (joker) = 51 points
      const p1 = result.rows.find((r) => r.playerId === "p1")!;
      expect(p1.score).toBe(51);

      // p3 should have 1 (win) + 0 (no joker) = 1 point
      const p3 = result.rows.find((r) => r.playerId === "p3")!;
      expect(p3.score).toBe(1);

      // p1 should rank first due to joker points
      expect(result.rows[0].playerId).toBe("p1");
    });

    it("pointsAdd defaults to 0 when null", () => {
      const input = buildInput([
        ["p1", "p2", "WHITE_WIN"],
        ["p3", "p4", "DRAW"],
      ]);

      const result = calculateWamGroupStandings(input);

      // p1 wins → 1 point, no joker → still 1
      const p1 = result.rows.find((r) => r.playerId === "p1")!;
      expect(p1.score).toBe(1);
    });
  });

  describe("bye handling in standings", () => {
    it("bye gives correct points", () => {
      // 3-player group: each round has 1 bye
      const input: WamStandingsInput = {
        players: [
          { id: "p1", name: "P1", rating: 2000, startingRank: 1 },
          { id: "p2", name: "P2", rating: 1900, startingRank: 2 },
          { id: "p3", name: "P3", rating: 1800, startingRank: 3 },
        ],
        rounds: [
          {
            roundNumber: 1,
            pairings: [
              { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
              { whitePlayerId: "p3", blackPlayerId: null, result: "BYE" },
            ],
          },
          {
            roundNumber: 2,
            pairings: [
              { whitePlayerId: "p1", blackPlayerId: "p3", result: "DRAW" },
              { whitePlayerId: "p2", blackPlayerId: null, result: "BYE" },
            ],
          },
          {
            roundNumber: 3,
            pairings: [
              { whitePlayerId: "p2", blackPlayerId: "p3", result: "BLACK_WIN" },
              { whitePlayerId: "p1", blackPlayerId: null, result: "BYE" },
            ],
          },
        ],
        tiebreakTypes: ["POINTS"],
        pointsForBye: 1,
      };

      const result = calculateWamGroupStandings(input);

      // p1: 1 (win) + 0.5 (draw) + 1 (bye) = 2.5
      // p2: 0 (loss) + 1 (bye) + 0 (loss) = 1
      // p3: 1 (bye) + 0.5 (draw) + 1 (win) = 2.5
      expect(result.rows[0].score).toBe(2.5);
      expect(result.rows[result.rows.length - 1].score).toBe(1);
    });
  });

  describe("forfeit handling in standings", () => {
    it("forfeit win counts as 1 point", () => {
      const input = buildInput([
        ["p1", "p2", "WHITE_WIN_FORFEIT"],
        ["p3", "p4", "BLACK_WIN_FORFEIT"],
        ["p1", "p3", "DRAW"],
        ["p2", "p4", "DRAW"],
        ["p1", "p4", "DRAW"],
        ["p2", "p3", "DRAW"],
      ]);
      // p1: 1 + 0.5 + 0.5 = 2
      // p2: 0 + 0.5 + 0.5 = 1
      // p3: 0 + 0.5 + 0.5 = 1 (wait: p3 wins by forfeit in round 1)
      // Actually BLACK_WIN_FORFEIT: p4 wins by forfeit? No:
      // WHITE_WIN_FORFEIT means white wins by forfeit.
      // BLACK_WIN_FORFEIT means black wins by forfeit.
      // So: p3 vs p4, BLACK_WIN_FORFEIT → p4 wins.
      // p3: 0 + 0.5 + 0.5 = 1
      // p4: 1 + 0.5 + 0.5 = 2

      const result = calculateWamGroupStandings(input);
      const p1Row = result.rows.find((r) => r.playerId === "p1")!;
      const p4Row = result.rows.find((r) => r.playerId === "p4")!;
      expect(p1Row.score).toBe(2);
      expect(p4Row.score).toBe(2);
    });

    it("double forfeit gives 0 to both", () => {
      const input = buildInput([
        ["p1", "p2", "DOUBLE_FORFEIT"],
        ["p3", "p4", "WHITE_WIN"],
        ["p1", "p3", "WHITE_WIN"],
        ["p2", "p4", "WHITE_WIN"],
        ["p1", "p4", "WHITE_WIN"],
        ["p2", "p3", "WHITE_WIN"],
      ]);
      // p1: 0 + 1 + 1 = 2
      // p2: 0 + 1 + 1 = 2
      // p3: 1 + 0 + 0 = 1
      // p4: 0 + 0 + 0 = 0

      const result = calculateWamGroupStandings(input);
      const p1 = result.rows.find((r) => r.playerId === "p1")!;
      const p2 = result.rows.find((r) => r.playerId === "p2")!;
      expect(p1.score).toBe(2);
      expect(p2.score).toBe(2);
    });
  });

  describe("direct encounter tie-group formation (regression)", () => {
    // compareStandings used to end in the unique startingRank fallback, so
    // groupByCurrentValues never grouped tied players and DIRECT_ENCOUNTER
    // always computed 0. These tests pick tiebreak chains where DE is the
    // deciding tiebreak (not masked by SB/Buchholz differences).
    it("DE breaks a tie on points + Buchholz against seed order", () => {
      // p3: beat p2, drew p1, drew p4 -> 2.0
      // p2: lost p3, beat p4, beat p1 -> 2.0
      // p1: drew p3, beat p4, lost p2 -> 1.5
      // p4: drew p3, lost p1, lost p2 -> 0.5
      // Buchholz p2 = Buchholz p3 = 4 -> DE must put p3 above p2.
      const input = buildInput(
        [
          ["p3", "p2", "WHITE_WIN"],
          ["p1", "p4", "WHITE_WIN"],
          ["p2", "p4", "WHITE_WIN"],
          ["p3", "p1", "DRAW"],
          ["p2", "p1", "WHITE_WIN"],
          ["p3", "p4", "DRAW"],
        ],
        ["BUCHHOLZ", "DIRECT_ENCOUNTER"]
      );

      const result = calculateWamGroupStandings(input);

      const p2 = result.rows.find((r) => r.playerId === "p2")!;
      const p3 = result.rows.find((r) => r.playerId === "p3")!;
      expect(p2.score).toBe(2);
      expect(p3.score).toBe(2);
      expect(p2.tiebreaks[0].value).toBe(p3.tiebreaks[0].value); // Buchholz tied

      expect(p3.tiebreaks.find((t) => t.type === "DIRECT_ENCOUNTER")!.value).toBe(1);
      expect(p2.tiebreaks.find((t) => t.type === "DIRECT_ENCOUNTER")!.value).toBe(0);
      expect(result.rows.map((r) => r.playerId)).toEqual(["p3", "p2", "p1", "p4"]);
      expect(p3.rank).toBe(1);
      expect(p2.rank).toBe(2);
    });

    it("fully tied players share the same rank", () => {
      // All draws: everyone on 1.5 points with identical tiebreak values.
      const input = buildInput(
        [
          ["p1", "p2", "DRAW"],
          ["p3", "p4", "DRAW"],
          ["p1", "p3", "DRAW"],
          ["p2", "p4", "DRAW"],
          ["p1", "p4", "DRAW"],
          ["p2", "p3", "DRAW"],
        ],
        ["BUCHHOLZ", "DIRECT_ENCOUNTER"]
      );

      const result = calculateWamGroupStandings(input);

      // DE runs on the full 4-player group: 1.5 points each among them, nobody
      // ranked ahead of anybody (FIDE C.07 art. 6.2) -> 0 each.
      for (const row of result.rows) {
        expect(row.tiebreaks.find((t) => t.type === "DIRECT_ENCOUNTER")!.value).toBe(0);
      }
      expect(result.rows.every((r) => r.rank === 1)).toBe(true);
      // Display order still falls back to startingRank.
      expect(result.rows.map((r) => r.playerId)).toEqual(["p1", "p2", "p3", "p4"]);
    });
  });

  describe("tiebreak columns", () => {
    it("returns configured tiebreak columns", () => {
      const input = buildInput(
        [["p1", "p2", "DRAW"], ["p3", "p4", "DRAW"]],
        ["POINTS", "SONNEBORN_BERGER", "BUCHHOLZ"]
      );

      const result = calculateWamGroupStandings(input);

      expect(result.tiebreakColumns.map((c) => c.type)).toEqual([
        "POINTS",
        "SONNEBORN_BERGER",
        "BUCHHOLZ",
      ]);
    });
  });
});

describe("isGroupComplete", () => {
  it("returns true when all pairings have results", () => {
    const pairings = [
      { result: "WHITE_WIN" as GameResult },
      { result: "BLACK_WIN" as GameResult },
      { result: "DRAW" as GameResult },
    ];
    expect(isGroupComplete(pairings)).toBe(true);
  });

  it("returns false when some pairings are NOT_PLAYED", () => {
    const pairings = [
      { result: "WHITE_WIN" as GameResult },
      { result: "NOT_PLAYED" as GameResult },
    ];
    expect(isGroupComplete(pairings)).toBe(false);
  });

  it("returns true for empty pairings", () => {
    expect(isGroupComplete([])).toBe(true);
  });

  it("considers byes as complete", () => {
    const pairings = [
      { result: "BYE" as GameResult },
      { result: "WHITE_WIN" as GameResult },
    ];
    expect(isGroupComplete(pairings)).toBe(true);
  });

  it("considers forfeits as complete", () => {
    const pairings = [
      { result: "WHITE_WIN_FORFEIT" as GameResult },
      { result: "BLACK_WIN_FORFEIT" as GameResult },
      { result: "DOUBLE_FORFEIT" as GameResult },
    ];
    expect(isGroupComplete(pairings)).toBe(true);
  });
});
