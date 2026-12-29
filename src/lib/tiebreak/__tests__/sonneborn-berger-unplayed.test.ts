import { describe, it, expect } from "vitest";
import { buildContext } from "../context";
import { calculateSonnebornBerger } from "../sonneborn-berger";
import type { PlayerData, RoundData, TournamentSettings } from "../types";

/**
 * FIDE C.07 art. 16.4 (effective 1 March 2026) for Sonneborn-Berger: an
 * unplayed round of a Swiss tournament is a game against a dummy, with the
 * result the points awarded (full-point bye / forfeit win = win, half-point
 * bye = draw, zero-point bye / forfeit loss / round not paired = loss); the
 * dummy's score is the player's own, at most draw × rounds for a bye and at
 * most the scheduled opponent's (adjusted) score for a forfeit.
 */

function makePlayers(count: number): PlayerData[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    ratingNational: 2000 - i * 100,
    ratingInternational: 2000 - i * 100,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank: i + 1,
    rankCorrection: null,
    pointsAdd: null,
    dwzIndex: null,
    birthDate: null,
  }));
}

const SETTINGS: TournamentSettings = {
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
};

describe("Sonneborn-Berger: full-point bye (virtual opponent)", () => {
  // The reported failure scenario: 5-player Swiss, p1 gets the full-point
  // bye in R1 and finishes on 3.0.
  const players = makePlayers(5);
  const rounds: RoundData[] = [
    {
      roundNumber: 1,
      pairings: [
        { whitePlayerId: "p1", blackPlayerId: null, result: "BYE" },
        { whitePlayerId: "p2", blackPlayerId: "p3", result: "WHITE_WIN" },
        { whitePlayerId: "p4", blackPlayerId: "p5", result: "WHITE_WIN" },
      ],
    },
    {
      roundNumber: 2,
      pairings: [
        { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
        { whitePlayerId: "p4", blackPlayerId: "p3", result: "WHITE_WIN" },
        { whitePlayerId: "p5", blackPlayerId: null, result: "BYE" },
      ],
    },
    {
      roundNumber: 3,
      pairings: [
        { whitePlayerId: "p1", blackPlayerId: "p4", result: "WHITE_WIN" },
        { whitePlayerId: "p2", blackPlayerId: "p5", result: "WHITE_WIN" },
        { whitePlayerId: "p3", blackPlayerId: null, result: "BYE" },
      ],
    },
  ];

  it("bye round is a win against a dummy: own score capped at ½ × 3 rounds", () => {
    const ctx = buildContext(players, rounds, SETTINGS);
    // Final scores: p1=3, p2=2, p3=1, p4=2, p5=1
    expect(ctx.playerScores.get("p1")).toBe(3);
    // p1 SB: R1 bye → 1 × min(3, 1.5) + R2 beat p2 (2) → 2 + R3 beat p4 (2) → 2
    expect(calculateSonnebornBerger(ctx, "p1")).toBe(1.5 + 2 + 2); // 5.5
  });

  it("control: player with only played games is unaffected", () => {
    const ctx = buildContext(players, rounds, SETTINGS);
    // p2 played all three rounds: beat p3 (1) → 1, lost to p1 (3) → 0, beat p5 (1) → 1
    expect(calculateSonnebornBerger(ctx, "p2")).toBe(1 + 0 + 1); // 2
  });
});

describe("Sonneborn-Berger: half-point and zero-point byes", () => {
  it("half-point bye is a draw against a dummy (own score capped at ½ × 2 rounds)", () => {
    const players = makePlayers(3);
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: null, result: "HALF_POINT_BYE" },
          { whitePlayerId: "p2", blackPlayerId: "p3", result: "WHITE_WIN" },
        ],
      },
      {
        roundNumber: 2,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
          { whitePlayerId: "p3", blackPlayerId: null, result: "BYE" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    // p1 final score = 0.5 + 1 = 1.5
    expect(ctx.playerScores.get("p1")).toBe(1.5);
    // SB: R1 half-point bye → 0.5 × min(1.5, 1) = 0.5; R2 beat p2 (score 1) → 1
    expect(calculateSonnebornBerger(ctx, "p1")).toBe(0.5 + 1); // 1.5
  });

  it("zero-point bye is a loss against a dummy: worth 0", () => {
    const players = makePlayers(3);
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: null, result: "ZERO_POINT_BYE" },
          { whitePlayerId: "p2", blackPlayerId: "p3", result: "DRAW" },
        ],
      },
      {
        roundNumber: 2,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
          { whitePlayerId: "p3", blackPlayerId: null, result: "BYE" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    // p1 final score = 0 + 1 = 1; p2 final = 0.5
    expect(ctx.playerScores.get("p1")).toBe(1);
    // SB: R1 zero-point bye → 0; R2 beat p2 (0.5) → 0.5
    expect(calculateSonnebornBerger(ctx, "p1")).toBe(0.5);
  });
});

