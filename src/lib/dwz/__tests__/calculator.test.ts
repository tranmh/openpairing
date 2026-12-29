import { describe, expect, it } from "vitest";
import {
  computeDwzHistory,
  computeDwzSnapshot,
  needsMoreFirstDwzGames,
} from "../calculator";
import type { OpponentGame } from "../types";

function game(
  partial: Partial<OpponentGame> & {
    opponentRating: number;
    score: number;
    roundNumber: number;
  },
): OpponentGame {
  return {
    isForfeit: false,
    isBye: false,
    ...partial,
  };
}

describe("computeDwzSnapshot — rated players", () => {
  it("no games → insufficient, no rating change", () => {
    const snap = computeDwzSnapshot({
      ratingOld: 1500,
      indexOld: 20,
      age: 30,
      games: [],
    });
    expect(snap.insufficient).toBe(true);
    expect(snap.ratingNew).toBe(1500);
    expect(snap.delta).toBe(0);
    expect(snap.gamesCounted).toBe(0);
  });

  it("single draw vs equal opponent → ΔR = 0", () => {
    const snap = computeDwzSnapshot({
      ratingOld: 1500,
      indexOld: 20,
      age: 30,
      games: [game({ opponentRating: 1500, score: 0.5, roundNumber: 1 })],
    });
    expect(snap.insufficient).toBe(false);
    expect(snap.ratingNew).toBe(1500);
    expect(snap.delta).toBe(0);
    expect(snap.gamesCounted).toBe(1);
    expect(snap.indexNew).toBe(21);
    expect(snap.W).toBeCloseTo(0.5);
    expect(snap.We).toBeCloseTo(0.5);
  });

  it("excludes forfeits and byes from W, We, n", () => {
    const snap = computeDwzSnapshot({
      ratingOld: 1500,
      indexOld: 20,
      age: 30,
      games: [
        game({ opponentRating: 1500, score: 0.5, roundNumber: 1 }),
        game({
          opponentRating: 1700,
          score: 1,
          roundNumber: 2,
          isForfeit: true,
        }),
        game({ opponentRating: 0, score: 0.5, roundNumber: 3, isBye: true }),
      ],
    });
    expect(snap.gamesCounted).toBe(1);
    expect(snap.W).toBeCloseTo(0.5);
  });

  it("5 even results vs 1500 → ΔR = 0", () => {
    const snap = computeDwzSnapshot({
      ratingOld: 1500,
      indexOld: 20,
      age: 30,
      games: [
        game({ opponentRating: 1500, score: 0.5, roundNumber: 1 }),
        game({ opponentRating: 1500, score: 0.5, roundNumber: 2 }),
        game({ opponentRating: 1500, score: 0.5, roundNumber: 3 }),
        game({ opponentRating: 1500, score: 0.5, roundNumber: 4 }),
        game({ opponentRating: 1500, score: 0.5, roundNumber: 5 }),
      ],
    });
    expect(snap.delta).toBe(0);
    expect(snap.gamesCounted).toBe(5);
  });

  it("3W/1D/1L vs 1500 (W=3.5, We=2.5) → predictable +ΔR", () => {
    // E0 = (1.5)^4 + 15 = 20.0625 → E=20 (idx>5, cap 30)
    // ΔR = 800/(20+5) × 1.0 = 32
    const snap = computeDwzSnapshot({
      ratingOld: 1500,
      indexOld: 20,
      age: 30,
      games: [
        game({ opponentRating: 1500, score: 1, roundNumber: 1 }),
        game({ opponentRating: 1500, score: 1, roundNumber: 2 }),
        game({ opponentRating: 1500, score: 1, roundNumber: 3 }),
        game({ opponentRating: 1500, score: 0.5, roundNumber: 4 }),
        game({ opponentRating: 1500, score: 0, roundNumber: 5 }),
      ],
    });
    expect(snap.delta).toBe(32);
    expect(snap.ratingNew).toBe(1532);
    expect(snap.E).toBe(20);
    expect(snap.gamesCounted).toBe(5);
    expect(snap.W).toBeCloseTo(3.5);
    expect(snap.We).toBeCloseTo(2.5);
  });

  it("youth acceleration applied for player < 20 with W > We", () => {
    // 1400, age 15, idx 8, 5 wins vs 1400 → big positive delta
    // E0 = 1.4^4 + 5 = 3.8416 + 5 = 8.8416
    // fB = 1400/2000 = 0.7
    // E = round(8.8416 * 0.7) = round(6.189) = 6
    // SBr=0, idx>5 cap 30, floor 5 → E=6
    // We = 2.5, W = 5, ΔR = 800/(6+5) × 2.5 = 181.8
    const snap = computeDwzSnapshot({
      ratingOld: 1400,
      indexOld: 8,
      age: 15,
      games: [
        game({ opponentRating: 1400, score: 1, roundNumber: 1 }),
        game({ opponentRating: 1400, score: 1, roundNumber: 2 }),
        game({ opponentRating: 1400, score: 1, roundNumber: 3 }),
        game({ opponentRating: 1400, score: 1, roundNumber: 4 }),
        game({ opponentRating: 1400, score: 1, roundNumber: 5 }),
      ],
    });
    expect(snap.E).toBe(6);
    expect(snap.delta).toBe(182);
  });

  it("senior braking applied for low-rated player underperforming", () => {
    // 1200, age 40, idx 20, 0/5 vs 1200 → braking active
    // E0 = 1.2^4 + 15 = 2.0736 + 15 = 17.0736
    // SBr = e^(100/150) - 1 ≈ 0.9477
    // E = round(17.0736 + 0.9477) = round(18.02) = 18; cap 150 (SBr>0)
    // We = 2.5, W = 0, ΔR = 800/(18+5) × -2.5 ≈ -86.96
    const snap = computeDwzSnapshot({
      ratingOld: 1200,
      indexOld: 20,
      age: 40,
      games: [
        game({ opponentRating: 1200, score: 0, roundNumber: 1 }),
        game({ opponentRating: 1200, score: 0, roundNumber: 2 }),
        game({ opponentRating: 1200, score: 0, roundNumber: 3 }),
        game({ opponentRating: 1200, score: 0, roundNumber: 4 }),
        game({ opponentRating: 1200, score: 0, roundNumber: 5 }),
      ],
    });
    expect(snap.E).toBe(18);
    expect(Math.round(snap.delta)).toBe(-87);
  });
});

