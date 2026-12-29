// src/lib/reports/__tests__/crosstable.test.ts
import { describe, it, expect } from "vitest";
import { buildCrosstableMatrix, buildTeamCrosstableMatrix } from "../crosstable";

describe("buildCrosstableMatrix", () => {
  const players = [
    { playerId: "p1", name: "Alice", rating: 2400, rank: 1, score: 2 },
    { playerId: "p2", name: "Bob", rating: 2300, rank: 2, score: 1.5 },
    { playerId: "p3", name: "Charlie", rating: 2200, rank: 3, score: 0.5 },
  ];

  const rounds = [
    {
      roundNumber: 1,
      pairings: [
        { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" as const },
        { whitePlayerId: "p3", blackPlayerId: null, result: "BYE" as const },
      ],
    },
    {
      roundNumber: 2,
      pairings: [
        { whitePlayerId: "p2", blackPlayerId: "p3", result: "DRAW" as const },
        { whitePlayerId: "p1", blackPlayerId: null, result: "BYE" as const },
      ],
    },
  ];

  it("returns one row per player in standings order", () => {
    const matrix = buildCrosstableMatrix(players, rounds);
    expect(matrix).toHaveLength(3);
    expect(matrix[0].playerId).toBe("p1");
    expect(matrix[1].playerId).toBe("p2");
    expect(matrix[2].playerId).toBe("p3");
  });

  it("marks self-cells as null", () => {
    const matrix = buildCrosstableMatrix(players, rounds);
    expect(matrix[0].cells[0]).toBeNull();
    expect(matrix[1].cells[1]).toBeNull();
    expect(matrix[2].cells[2]).toBeNull();
  });

  it("populates opponent results correctly", () => {
    const matrix = buildCrosstableMatrix(players, rounds);
    const aliceVsBob = matrix[0].cells[1];
    expect(aliceVsBob).not.toBeNull();
    expect(aliceVsBob!.results).toHaveLength(1);
    expect(aliceVsBob!.results[0].score).toBe("1");
    expect(aliceVsBob!.results[0].roundNumber).toBe(1);
  });

  it("shows loss from opponent perspective", () => {
    const matrix = buildCrosstableMatrix(players, rounds);
    const bobVsAlice = matrix[1].cells[0];
    expect(bobVsAlice).not.toBeNull();
    expect(bobVsAlice!.results[0].score).toBe("0");
  });

  it("shows draw correctly", () => {
    const matrix = buildCrosstableMatrix(players, rounds);
    const bobVsCharlie = matrix[1].cells[2];
    expect(bobVsCharlie).not.toBeNull();
    expect(bobVsCharlie!.results[0].score).toBe("\u00BD");
  });

  it("leaves unplayed matchups as empty results", () => {
    const matrix = buildCrosstableMatrix(players, rounds);
    const aliceVsCharlie = matrix[0].cells[2];
    expect(aliceVsCharlie).not.toBeNull();
    expect(aliceVsCharlie!.results).toHaveLength(0);
  });

  it("handles multiple games between same players (double RR)", () => {
    const doubleRounds = [
      ...rounds,
      {
        roundNumber: 3,
        pairings: [
          { whitePlayerId: "p2", blackPlayerId: "p1", result: "DRAW" as const },
        ],
      },
    ];
    const matrix = buildCrosstableMatrix(players, doubleRounds);
    const aliceVsBob = matrix[0].cells[1];
    expect(aliceVsBob!.results).toHaveLength(2);
    expect(aliceVsBob!.results[0].score).toBe("1");
    expect(aliceVsBob!.results[1].score).toBe("\u00BD");
  });

  // H1 edges: forfeits are a real (non-bye) pairing with both players present
  // \u2014 unlike a BYE, a forfeit-with-opponent DOES reach formatResultCompact
  // and must show the correct symbol on both sides of the cell.
  describe("forfeits (with a real opponent, not a bye)", () => {
    const forfeitRounds = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN_FORFEIT" as const },
        ],
      },
      {
        roundNumber: 2,
        pairings: [
          { whitePlayerId: "p2", blackPlayerId: "p3", result: "BLACK_WIN_FORFEIT" as const },
        ],
      },
      {
        roundNumber: 3,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p3", result: "DOUBLE_FORFEIT" as const },
        ],
      },
    ];

    it("shows '+' for the winner and '-' for the loser of a white-forfeit-win", () => {
      const matrix = buildCrosstableMatrix(players, forfeitRounds);
      expect(matrix[0].cells[1]!.results[0].score).toBe("+"); // p1 (white) won by forfeit
      expect(matrix[1].cells[0]!.results[0].score).toBe("-"); // p2 (black) forfeited
    });

    it("shows '+' for the winner and '-' for the loser of a black-forfeit-win", () => {
      const matrix = buildCrosstableMatrix(players, forfeitRounds);
      expect(matrix[1].cells[2]!.results[0].score).toBe("-"); // p2 (white) forfeited
      expect(matrix[2].cells[1]!.results[0].score).toBe("+"); // p3 (black) won by forfeit
    });

    it("shows '-' on BOTH sides for a double forfeit (neither player credited)", () => {
      const matrix = buildCrosstableMatrix(players, forfeitRounds);
      expect(matrix[0].cells[2]!.results[0].score).toBe("-");
      expect(matrix[2].cells[0]!.results[0].score).toBe("-");
    });
  });

  describe("edge cases", () => {
    it("returns an empty array for zero players", () => {
      expect(buildCrosstableMatrix([], [])).toEqual([]);
    });

    it("returns a single row whose only cell is the null self-cell for one player", () => {
      const solo = [{ playerId: "p1", name: "Alice", rating: 2400, rank: 1, score: 0 }];
      const matrix = buildCrosstableMatrix(solo, []);
      expect(matrix).toHaveLength(1);
      expect(matrix[0].cells).toEqual([null]);
    });

    it("silently ignores a pairing referencing a player id outside the standings list", () => {
      // e.g. a withdrawn/removed player whose historical pairing row lingers.
      const withdrawnRounds = [
        {
          roundNumber: 1,
          pairings: [
            { whitePlayerId: "p1", blackPlayerId: "ghost", result: "WHITE_WIN" as const },
          ],
        },
      ];
      expect(() => buildCrosstableMatrix(players, withdrawnRounds)).not.toThrow();
      const matrix = buildCrosstableMatrix(players, withdrawnRounds);
      // No crash, and no phantom cell content leaks onto a real player's row.
      expect(matrix[0].cells[1]!.results).toHaveLength(0);
      expect(matrix[0].cells[2]!.results).toHaveLength(0);
    });
  });
});

