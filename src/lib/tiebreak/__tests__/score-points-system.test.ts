import { describe, it, expect } from "vitest";
import type { GameResult, PairingsAccordingTo } from "@/generated/prisma/client";
import {
  getPlayerScore,
  getScoreForWhite,
  getScoreForBlack,
  pointsForOutcome,
} from "../score";
import { buildContext } from "../context";
import { calculateProgressiveScore } from "../progressive";
import { calculateDirectEncounter } from "../direct-encounter";
import type { PlayerData, RoundData, TournamentSettings } from "../types";

// ─── pointsForOutcome (the new shared helper) ─────────────────

describe("pointsForOutcome", () => {
  it("maps WIN/DRAW/LOSS to 1/0.5/0 for GAME_POINTS_1_HALF_0", () => {
    expect(pointsForOutcome("win", "GAME_POINTS_1_HALF_0")).toBe(1);
    expect(pointsForOutcome("draw", "GAME_POINTS_1_HALF_0")).toBe(0.5);
    expect(pointsForOutcome("loss", "GAME_POINTS_1_HALF_0")).toBe(0);
  });

  it("maps WIN/DRAW/LOSS to 2/1/0 for MATCH_POINTS_2_1_0", () => {
    expect(pointsForOutcome("win", "MATCH_POINTS_2_1_0")).toBe(2);
    expect(pointsForOutcome("draw", "MATCH_POINTS_2_1_0")).toBe(1);
    expect(pointsForOutcome("loss", "MATCH_POINTS_2_1_0")).toBe(0);
  });

  it("maps WIN/DRAW/LOSS to 3/1/0 for GAME_POINTS_3_1_0", () => {
    expect(pointsForOutcome("win", "GAME_POINTS_3_1_0")).toBe(3);
    expect(pointsForOutcome("draw", "GAME_POINTS_3_1_0")).toBe(1);
    expect(pointsForOutcome("loss", "GAME_POINTS_3_1_0")).toBe(0);
  });

  it("falls back to 1/0.5/0 when pairingsAccordingTo is null/undefined", () => {
    expect(pointsForOutcome("win", null)).toBe(1);
    expect(pointsForOutcome("draw", null)).toBe(0.5);
    expect(pointsForOutcome("loss", null)).toBe(0);
    expect(pointsForOutcome("win", undefined)).toBe(1);
    expect(pointsForOutcome("draw", undefined)).toBe(0.5);
    expect(pointsForOutcome("loss", undefined)).toBe(0);
  });
});

// ─── getScoreForWhite / getScoreForBlack / getPlayerScore ─────

describe("getScoreForWhite with pairingsAccordingTo", () => {
  const cases: Array<{ system: PairingsAccordingTo; win: number; draw: number; loss: number }> = [
    { system: "GAME_POINTS_1_HALF_0", win: 1, draw: 0.5, loss: 0 },
    { system: "MATCH_POINTS_2_1_0", win: 2, draw: 1, loss: 0 },
    { system: "GAME_POINTS_3_1_0", win: 3, draw: 1, loss: 0 },
  ];

  for (const { system, win, draw, loss } of cases) {
    describe(system, () => {
      it("WHITE_WIN → win points", () => {
        expect(getScoreForWhite("WHITE_WIN", system)).toBe(win);
      });
      it("WHITE_WIN_FORFEIT → win points", () => {
        expect(getScoreForWhite("WHITE_WIN_FORFEIT", system)).toBe(win);
      });
      it("BYE → win points (full bye)", () => {
        expect(getScoreForWhite("BYE", system)).toBe(win);
      });
      it("DRAW → draw points", () => {
        expect(getScoreForWhite("DRAW", system)).toBe(draw);
      });
      it("HALF_POINT_BYE → draw points", () => {
        expect(getScoreForWhite("HALF_POINT_BYE", system)).toBe(draw);
      });
      it("BLACK_WIN → 0", () => {
        expect(getScoreForWhite("BLACK_WIN", system)).toBe(loss);
      });
      it("BLACK_WIN_FORFEIT → 0", () => {
        expect(getScoreForWhite("BLACK_WIN_FORFEIT", system)).toBe(loss);
      });
      it("DOUBLE_FORFEIT → 0", () => {
        expect(getScoreForWhite("DOUBLE_FORFEIT", system)).toBe(loss);
      });
      it("ZERO_POINT_BYE → 0", () => {
        expect(getScoreForWhite("ZERO_POINT_BYE", system)).toBe(loss);
      });
      it("NOT_PLAYED → 0", () => {
        expect(getScoreForWhite("NOT_PLAYED", system)).toBe(loss);
      });
    });
  }

  it("falls back to chess-classic when system is null/undefined", () => {
    expect(getScoreForWhite("WHITE_WIN")).toBe(1);
    expect(getScoreForWhite("DRAW")).toBe(0.5);
    expect(getScoreForWhite("BLACK_WIN")).toBe(0);
    expect(getScoreForWhite("WHITE_WIN", null)).toBe(1);
    expect(getScoreForWhite("DRAW", null)).toBe(0.5);
    expect(getScoreForWhite("BLACK_WIN", null)).toBe(0);
  });
});

