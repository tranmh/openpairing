/**
 * Value-pinning tests for orderPairingsForDisplay's sort keys.
 *
 * Mutation probe (H4): every existing test in board-order.test.ts uses
 * score/rank fixtures where BOTH players of the stronger pairing dominate
 * both players of the weaker one, so the mutants
 *   maxScore := Math.min(...scores)   and   minRank := Math.max(...ranks)
 * survived the whole suite. These cases split the pair members so only the
 * correct aggregate (leading score = MAX score, best seed = MIN rank per
 * FIDE/DSB "board 1 holds the highest-standing players") orders them right.
 */
import { describe, it, expect } from "vitest";
import { orderPairingsForDisplay } from "../board-order";

interface P {
  white: string;
  black: string;
}

const idsOf = (p: P) => [p.white, p.black];

describe("orderPairingsForDisplay sort-key pins", () => {
  it("ranks pairings by the MAX score of their players (leading score group)", () => {
    // X = {8, 0}: max 8, min 0.  Y = {5, 5}: max 5, min 5.
    // Correct (max): X before Y. Min-mutant would put Y first.
    const pairings: P[] = [
      { white: "y1", black: "y2" },
      { white: "x1", black: "x2" },
    ];
    const scores: Record<string, number> = { x1: 8, x2: 0, y1: 5, y2: 5 };
    const ranks: Record<string, number> = { x1: 1, x2: 2, y1: 3, y2: 4 };
    const ordered = orderPairingsForDisplay(pairings, {
      idsOf,
      scoreOf: (id) => scores[id],
      rankOf: (id) => ranks[id],
    });
    expect(ordered.map((p) => p.white)).toEqual(["x1", "y1"]);
  });

  it("breaks score ties by the MIN starting rank of the pairing's players", () => {
    // A = {rank 1, rank 40}: min 1, max 40.  B = {rank 20, rank 21}: min 20, max 21.
    // Correct (min): A before B. Max-mutant would put B first.
    const pairings: P[] = [
      { white: "b1", black: "b2" },
      { white: "a1", black: "a2" },
    ];
    const ranks: Record<string, number> = { a1: 1, a2: 40, b1: 20, b2: 21 };
    const ordered = orderPairingsForDisplay(pairings, {
      idsOf,
      scoreOf: () => 2, // all tied on score
      rankOf: (id) => ranks[id],
    });
    expect(ordered.map((p) => p.white)).toEqual(["a1", "b1"]);
  });

  it("preserves the original engine order for full ties (stable fallback)", () => {
    const pairings: P[] = [
      { white: "first", black: "f2" },
      { white: "second", black: "s2" },
    ];
    const ordered = orderPairingsForDisplay(pairings, {
      idsOf,
      scoreOf: () => 1,
      rankOf: () => 7, // identical minRank on purpose
    });
    expect(ordered.map((p) => p.white)).toEqual(["first", "second"]);
  });

  it("returns an empty array for empty input", () => {
    expect(
      orderPairingsForDisplay([] as P[], {
        idsOf,
        scoreOf: () => 0,
        rankOf: () => 0,
      })
    ).toEqual([]);
  });
});