describe("buildTeamCrosstableMatrix", () => {
  const teams = [
    { teamId: "t1", name: "Alpha", rank: 1, matchPoints: 4, gamePoints: 6 },
    { teamId: "t2", name: "Beta", rank: 2, matchPoints: 2, gamePoints: 4 },
    { teamId: "t3", name: "Gamma", rank: 3, matchPoints: 0, gamePoints: 2 },
  ];

  const teamRounds = [
    {
      roundNumber: 1,
      teamPairings: [
        { homeTeamId: "t1", awayTeamId: "t2", homeScore: 3, awayScore: 1 },
        { homeTeamId: "t3", awayTeamId: null, homeScore: 4, awayScore: 0 }, // team bye
      ],
    },
    {
      roundNumber: 2,
      teamPairings: [
        { homeTeamId: "t2", awayTeamId: "t3", homeScore: 2, awayScore: 2 },
      ],
    },
  ];

  it("returns one row per team in standings order", () => {
    const matrix = buildTeamCrosstableMatrix(teams, teamRounds);
    expect(matrix).toHaveLength(3);
    expect(matrix.map((r) => r.teamId)).toEqual(["t1", "t2", "t3"]);
  });

  it("marks self-cells as null", () => {
    const matrix = buildTeamCrosstableMatrix(teams, teamRounds);
    expect(matrix[0].cells[0]).toBeNull();
    expect(matrix[1].cells[1]).toBeNull();
    expect(matrix[2].cells[2]).toBeNull();
  });

  it("populates the home team's cell with the match score as-is", () => {
    const matrix = buildTeamCrosstableMatrix(teams, teamRounds);
    const alphaVsBeta = matrix[0].cells[1];
    expect(alphaVsBeta!.results).toHaveLength(1);
    expect(alphaVsBeta!.results[0]).toEqual({ homeScore: 3, awayScore: 1, roundNumber: 1 });
  });

  it("mirrors home/away scores for the away team's cell (not a naive copy)", () => {
    const matrix = buildTeamCrosstableMatrix(teams, teamRounds);
    const betaVsAlpha = matrix[1].cells[0];
    expect(betaVsAlpha!.results).toHaveLength(1);
    // Beta was away (lost 1-3): from Beta's row, Beta's own score comes first.
    expect(betaVsAlpha!.results[0]).toEqual({ homeScore: 1, awayScore: 3, roundNumber: 1 });
  });

  it("skips team-bye rows (awayTeamId null) without crediting a phantom opponent", () => {
    const matrix = buildTeamCrosstableMatrix(teams, teamRounds);
    // Gamma had a bye in round 1 and a real match in round 2 vs Beta only.
    expect(matrix[2].cells[0]!.results).toHaveLength(0); // Gamma vs Alpha: never played
    expect(matrix[2].cells[1]!.results).toHaveLength(1); // Gamma vs Beta: round 2 draw
  });

  it("leaves never-played matchups as empty results", () => {
    const matrix = buildTeamCrosstableMatrix(teams, teamRounds);
    expect(matrix[0].cells[2]!.results).toHaveLength(0); // Alpha vs Gamma never played
  });

  describe("edge cases", () => {
    it("returns an empty array for zero teams", () => {
      expect(buildTeamCrosstableMatrix([], [])).toEqual([]);
    });

    it("returns a single row whose only cell is the null self-cell for one team", () => {
      const solo = [{ teamId: "t1", name: "Alpha", rank: 1, matchPoints: 0, gamePoints: 0 }];
      const matrix = buildTeamCrosstableMatrix(solo, []);
      expect(matrix).toHaveLength(1);
      expect(matrix[0].cells).toEqual([null]);
    });

    it("silently ignores a pairing referencing a team id outside the standings list", () => {
      const withdrawnRounds = [
        {
          roundNumber: 1,
          teamPairings: [
            { homeTeamId: "t1", awayTeamId: "ghost-team", homeScore: 4, awayScore: 0 },
          ],
        },
      ];
      expect(() => buildTeamCrosstableMatrix(teams, withdrawnRounds)).not.toThrow();
      const matrix = buildTeamCrosstableMatrix(teams, withdrawnRounds);
      expect(matrix[0].cells[1]!.results).toHaveLength(0);
      expect(matrix[0].cells[2]!.results).toHaveLength(0);
    });
  });
});
