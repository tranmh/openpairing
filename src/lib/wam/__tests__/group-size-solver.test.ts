import { describe, expect, it } from "vitest";
import { solveGroupSizes, wamGroupSize } from "../group-size-solver";

const RANGE = Array.from({ length: 498 }, (_, i) => i + 3); // 3..500
const SIZES = [3, 4, 5, 6, 8, 12];

describe("solveGroupSizes", () => {
  it.each([
    [22, 4, [4, 4, 4, 4, 3, 3]],
    [8, 4, [4, 4]],
    [21, 4, [4, 4, 4, 4, 5]],
    [23, 4, [4, 4, 4, 4, 4, 3]],
    [10, 4, [4, 3, 3]],
    [7, 4, [4, 3]],
    [5, 4, [5]],
    [3, 4, [3]],
    [6, 4, [3, 3]],
    [13, 6, [6, 7]],
    [500, 4, Array(125).fill(4)],
    // Too few for groups of 12 or 13: as even as possible.
    [20, 12, [10, 10]],
    [7, 12, [7]],
  ])("%i players in groups of %i → %j", (n, size, expected) => {
    expect(solveGroupSizes(n, size)).toEqual(expected);
  });

  it.each(SIZES)("size %i: every field 3..500 is dealt completely, no group of one", (size) => {
    for (const n of RANGE) {
      const sizes = solveGroupSizes(n, size);
      expect(sizes.reduce((s, x) => s + x, 0)).toBe(n);
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(2);
    }
  });

  it.each(SIZES)("size %i: the fewest deviating groups, each by one player, all at the bottom; on a tie the smaller groups", (size) => {
    for (const n of RANGE) {
      // Every split into groups of `size` and size - 1 or size + 1.
      const splits: number[][] = [];
      for (let g = 1; g <= n; g++) {
        const off = n - g * size;
        if (Math.abs(off) <= g) splits.push([...Array(g - Math.abs(off)).fill(size), ...Array(Math.abs(off)).fill(size + Math.sign(off))]);
      }
      if (splits.length === 0) continue;
      const deviating = (s: number[]) => s.filter((x) => x !== size).length;
      const fewest = Math.min(...splits.map(deviating));
      const best = splits.filter((s) => deviating(s) === fewest).sort((a, b) => b.length - a.length)[0];
      expect(solveGroupSizes(n, size), `${n}/${size}`).toEqual(best);
    }
  });

  it("refuses fewer than 3 players and sizes outside 3..12", () => {
    for (const n of [-5, 0, 1, 2]) expect(() => solveGroupSizes(n, 4)).toThrow(/at least 3/);
    for (const size of [0, 1, 2, 13, 4.5]) expect(() => solveGroupSizes(12, size)).toThrow(/between 3 and 12/);
  });

  it("a stored size out of range (the column default 1) means 4", () => {
    expect([1, null, undefined, 99, 3, 6, 12].map(wamGroupSize)).toEqual([4, 4, 4, 4, 3, 6, 12]);
  });
});