describe("computeDwzSnapshot — unrated players", () => {
  it("ratingOld=0, fewer than 5 games against rated → insufficient", () => {
    const snap = computeDwzSnapshot({
      ratingOld: 0,
      indexOld: 0,
      age: 25,
      games: [
        game({ opponentRating: 1500, score: 1, roundNumber: 1 }),
        game({ opponentRating: 1500, score: 1, roundNumber: 2 }),
        game({ opponentRating: 1500, score: 1, roundNumber: 3 }),
      ],
    });
    expect(snap.insufficient).toBe(true);
    expect(snap.isFirstDwz).toBe(false);
    expect(snap.ratingNew).toBe(0);
  });

  it("ratingOld=0, 5+ games vs rated → first DWZ via performance", () => {
    // 5 draws vs 1500 → Ri = 1500 → R1 = 1500 + 0.08·(2000 − 1500) = 1540
    const snap = computeDwzSnapshot({
      ratingOld: 0,
      indexOld: 0,
      age: 25,
      games: [
        game({ opponentRating: 1500, score: 0.5, roundNumber: 1 }),
        game({ opponentRating: 1500, score: 0.5, roundNumber: 2 }),
        game({ opponentRating: 1500, score: 0.5, roundNumber: 3 }),
        game({ opponentRating: 1500, score: 0.5, roundNumber: 4 }),
        game({ opponentRating: 1500, score: 0.5, roundNumber: 5 }),
      ],
    });
    expect(snap.insufficient).toBe(false);
    expect(snap.isFirstDwz).toBe(true);
    expect(snap.ratingNew).toBe(1540);
    expect(snap.delta).toBe(snap.ratingNew); // delta vs 0
    expect(snap.indexNew).toBe(1);
  });

  it("unrated games against unrated opponents (rating 0) don't count toward 5-game requirement", () => {
    const snap = computeDwzSnapshot({
      ratingOld: 0,
      indexOld: 0,
      age: 25,
      games: [
        game({ opponentRating: 1500, score: 0.5, roundNumber: 1 }),
        game({ opponentRating: 1500, score: 0.5, roundNumber: 2 }),
        game({ opponentRating: 1500, score: 0.5, roundNumber: 3 }),
        game({ opponentRating: 0, score: 1, roundNumber: 4 }),
        game({ opponentRating: 0, score: 1, roundNumber: 5 }),
      ],
    });
    expect(snap.insufficient).toBe(true);
  });
});

