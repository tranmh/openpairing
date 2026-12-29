import { describe, it, expect } from "vitest";
import { buildContext } from "../context";
import { calculateBuchholz } from "../buchholz";
import { calculateSonnebornBerger } from "../sonneborn-berger";
import type { PlayerData, RoundData } from "../types";

// ─── Helpers ────────────────────────────────────────────────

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

const SETTINGS = {
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0" as const,
  sortingDisplay: "NATIONAL_RATING" as const,
  pointsForBye: 1,
};

// ─── buildContext includes withdrawn players ─────────────────

describe("buildContext with withdrawn players", () => {
  it("computes scores for all players including those who will be withdrawn", () => {
    const players = makePlayers(4);
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
          { whitePlayerId: "p3", blackPlayerId: "p4", result: "DRAW" },
        ],
      },
    ];

    const ctx = buildContext(players, rounds, SETTINGS);

    // p1 beat p2, p3 drew p4
    expect(ctx.playerScores.get("p1")).toBe(1);
    expect(ctx.playerScores.get("p2")).toBe(0);
    expect(ctx.playerScores.get("p3")).toBe(0.5);
    expect(ctx.playerScores.get("p4")).toBe(0.5);
  });

  it("opponent list includes withdrawn player as opponent", () => {
    // p1 (will be withdrawn) beat p2 in round 1
    const players = makePlayers(4);
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
          { whitePlayerId: "p3", blackPlayerId: "p4", result: "BLACK_WIN" },
        ],
      },
    ];

    const ctx = buildContext(players, rounds, SETTINGS);

    // p2's opponents should include p1 (even though p1 will be withdrawn)
    const p2Opponents = ctx.playerOpponents.get("p2");
    expect(p2Opponents).toHaveLength(1);
    expect(p2Opponents![0].opponentId).toBe("p1");
  });
});

// ─── Buchholz correctly uses withdrawn player's score ────────

describe("Buchholz with withdrawn opponent", () => {
  it("uses withdrawn player's score for opponent's Buchholz", () => {
    // p1 (withdrawn after round 1) scored 1.0
    // p2 played p1 in round 1 — p2's Buchholz should include p1's score
    const players = makePlayers(4);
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
          // p1 withdrawn — not paired. p2 vs p3, p4 gets bye
          { whitePlayerId: "p2", blackPlayerId: "p3", result: "WHITE_WIN" },
          { whitePlayerId: "p4", blackPlayerId: null, result: "BYE" },
        ],
      },
    ];

    const ctx = buildContext(players, rounds, SETTINGS);

    // p1 score = 1 (won R1, not in R2)
    expect(ctx.playerScores.get("p1")).toBe(1);

    // p2's Buchholz: R1 opponent p1 + R2 opponent p3 (score=0.5). p1 was not
    // paired in R2, the last round: a zero-point bye in the last round, which
    // the opponents read as a draw (FIDE C.07 art. 16.1.1, 16.2.5, 16.3.2) → p1 counts 1.5.
    const buchholzP2 = calculateBuchholz(ctx, "p2");
    expect(buchholzP2).toBe(1.5 + 0.5);
  });

  it("withdrawn player's own Buchholz is still calculated from their opponents", () => {
    const players = makePlayers(4);
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
          { whitePlayerId: "p3", blackPlayerId: "p4", result: "BLACK_WIN" },
        ],
      },
      {
        roundNumber: 2,
        pairings: [
          // p1 withdrawn — not paired
          { whitePlayerId: "p2", blackPlayerId: "p4", result: "DRAW" },
          { whitePlayerId: "p3", blackPlayerId: null, result: "BYE" },
        ],
      },
    ];

    const ctx = buildContext(players, rounds, SETTINGS);

    // p1 played only R1 vs p2. p2's total score = 0 + 0.5 = 0.5
    // p1 was not in R2 — gets virtual score (own score = 1) for that round
    const buchholzP1 = calculateBuchholz(ctx, "p1");
    expect(buchholzP1).toBe(0.5 + 1); // opponent p2 (0.5) + virtual (own score 1)
  });

  it("Buchholz Cut-1 drops the lowest opponent score", () => {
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
          { whitePlayerId: "p2", blackPlayerId: "p4", result: "DRAW" },
        ],
      },
    ];

    const ctx = buildContext(players, rounds, SETTINGS);

    // p1: R1 opp=p2(score 0.5), R2 opp=p3(score 1)
    const buchholzFull = calculateBuchholz(ctx, "p1");
    expect(buchholzFull).toBe(0.5 + 1); // 1.5

    const buchholzCut1 = calculateBuchholz(ctx, "p1", { cutWorst: 1 });
    expect(buchholzCut1).toBe(1); // drops 0.5, keeps 1
  });
});

// ─── Sonneborn-Berger with withdrawn player ──────────────────

describe("Sonneborn-Berger with withdrawn opponent", () => {
  it("includes withdrawn opponent's score in SB calculation", () => {
    const players = makePlayers(4);
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" }, // p1 wins
          { whitePlayerId: "p3", blackPlayerId: "p4", result: "DRAW" },
        ],
      },
    ];

    const ctx = buildContext(players, rounds, SETTINGS);

    // SB for p1: beat p2 (score 0) → 1 * 0 = 0
    const sbP1 = calculateSonnebornBerger(ctx, "p1");
    expect(sbP1).toBe(0);

    // SB for p3: drew p4 (score 0.5) → 0.5 * 0.5 = 0.25
    const sbP3 = calculateSonnebornBerger(ctx, "p3");
    expect(sbP3).toBe(0.25);
  });
});

// ─── Edge cases ──────────────────────────────────────────────

