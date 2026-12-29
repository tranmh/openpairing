import { describe, it, expect } from "vitest";
import { calculateKoya } from "./koya";
import { buildContext } from "./context";
import type { PlayerData, RoundData, TournamentSettings } from "./types";

const settings: TournamentSettings = {
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
};

function makePlayer(id: string, rank: number): PlayerData {
  return {
    id,
    name: `Player ${id}`,
    ratingNational: 2000,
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

describe("calculateKoya", () => {
  it("counts points against opponents with 50%+ score", () => {
    // 4-player RR, 3 rounds
    // P1 beats P2, P3, P4 → 3/3
    // P2 beats P3, loses to P1, draws P4 → 1.5/3 (50%)
    // P3 beats P4, loses to P1, loses to P2 → 1/3 (33%)
    // P4 draws P2, loses to P1, loses to P3 → 0.5/3 (17%)
    const players = [
      makePlayer("p1", 1),
      makePlayer("p2", 2),
      makePlayer("p3", 3),
      makePlayer("p4", 4),
    ];

    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
          { whitePlayerId: "p3", blackPlayerId: "p4", result: "WHITE_WIN" },
        ],
      },
      {
        roundNumber: 2,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p3", result: "WHITE_WIN" },
          { whitePlayerId: "p2", blackPlayerId: "p4", result: "DRAW" },
        ],
      },
      {
        roundNumber: 3,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p4", result: "WHITE_WIN" },
          { whitePlayerId: "p2", blackPlayerId: "p3", result: "WHITE_WIN" },
        ],
      },
    ];

    const ctx = buildContext(players, rounds, settings);
    // totalRounds = 3, threshold = 1.5

    // P1 (3pts): opponents P2(1.5≥1.5✓), P3(1<1.5✗), P4(0.5<1.5✗)
    // Points vs qualifying: 1 (beat P2) = 1
    expect(calculateKoya(ctx, "p1")).toBe(1);

    // P2 (1.5pts): opponents P1(3≥1.5✓), P3(1<1.5✗), P4(0.5<1.5✗)
    // Points vs qualifying: 0 (lost to P1) = 0
    expect(calculateKoya(ctx, "p2")).toBe(0);

    // P3 (1pt): opponents P1(3≥1.5✓), P2(1.5≥1.5✓), P4(0.5<1.5✗)
    // Points vs qualifying: 0 (lost to P1) + 0 (lost to P2) = 0
    expect(calculateKoya(ctx, "p3")).toBe(0);
  });

  it("returns 0 when player has no opponents", () => {
    const players = [makePlayer("p1", 1)];
    const ctx = buildContext(players, [], settings);
    expect(calculateKoya(ctx, "p1")).toBe(0);
  });

  it("counts draws correctly against qualifying opponents", () => {
    // 3-player RR (3 rounds with byes)
    // All draws → each player has 1.5/3 = 50%
    const players = [
      makePlayer("p1", 1),
      makePlayer("p2", 2),
      makePlayer("p3", 3),
    ];

    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" },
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
          { whitePlayerId: "p2", blackPlayerId: "p3", result: "DRAW" },
          { whitePlayerId: "p1", blackPlayerId: null, result: "BYE" },
        ],
      },
    ];

    const ctx = buildContext(players, rounds, settings);
    // Each player: 1.5/3 = 50%. Threshold = 1.5. All qualify.
    // P1 vs P2(draw=0.5) + P3(draw=0.5) = 1.0
    expect(calculateKoya(ctx, "p1")).toBe(1);
  });
});
