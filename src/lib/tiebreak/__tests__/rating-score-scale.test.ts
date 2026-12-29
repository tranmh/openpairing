import { describe, it, expect } from "vitest";
import type { PairingsAccordingTo } from "@/generated/prisma/client";
import { buildContext } from "../context";
import { calculatePerformance } from "../performance";
import type { PlayerData, RoundData, TournamentSettings } from "../types";

// Regression for the inflated "Rating-Vorschau" bug.
//
// The DWZ/Elo preview and the PERFORMANCE tiebreak need the chess game result
// (1 / 0.5 / 0). `OpponentResult.score` carries the TOURNAMENT-scaled points
// (e.g. 3 / 1 / 0 for GAME_POINTS_3_1_0), which is correct for standings /
// Buchholz / Sonneborn-Berger but wrong for any Elo-style math. Feeding 3/1/0
// into the rating formulas inflated W ~3x while the expected score We stayed on
// the 0-1 scale, producing absurd previews (e.g. +379) and performance ratings
// thousands of points above the field.
//
// `OpponentResult.gameScore` is the normalized 1/0.5/0 result that every rating
// consumer must use instead.

function makePlayers(count: number): PlayerData[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    ratingNational: 2000,
    ratingInternational: 2000,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank: i + 1,
    rankCorrection: null,
    pointsAdd: null,
    dwzIndex: null,
    birthDate: null,
  }));
}

const settingsFor = (system: PairingsAccordingTo): TournamentSettings => ({
  pairingsAccordingTo: system,
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
});

const ALL_SYSTEMS: PairingsAccordingTo[] = [
  "GAME_POINTS_1_HALF_0",
  "MATCH_POINTS_2_1_0",
  "GAME_POINTS_3_1_0",
];

describe("OpponentResult.gameScore is always normalized 1/0.5/0", () => {
  const rounds: RoundData[] = [
    {
      roundNumber: 1,
      pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" }],
    },
    {
      roundNumber: 2,
      pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" }],
    },
  ];

  for (const system of ALL_SYSTEMS) {
    it(`${system}: gameScore stays 1/0.5/0 while score follows the system`, () => {
      const ctx = buildContext(makePlayers(2), rounds, settingsFor(system));
      const p1 = ctx.playerOpponents.get("p1")!;
      // Round 1: p1 win, Round 2: p1 draw.
      expect(p1.map((o) => o.gameScore)).toEqual([1, 0.5]);
      const p2 = ctx.playerOpponents.get("p2")!;
      // p2 lost then drew.
      expect(p2.map((o) => o.gameScore)).toEqual([0, 0.5]);
    });
  }

  it("GAME_POINTS_3_1_0: tournament-scaled score is unchanged (3/1/0)", () => {
    const ctx = buildContext(makePlayers(2), rounds, settingsFor("GAME_POINTS_3_1_0"));
    const p1 = ctx.playerOpponents.get("p1")!;
    expect(p1.map((o) => o.score)).toEqual([3, 1]);
    // ...but the rating-facing gameScore is normalized.
    expect(p1.map((o) => o.gameScore)).toEqual([1, 0.5]);
  });
});

describe("calculatePerformance uses normalized scores (no 3/1/0 inflation)", () => {
  // p1 (2000) plays four 2000-rated opponents: 2 wins, 1 draw, 1 loss = 2.5/4.
  // Expected performance (FIDE C.07 art. 10.2): ARO 2000 + dp(.625 → .63) 95 = 2095,
  // regardless of the points-scoring system.
  const rounds: RoundData[] = [
    { roundNumber: 1, pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" }] },
    { roundNumber: 2, pairings: [{ whitePlayerId: "p1", blackPlayerId: "p3", result: "WHITE_WIN" }] },
    { roundNumber: 3, pairings: [{ whitePlayerId: "p1", blackPlayerId: "p4", result: "DRAW" }] },
    { roundNumber: 4, pairings: [{ whitePlayerId: "p1", blackPlayerId: "p5", result: "BLACK_WIN" }] },
  ];

  for (const system of ALL_SYSTEMS) {
    it(`${system}: performance 2095 (scorePercent never exceeds 1)`, () => {
      const ctx = buildContext(makePlayers(5), rounds, settingsFor(system));
      const perf = calculatePerformance(ctx, "p1");
      expect(perf).toBe(2095);
    });
  }
});
