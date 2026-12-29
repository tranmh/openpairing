import { describe, it, expect } from "vitest";
import {
  standardBracketSeeding,
  buildBracketOrder,
  generateBracketFromPlayerIds,
  nextPowerOf2,
} from "../bracket";

// ─── Spec-conformance pins for standard single-elim seeding ─────────
//
// Hand-derived against the standard tournament-bracket layout (seed 1
// meets the lowest seed; each R1 pair's 1-based seeds sum to size+1;
// seeds 1 and 2 can only meet in the final; byes go to the top seeds).
// Sizes 4/8 were already pinned in bracket.test.ts; these pin 16/32 and
// the awkward non-power-of-2 field sizes (7, 12) plus a full property
// sweep so index-arithmetic mutants (size - seed instead of size-1-seed,
// > instead of >= in bye detection) cannot survive.

describe("buildBracketOrder — large sizes", () => {
  it("returns the standard order for size 16", () => {
    expect(buildBracketOrder(16)).toEqual([
      0, 15, 7, 8, 3, 12, 4, 11, 1, 14, 6, 9, 2, 13, 5, 10,
    ]);
  });

  it("size 32: permutation, pair sums, and half/quarter placement", () => {
    const order = buildBracketOrder(32);
    expect(order).toHaveLength(32);
    // Permutation of 0..31.
    expect([...order].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 32 }, (_, i) => i),
    );
    // First-round pairs each sum to 31 (1-based: 33) — seed k meets 31-k.
    for (let i = 0; i < 32; i += 2) {
      expect(order[i] + order[i + 1]).toBe(31);
    }
    // Recursive construction anchor.
    expect(order.slice(0, 8)).toEqual([0, 31, 15, 16, 7, 24, 8, 23]);
    // Seeds 1 and 2 (0-based 0 and 1) in opposite halves → meet only in the final.
    expect(order.indexOf(0)).toBeLessThan(16);
    expect(order.indexOf(1)).toBeGreaterThanOrEqual(16);
    // Seeds 1-4 in four distinct quarters → 1v4 / 2v3 semis at worst.
    const quarters = [0, 1, 2, 3].map((s) => Math.floor(order.indexOf(s) / 8));
    expect(new Set(quarters).size).toBe(4);
  });
});

describe("standardBracketSeeding — value pins", () => {
  it("16 players: exact standard bracket", () => {
    expect(standardBracketSeeding(16)).toEqual([
      [0, 15],
      [7, 8],
      [3, 12],
      [4, 11],
      [1, 14],
      [6, 9],
      [2, 13],
      [5, 10],
    ]);
  });

  it("7 players: only seed 1 gets the bye", () => {
    expect(standardBracketSeeding(7)).toEqual([
      [0, null],
      [3, 4],
      [1, 6],
      [2, 5],
    ]);
  });

  it("12 players: byes to seeds 1-4, interleaved with real matches", () => {
    expect(standardBracketSeeding(12)).toEqual([
      [0, null],
      [7, 8],
      [3, null],
      [4, 11],
      [1, null],
      [6, 9],
      [2, null],
      [5, 10],
    ]);
  });

  it("32 players: 16 matches, no byes, every pair sums to 31", () => {
    const pairs = standardBracketSeeding(32);
    expect(pairs).toHaveLength(16);
    for (const [a, b] of pairs) {
      expect(b).not.toBeNull();
      expect(a + b!).toBe(31);
    }
  });
});

describe("standardBracketSeeding — property sweep n=2..33", () => {
  it("covers every seed exactly once and gives all byes to the top seeds", () => {
    for (let n = 2; n <= 33; n++) {
      const size = nextPowerOf2(n);
      const pairs = standardBracketSeeding(n);
      expect(pairs, `n=${n}`).toHaveLength(size / 2);

      const seeds = pairs.flatMap(([a, b]) => (b === null ? [a] : [a, b]));
      expect([...seeds].sort((x, y) => x - y), `n=${n} coverage`).toEqual(
        Array.from({ length: n }, (_, i) => i),
      );

      // Byes go to the top (size - n) seeds: seed s has a bye iff its
      // natural partner size-1-s does not exist, i.e. s <= size-1-n.
      const byeSeeds = pairs
        .filter(([, b]) => b === null)
        .map(([a]) => a)
        .sort((x, y) => x - y);
      expect(byeSeeds, `n=${n} byes`).toEqual(
        Array.from({ length: size - n }, (_, i) => i),
      );

      // Real pairs obey the seed-sum rule (a + b = size - 1).
      for (const [a, b] of pairs) {
        if (b !== null) expect(a + b, `n=${n} pair ${a},${b}`).toBe(size - 1);
      }
    }
  });
});

describe("generateBracketFromPlayerIds — 6-player full value pin", () => {
  it("places byes next to seeds 1 and 2 with seed metadata intact", () => {
    expect(
      generateBracketFromPlayerIds(["p1", "p2", "p3", "p4", "p5", "p6"]),
    ).toEqual([
      { slotNumber: 1, playerId: "p1", seed: 1 },
      { slotNumber: 2, playerId: null, seed: 0 },
      { slotNumber: 3, playerId: "p4", seed: 4 },
      { slotNumber: 4, playerId: "p5", seed: 5 },
      { slotNumber: 5, playerId: "p2", seed: 2 },
      { slotNumber: 6, playerId: null, seed: 0 },
      { slotNumber: 7, playerId: "p3", seed: 3 },
      { slotNumber: 8, playerId: "p6", seed: 6 },
    ]);
  });
});