describe("getScoreForBlack with pairingsAccordingTo", () => {
  const cases: Array<{ system: PairingsAccordingTo; win: number; draw: number; loss: number }> = [
    { system: "GAME_POINTS_1_HALF_0", win: 1, draw: 0.5, loss: 0 },
    { system: "MATCH_POINTS_2_1_0", win: 2, draw: 1, loss: 0 },
    { system: "GAME_POINTS_3_1_0", win: 3, draw: 1, loss: 0 },
  ];

  for (const { system, win, draw, loss } of cases) {
    describe(system, () => {
      it("BLACK_WIN → win points", () => {
        expect(getScoreForBlack("BLACK_WIN", system)).toBe(win);
      });
      it("BLACK_WIN_FORFEIT → win points", () => {
        expect(getScoreForBlack("BLACK_WIN_FORFEIT", system)).toBe(win);
      });
      it("DRAW → draw points", () => {
        expect(getScoreForBlack("DRAW", system)).toBe(draw);
      });
      it("HALF_POINT_BYE → draw points", () => {
        expect(getScoreForBlack("HALF_POINT_BYE", system)).toBe(draw);
      });
      it("WHITE_WIN → 0", () => {
        expect(getScoreForBlack("WHITE_WIN", system)).toBe(loss);
      });
      it("BYE → 0 for black (bye is white-only)", () => {
        expect(getScoreForBlack("BYE", system)).toBe(loss);
      });
      it("ZERO_POINT_BYE → 0", () => {
        expect(getScoreForBlack("ZERO_POINT_BYE", system)).toBe(loss);
      });
      it("DOUBLE_FORFEIT → 0", () => {
        expect(getScoreForBlack("DOUBLE_FORFEIT", system)).toBe(loss);
      });
    });
  }

  it("falls back to chess-classic when system is null/undefined", () => {
    expect(getScoreForBlack("BLACK_WIN")).toBe(1);
    expect(getScoreForBlack("DRAW")).toBe(0.5);
    expect(getScoreForBlack("WHITE_WIN")).toBe(0);
    expect(getScoreForBlack("BLACK_WIN", null)).toBe(1);
  });
});

describe("getPlayerScore (dispatches to white/black)", () => {
  it.each<[GameResult, boolean, PairingsAccordingTo, number]>([
    ["WHITE_WIN", true, "GAME_POINTS_3_1_0", 3],
    ["WHITE_WIN", false, "GAME_POINTS_3_1_0", 0],
    ["BLACK_WIN", true, "GAME_POINTS_3_1_0", 0],
    ["BLACK_WIN", false, "GAME_POINTS_3_1_0", 3],
    ["DRAW", true, "GAME_POINTS_3_1_0", 1],
    ["DRAW", false, "GAME_POINTS_3_1_0", 1],
    ["BYE", true, "GAME_POINTS_3_1_0", 3],
    ["HALF_POINT_BYE", true, "GAME_POINTS_3_1_0", 1],
    ["ZERO_POINT_BYE", true, "GAME_POINTS_3_1_0", 0],
    ["WHITE_WIN", true, "MATCH_POINTS_2_1_0", 2],
    ["DRAW", false, "MATCH_POINTS_2_1_0", 1],
    ["BLACK_WIN", false, "MATCH_POINTS_2_1_0", 2],
  ])(
    "getPlayerScore(%s, isWhite=%s, %s) = %d",
    (result, isWhite, system, expected) => {
      expect(getPlayerScore(result, isWhite, system)).toBe(expected);
    },
  );

  it("backward-compatible: omitting the third arg → 1/0.5/0", () => {
    expect(getPlayerScore("WHITE_WIN", true)).toBe(1);
    expect(getPlayerScore("DRAW", true)).toBe(0.5);
    expect(getPlayerScore("BLACK_WIN", true)).toBe(0);
    expect(getPlayerScore("BYE", true)).toBe(1);
    expect(getPlayerScore("HALF_POINT_BYE", true)).toBe(0.5);
  });
});