describe("computeDwzHistory", () => {
  it("returns one row per round, with cumulative snapshot growing", () => {
    const games = [
      game({ opponentRating: 1500, score: 1, roundNumber: 1 }),
      game({ opponentRating: 1500, score: 1, roundNumber: 2 }),
      game({ opponentRating: 1500, score: 1, roundNumber: 3 }),
    ];
    const history = computeDwzHistory({
      ratingOld: 1500,
      indexOld: 20,
      age: 30,
      games,
    });
    expect(history).toHaveLength(3);
    expect(history[0].roundNumber).toBe(1);
    expect(history[2].roundNumber).toBe(3);

    // Each later snapshot should reflect more games
    expect(history[0].snapshot?.gamesCounted).toBe(1);
    expect(history[1].snapshot?.gamesCounted).toBe(2);
    expect(history[2].snapshot?.gamesCounted).toBe(3);

    // Delta should grow with more wins
    expect(history[0].snapshot!.delta).toBeLessThan(
      history[2].snapshot!.delta,
    );
  });

  it("byes/forfeits show in the row but don't contribute to cumulative snapshot", () => {
    const history = computeDwzHistory({
      ratingOld: 1500,
      indexOld: 20,
      age: 30,
      games: [
        game({ opponentRating: 1500, score: 1, roundNumber: 1 }),
        game({ opponentRating: 0, score: 0.5, roundNumber: 2, isBye: true }),
        game({ opponentRating: 1500, score: 1, roundNumber: 3 }),
      ],
    });
    expect(history).toHaveLength(3);
    // Round 2 snapshot still reflects only round 1's evaluable game
    expect(history[1].snapshot?.gamesCounted).toBe(1);
    expect(history[2].snapshot?.gamesCounted).toBe(2);
  });

  it("rated player whose only round so far is a bye → no snapshot, no chart point", () => {
    const history = computeDwzHistory({
      ratingOld: 1500,
      indexOld: 20,
      age: 30,
      games: [
        game({ opponentRating: 0, score: 0.5, roundNumber: 1, isBye: true }),
      ],
    });
    expect(history).toHaveLength(1);
    expect(history[0].snapshot).toBeNull();
  });

  it("rounds before any evaluable game return null snapshot", () => {
    const history = computeDwzHistory({
      ratingOld: 1500,
      indexOld: 20,
      age: 30,
      games: [
        game({ opponentRating: 0, score: 0.5, roundNumber: 1, isBye: true }),
        game({ opponentRating: 1500, score: 1, roundNumber: 2 }),
      ],
    });
    expect(history[0].snapshot).toBeNull();
    expect(history[1].snapshot).not.toBeNull();
  });

  it("multi-round chart progression: cumulative deltas, monotonic with consistent results", () => {
    // 1500 player, 5 rounds, opponents 1500, 1500, 1500, 1500, 1500
    // Wins all → progressively higher delta each round
    const games = Array.from({ length: 5 }, (_, i) => ({
      opponentRating: 1500,
      score: 1,
      roundNumber: i + 1,
      isForfeit: false,
      isBye: false,
    }));
    const history = computeDwzHistory({
      ratingOld: 1500,
      indexOld: 20,
      age: 30,
      games,
    });
    expect(history).toHaveLength(5);
    // Deltas should grow as more wins accumulate.
    const deltas = history.map((h) => h.snapshot?.delta ?? 0);
    for (let i = 1; i < deltas.length; i++) {
      expect(deltas[i]).toBeGreaterThan(deltas[i - 1]);
    }
    // Final snapshot ratingNew must equal startingRating + final delta.
    const finalSnap = history[4].snapshot!;
    expect(finalSnap.ratingNew).toBe(1500 + finalSnap.delta);
  });

  it("unrated player: rounds before reaching 5 rated opponents are insufficient", () => {
    const history = computeDwzHistory({
      ratingOld: 0,
      indexOld: 0,
      age: 25,
      games: [
        game({ opponentRating: 1500, score: 1, roundNumber: 1 }),
        game({ opponentRating: 1500, score: 1, roundNumber: 2 }),
        game({ opponentRating: 1500, score: 1, roundNumber: 3 }),
        game({ opponentRating: 1500, score: 1, roundNumber: 4 }),
        game({ opponentRating: 1500, score: 1, roundNumber: 5 }),
      ],
    });
    // Until round 5 we have <5 rated opponents → insufficient
    for (const r of history.slice(0, 4)) {
      expect(r.snapshot?.insufficient).toBe(true);
    }
    // From round 5 onward, isFirstDwz with computed performance
    expect(history[4].snapshot?.insufficient).toBe(false);
    expect(history[4].snapshot?.isFirstDwz).toBe(true);
  });
});

describe("needsMoreFirstDwzGames", () => {
  it("true for unrated player with insufficient rated opponents", () => {
    const snap = computeDwzSnapshot({
      ratingOld: 0,
      indexOld: 0,
      age: 25,
      games: [
        { opponentRating: 1500, score: 1, isForfeit: false, isBye: false, roundNumber: 1 },
        { opponentRating: 1500, score: 1, isForfeit: false, isBye: false, roundNumber: 2 },
      ],
    });
    expect(needsMoreFirstDwzGames(snap, 0)).toBe(true);
  });

  it("false for rated player with no evaluable games yet (don't show ≥5 message)", () => {
    const snap = computeDwzSnapshot({
      ratingOld: 1500,
      indexOld: 20,
      age: 30,
      games: [],
    });
    expect(snap.insufficient).toBe(true);
    // The message must NOT show for a rated player — they aren't trying to
    // earn a first DWZ.
    expect(needsMoreFirstDwzGames(snap, 1500)).toBe(false);
  });

  it("false for unrated player who already has 5+ rated opponents", () => {
    const snap = computeDwzSnapshot({
      ratingOld: 0,
      indexOld: 0,
      age: 25,
      games: Array.from({ length: 5 }, (_, i) => ({
        opponentRating: 1500,
        score: 0.5,
        isForfeit: false,
        isBye: false,
        roundNumber: i + 1,
      })),
    });
    expect(snap.isFirstDwz).toBe(true);
    expect(needsMoreFirstDwzGames(snap, 0)).toBe(false);
  });

  it("false when snapshot is undefined (e.g. before any round played)", () => {
    expect(needsMoreFirstDwzGames(undefined, 0)).toBe(false);
    expect(needsMoreFirstDwzGames(undefined, 1500)).toBe(false);
  });
});