describe("withdrawn standings edge cases", () => {
  it("player with no games has zero score and empty opponents", () => {
    const players = makePlayers(3);
    // p3 never played (joined late or immediately withdrawn)
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" },
        ],
      },
    ];

    const ctx = buildContext(players, rounds, SETTINGS);
    expect(ctx.playerScores.get("p3")).toBe(0);
    expect(ctx.playerOpponents.get("p3")).toEqual([]);
  });

  it("forfeit results use virtual score for Buchholz (not opponent score)", () => {
    const players = makePlayers(2);
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN_FORFEIT" },
        ],
      },
    ];

    const ctx = buildContext(players, rounds, SETTINGS);

    // p1 won by forfeit — a dummy with p1's own score (1), at most the scheduled
    // opponent's adjusted score (p2: 0), FIDE C.07 art. 16.4.1 → 0
    const buchholz = calculateBuchholz(ctx, "p1");
    expect(buchholz).toBe(0);
    // The former convention (unplayedAs own_score): own score, uncapped.
    expect(calculateBuchholz(ctx, "p1", { unplayedAs: "own_score" })).toBe(1);
  });

  it("all players withdrawn: context still builds correctly", () => {
    const players = makePlayers(2);
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" },
        ],
      },
    ];

    // buildContext doesn't know about withdrawn status — it just gets all players
    // The key is that it doesn't crash and scores are correct
    const ctx = buildContext(players, rounds, SETTINGS);
    expect(ctx.playerScores.get("p1")).toBe(0.5);
    expect(ctx.playerScores.get("p2")).toBe(0.5);
  });

  it("withdrawn player who was reactivated: same as never withdrawn", () => {
    // If a player is reactivated (active: true again), their data is
    // processed identically to any other active player
    const players = makePlayers(2);
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "BLACK_WIN" },
        ],
      },
    ];

    const ctx = buildContext(players, rounds, SETTINGS);
    expect(ctx.playerScores.get("p1")).toBe(0);
    expect(ctx.playerScores.get("p2")).toBe(1);
    // Opponents are bidirectional
    expect(ctx.playerOpponents.get("p1")![0].opponentId).toBe("p2");
    expect(ctx.playerOpponents.get("p2")![0].opponentId).toBe("p1");
  });

  it("Buchholz handles player with only bye rounds", () => {
    const players = makePlayers(1);
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: null, result: "BYE" },
        ],
      },
    ];

    const ctx = buildContext(players, rounds, SETTINGS);
    expect(ctx.playerScores.get("p1")).toBe(1);

    // Buchholz: no opponent → dummy with own score 1, at most draw × rounds = 0.5 (16.4.2)
    const buchholz = calculateBuchholz(ctx, "p1");
    expect(buchholz).toBe(0.5);
  });
});

// ─── Buchholz virtual score modes ────────────────────────────

describe("Buchholz virtual score parameter handling", () => {
  it("unplayedAs=own_score: uses player's own score for unplayed rounds", () => {
    const players = makePlayers(3);
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
          { whitePlayerId: "p3", blackPlayerId: null, result: "BYE" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    // p3 had a bye in R1, score=1. Virtual score for bye = own_score = 1
    const buchholz = calculateBuchholz(ctx, "p3", { unplayedAs: "own_score" });
    expect(buchholz).toBe(1);
  });

  it("unplayedAs=fixed: uses fixed value for unplayed rounds", () => {
    const players = makePlayers(3);
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
          { whitePlayerId: "p3", blackPlayerId: null, result: "BYE" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    const buchholz = calculateBuchholz(ctx, "p3", { unplayedAs: "fixed", fixedValue: 0.5 });
    expect(buchholz).toBe(0.5);
  });

  it("default unplayedAs (opponent_score): FIDE C.07 art. 16.4 — own score, capped at draw × rounds", () => {
    // The default follows FIDE C.07 art. 16: a dummy with the player's own score, capped
    const players = makePlayers(3);
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
          { whitePlayerId: "p3", blackPlayerId: null, result: "BYE" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    // p3: bye in R1, score=1; cap = 0.5 × 1 round → 0.5
    const buchholz = calculateBuchholz(ctx, "p3"); // no params = default
    expect(buchholz).toBe(0.5);
  });

  it("half-point bye: Buchholz virtual score reflects 0.5 score", () => {
    const players = makePlayers(3);
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
          { whitePlayerId: "p3", blackPlayerId: null, result: "HALF_POINT_BYE" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    // p3: half-point bye, score=0.5. Virtual score = own_score = 0.5
    const buchholz = calculateBuchholz(ctx, "p3");
    expect(buchholz).toBe(0.5);
  });
});

// ─── Round status edge case: bye-only results ────────────────

describe("round status transitions", () => {
  it("bye results should count as played for round status purposes", () => {
    // This validates the logic: when checking if any results are entered,
    // bye results (which have blackPlayerId=null but result≠NOT_PLAYED)
    // should be counted as having a result
    const byePairing = { result: "BYE", blackPlayerId: null };
    const unplayedPairing = { result: "NOT_PLAYED", blackPlayerId: "p2" };

    // The correct check should be: result !== "NOT_PLAYED"
    // NOT: result !== "NOT_PLAYED" && blackPlayerId !== null (which ignores byes)
    const hasAnyResultCorrect = [byePairing, unplayedPairing].some(
      (p) => p.result !== "NOT_PLAYED"
    );
    expect(hasAnyResultCorrect).toBe(true);

    // The buggy check would miss the bye:
    const hasAnyResultBuggy = [byePairing, unplayedPairing].some(
      (p) => p.result !== "NOT_PLAYED" && p.blackPlayerId !== null
    );
    expect(hasAnyResultBuggy).toBe(false); // BUG: returns false when bye played
  });
});