// ─── buildContext propagation ─────────────────────────────────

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

const settingsFor = (system: PairingsAccordingTo): TournamentSettings => ({
  pairingsAccordingTo: system,
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
});

describe("buildContext respects tournament.pairingsAccordingTo", () => {
  const rounds: RoundData[] = [
    {
      roundNumber: 1,
      pairings: [
        { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
        { whitePlayerId: "p3", blackPlayerId: "p4", result: "DRAW" },
      ],
    },
    {
      roundNumber: 2,
      pairings: [
        { whitePlayerId: "p2", blackPlayerId: "p3", result: "BLACK_WIN" },
        { whitePlayerId: "p1", blackPlayerId: null, result: "BYE" },
      ],
    },
  ];

  // Round 2: WHITE=p2, BLACK=p3, result=BLACK_WIN → p3 wins, p2 loses.
  it("GAME_POINTS_1_HALF_0 → classic 1/0.5/0", () => {
    const ctx = buildContext(makePlayers(4), rounds, settingsFor("GAME_POINTS_1_HALF_0"));
    // p1: WIN as white (r1) + BYE win (r2) = 1 + 1 = 2
    expect(ctx.playerScores.get("p1")).toBe(2);
    // p2: LOSS (r1) + LOSS (r2, as white vs BLACK_WIN) = 0 + 0 = 0
    expect(ctx.playerScores.get("p2")).toBe(0);
    // p3: DRAW (r1) + WIN as black (r2) = 0.5 + 1 = 1.5
    expect(ctx.playerScores.get("p3")).toBe(1.5);
    // p4: DRAW (r1) + no game = 0.5
    expect(ctx.playerScores.get("p4")).toBe(0.5);
  });

  it("MATCH_POINTS_2_1_0 → 2/1/0", () => {
    const ctx = buildContext(makePlayers(4), rounds, settingsFor("MATCH_POINTS_2_1_0"));
    // p1: WIN + BYE win = 2 + 2 = 4
    expect(ctx.playerScores.get("p1")).toBe(4);
    // p2: LOSS + LOSS = 0 + 0 = 0
    expect(ctx.playerScores.get("p2")).toBe(0);
    // p3: DRAW + WIN = 1 + 2 = 3
    expect(ctx.playerScores.get("p3")).toBe(3);
    // p4: DRAW only = 1
    expect(ctx.playerScores.get("p4")).toBe(1);
  });

  it("GAME_POINTS_3_1_0 → 3/1/0", () => {
    const ctx = buildContext(makePlayers(4), rounds, settingsFor("GAME_POINTS_3_1_0"));
    // p1: WIN + BYE win = 3 + 3 = 6
    expect(ctx.playerScores.get("p1")).toBe(6);
    // p2: LOSS + LOSS = 0 + 0 = 0
    expect(ctx.playerScores.get("p2")).toBe(0);
    // p3: DRAW + WIN = 1 + 3 = 4
    expect(ctx.playerScores.get("p3")).toBe(4);
    // p4: DRAW only = 1
    expect(ctx.playerScores.get("p4")).toBe(1);
  });

  it("opponent score in playerOpponents uses pairingsAccordingTo", () => {
    const ctx = buildContext(makePlayers(4), rounds, settingsFor("GAME_POINTS_3_1_0"));
    // p1 beat p2 → p1's opponent record: score = 3
    const p1opp = ctx.playerOpponents.get("p1");
    expect(p1opp).toHaveLength(1);
    expect(p1opp![0].opponentId).toBe("p2");
    expect(p1opp![0].score).toBe(3);
    // p3 drew p4 → p3's opponent score = 1
    const p3opp = ctx.playerOpponents.get("p3");
    expect(p3opp![0].score).toBe(1);
  });

  it("HALF_POINT_BYE uses draw points (1 for 3-1-0)", () => {
    const halfByeRounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: null, result: "HALF_POINT_BYE" },
        ],
      },
    ];
    const ctx = buildContext(makePlayers(1), halfByeRounds, settingsFor("GAME_POINTS_3_1_0"));
    expect(ctx.playerScores.get("p1")).toBe(1);
  });

  it("ZERO_POINT_BYE / forfeit-loss is 0 under all systems", () => {
    const zeroByeRounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: null, result: "ZERO_POINT_BYE" },
        ],
      },
    ];
    for (const sys of [
      "GAME_POINTS_1_HALF_0",
      "MATCH_POINTS_2_1_0",
      "GAME_POINTS_3_1_0",
    ] as const) {
      const ctx = buildContext(makePlayers(1), zeroByeRounds, settingsFor(sys));
      expect(ctx.playerScores.get("p1")).toBe(0);
    }
  });

  it("forfeit win counts as a win at the configured points value", () => {
    const ffRounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          {
            whitePlayerId: "p1",
            blackPlayerId: "p2",
            result: "WHITE_WIN_FORFEIT",
          },
        ],
      },
    ];
    const ctx = buildContext(makePlayers(2), ffRounds, settingsFor("GAME_POINTS_3_1_0"));
    expect(ctx.playerScores.get("p1")).toBe(3);
    expect(ctx.playerScores.get("p2")).toBe(0);
  });
});

