import { describe, it, expect } from "vitest";
import { buildContext } from "../context";
import { calculateKoya } from "../koya";
import type { PlayerData, RoundData, TournamentSettings } from "../types";

/**
 * RISK-001 (test audit, batch 01): Koya threshold ignores the points scale.
 *
 * calculateKoya uses `threshold = totalRounds / 2`, which equals "50% score"
 * only under classic 1/0.5/0 scoring (max = 1 point/round). Under
 * MATCH_POINTS_2_1_0 the maximum is 2 points/round, so 50% = `totalRounds`
 * points — but the code still uses totalRounds/2, i.e. a 25% score. Opponents
 * far below 50% then wrongly qualify, inflating Koya values shown in
 * standings. FIDE C.02 (13.4.4 Koya): points achieved against all opponents
 * who have achieved 50% or more.
 *
 * Fixed: threshold = pointsForOutcome("win", pairingsAccordingTo) *
 * totalRounds / 2 (koya.ts).
 */

const SETTINGS: TournamentSettings = {
  pairingsAccordingTo: "MATCH_POINTS_2_1_0",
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

describe("Koya under MATCH_POINTS_2_1_0 (RISK-001)", () => {
  // 2 rounds, 2/1/0 scoring → max 4 points, 50% = 2 points.
  //   R1: p1 > p2, p3 > p4
  //   R2: p1 > p3, p2 = p4
  // Final: p1 = 4, p2 = 1 (25%), p3 = 2 (50%), p4 = 1 (25%).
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
  ];

  it(
    "only opponents at ≥50% of the MAXIMUM score qualify (p2 at 25% must not)",
    () => {
      const ctx = buildContext(players, rounds, SETTINGS);
      // Sanity on the bracket (2/1/0 scale).
      expect(ctx.playerScores.get("p1")).toBe(4);
      expect(ctx.playerScores.get("p2")).toBe(1);
      expect(ctx.playerScores.get("p3")).toBe(2);
      // Correct Koya for p1: only p3 (2/4 = 50%) qualifies → 2 points scored
      // against p3. The old threshold totalRounds/2 = 1 let p2 (25%) qualify
      // too and inflated the result to 4.
      expect(calculateKoya(ctx, "p1")).toBe(2);
    },
  );

  it("control: classic 1/0.5/0 scoring is unaffected (threshold = rounds/2 is correct there)", () => {
    const classic: TournamentSettings = {
      ...SETTINGS,
      pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
    };
    const ctx = buildContext(players, rounds, classic);
    // Scores: p1=2, p2=0.5, p3=1, p4=0.5; threshold = 1 → only p3 qualifies.
    expect(calculateKoya(ctx, "p1")).toBe(1);
  });
});