describe("Sonneborn-Berger: forfeits (dummy capped by the scheduled opponent)", () => {
  it("forfeit win is a win against a dummy capped by the opponent's score", () => {
    const players = makePlayers(4);
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN_FORFEIT" },
          { whitePlayerId: "p3", blackPlayerId: "p4", result: "WHITE_WIN" },
        ],
      },
      {
        roundNumber: 2,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p3", result: "DRAW" },
          { whitePlayerId: "p2", blackPlayerId: "p4", result: "BLACK_WIN" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    // Final: p1=1.5, p2=0, p3=1.5, p4=1
    expect(ctx.playerScores.get("p1")).toBe(1.5);
    // p1 SB: R1 forfeit win → 1 × min(1.5, p2 0) = 0; R2 drew p3 (1.5) → 0.75
    expect(calculateSonnebornBerger(ctx, "p1")).toBe(0.75);
  });

  it("forfeit loss is a loss: worth 0", () => {
    const players = makePlayers(4);
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN_FORFEIT" },
          { whitePlayerId: "p3", blackPlayerId: "p4", result: "WHITE_WIN" },
        ],
      },
      {
        roundNumber: 2,
        pairings: [
          { whitePlayerId: "p2", blackPlayerId: "p4", result: "WHITE_WIN" },
          { whitePlayerId: "p1", blackPlayerId: "p3", result: "DRAW" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    // Final: p1=1.5, p2=1, p3=1.5, p4=0
    expect(ctx.playerScores.get("p2")).toBe(1);
    // p2 SB: R1 forfeit loss → 0; R2 beat p4 (0) → 0
    expect(calculateSonnebornBerger(ctx, "p2")).toBe(0);
    // control: p4 played both rounds (two losses) → SB stays 0
    expect(calculateSonnebornBerger(ctx, "p4")).toBe(0);
  });
});

describe("Sonneborn-Berger: control case with no unplayed games", () => {
  it("full round-robin values are unchanged by the virtual-opponent rule", () => {
    const players = makePlayers(4);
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
          { whitePlayerId: "p2", blackPlayerId: "p4", result: "WHITE_WIN" },
        ],
      },
      {
        roundNumber: 3,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p4", result: "DRAW" },
          { whitePlayerId: "p2", blackPlayerId: "p3", result: "DRAW" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    // Final: p1=2.5, p2=1.5, p3=1.5, p4=0.5
    // p1: beat p2 (1.5) + beat p3 (1.5) + drew p4 (0.5 × 0.5)
    expect(calculateSonnebornBerger(ctx, "p1")).toBe(1.5 + 1.5 + 0.25);
    // p2: lost p1 + beat p4 (0.5) + drew p3 (1.5 × 0.5)
    expect(calculateSonnebornBerger(ctx, "p2")).toBe(0.5 + 0.75);
    // p3: beat p4 (0.5) + lost p1 + drew p2 (1.5 × 0.5)
    expect(calculateSonnebornBerger(ctx, "p3")).toBe(0.5 + 0.75);
    // p4: lost p3, lost p2, drew p1 (2.5 × 0.5)
    expect(calculateSonnebornBerger(ctx, "p4")).toBe(1.25);
  });
});

describe("Sonneborn-Berger: points scale + unpaired rounds", () => {
  it("uses the tournament points scale for played games, byes and rounds not paired", () => {
    const players = makePlayers(2);
    const settings: TournamentSettings = {
      ...SETTINGS,
      pairingsAccordingTo: "GAME_POINTS_3_1_0",
    };
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" }],
      },
      {
        roundNumber: 2,
        pairings: [{ whitePlayerId: "p1", blackPlayerId: null, result: "BYE" }],
      },
    ];
    const ctx = buildContext(players, rounds, settings);
    // 3/1/0 scale: draw = 1 point each; p1 bye in R2 = win = 3 → p1=4, p2=1
    expect(ctx.playerScores.get("p1")).toBe(4);
    expect(ctx.playerScores.get("p2")).toBe(1);
    // p2 not paired in the last round: a zero-point bye there counts as a
    // draw (1) in p1's tiebreak → p2 counts 2 (16.3.2).
    // p1 SB: drew p2 → 2 × 1; R2 bye → win 3 × min(4, draw 1 × 2 rounds) = 6
    expect(calculateSonnebornBerger(ctx, "p1")).toBe(2 + 6); // 8
    // p2 SB: drew p1 (4) → 4 × 1; R2 not paired → a loss → 0
    expect(calculateSonnebornBerger(ctx, "p2")).toBe(4);
  });
});