// ─── Tiebreaks that re-score from raw results (consistency) ───

describe("calculateProgressiveScore uses pairingsAccordingTo", () => {
  const rounds: RoundData[] = [
    {
      roundNumber: 1,
      pairings: [
        { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
      ],
    },
    {
      roundNumber: 2,
      pairings: [
        { whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" },
      ],
    },
    {
      roundNumber: 3,
      pairings: [
        { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
      ],
    },
  ];

  it("classic: cumulative 1, 1.5, 2.5 → progressive 5", () => {
    const ctx = buildContext(makePlayers(2), rounds, settingsFor("GAME_POINTS_1_HALF_0"));
    expect(calculateProgressiveScore(ctx, "p1")).toBe(5);
  });

  it("3-1-0: cumulative 3, 4, 7 → progressive 14", () => {
    const ctx = buildContext(makePlayers(2), rounds, settingsFor("GAME_POINTS_3_1_0"));
    expect(calculateProgressiveScore(ctx, "p1")).toBe(14);
  });

  it("2-1-0: cumulative 2, 3, 5 → progressive 10", () => {
    const ctx = buildContext(makePlayers(2), rounds, settingsFor("MATCH_POINTS_2_1_0"));
    expect(calculateProgressiveScore(ctx, "p1")).toBe(10);
  });
});

describe("calculateDirectEncounter uses pairingsAccordingTo", () => {
  const rounds: RoundData[] = [
    {
      roundNumber: 1,
      pairings: [
        { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
      ],
    },
    {
      roundNumber: 2,
      pairings: [
        { whitePlayerId: "p2", blackPlayerId: "p1", result: "DRAW" },
      ],
    },
  ];

  // FIDE C.07 art. 6.1.2: a pair that met twice adds the average of its games
  // (p1 1 + ½ → ¾, p2 0 + ½ → ¼), so p1 is ranked ahead whatever the scale
  // (the value is the number of tied players ranked behind).
  it.each(["GAME_POINTS_1_HALF_0", "GAME_POINTS_3_1_0", "MATCH_POINTS_2_1_0"] as const)(
    "%s: p1 (won, drew) is ranked ahead of p2",
    (system) => {
      const ctx = buildContext(makePlayers(2), rounds, settingsFor(system));
      expect(calculateDirectEncounter(ctx, "p1", { groupPlayerIds: ["p1", "p2"] })).toBe(1);
      expect(calculateDirectEncounter(ctx, "p2", { groupPlayerIds: ["p1", "p2"] })).toBe(0);
    },
  );
});
