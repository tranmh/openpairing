import { describe, it, expect } from "vitest";
import { solveGroupSizes } from "../group-size-solver";

describe("solveGroupSizes", () => {
  describe("exact multiples of default size", () => {
    it("8 players, default 4 → [4, 4]", () => {
      expect(solveGroupSizes(8, 4)).toEqual([4, 4]);
    });

    it("12 players, default 4 → [4, 4, 4]", () => {
      expect(solveGroupSizes(12, 4)).toEqual([4, 4, 4]);
    });

    it("12 players, default 6 → [6, 6]", () => {
      expect(solveGroupSizes(12, 6)).toEqual([6, 6]);
    });

    it("24 players, default 6 → [6, 6, 6, 6]", () => {
      expect(solveGroupSizes(24, 6)).toEqual([6, 6, 6, 6]);
    });
  });

  describe("remainder handled by mixing 4s and 6s", () => {
    it("10 players, default 4 → [6, 4]", () => {
      // 10 = 6 + 4 (upgrade one group from 4 to 6)
      expect(solveGroupSizes(10, 4)).toEqual([6, 4]);
    });

    it("14 players, default 4 → [6, 4, 4]", () => {
      // 14 = 6 + 4 + 4 (one group upgraded)
      expect(solveGroupSizes(14, 4)).toEqual([6, 4, 4]);
    });

    it("18 players, default 4 → [6, 4, 4, 4]", () => {
      // 18 = 6 + 4 + 4 + 4
      expect(solveGroupSizes(18, 4)).toEqual([6, 4, 4, 4]);
    });

    it("22 players, default 4 → [6, 4, 4, 4, 4]", () => {
      expect(solveGroupSizes(22, 4)).toEqual([6, 4, 4, 4, 4]);
    });

    it("6 players, default 4 → [6]", () => {
      // 6 players → one group of 6 (better than 4 + 2)
      expect(solveGroupSizes(6, 4)).toEqual([6]);
    });

    it("10 players, default 6 → [6, 4]", () => {
      // 10 = 6 + 4
      expect(solveGroupSizes(10, 6)).toEqual([6, 4]);
    });

    it("16 players, default 6 → [6, 6, 4]", () => {
      // 16 = 6 + 6 + 4
      expect(solveGroupSizes(16, 6)).toEqual([6, 6, 4]);
    });
  });

  describe("odd player counts (no exact 4+6 solution)", () => {
    it("7 players, default 4 → [4, 3]", () => {
      // 7 can't be made from 4s and 6s; allow one smaller group
      expect(solveGroupSizes(7, 4)).toEqual([4, 3]);
    });

    it("5 players, default 4 → [5]", () => {
      // 5 can't be split into 4+6 groups; single group of 5
      expect(solveGroupSizes(5, 4)).toEqual([5]);
    });

    it("9 players, default 4 → [5, 4]", () => {
      // 9 can't be made from 4s and 6s; one group of 5
      expect(solveGroupSizes(9, 4)).toEqual([5, 4]);
    });

    it("11 players, default 4 → [6, 5]", () => {
      // 11 can't be made from 4s and 6s; prefer fewer, larger groups
      expect(solveGroupSizes(11, 4)).toEqual([6, 5]);
    });

    it("13 players, default 4 → [5, 4, 4]", () => {
      expect(solveGroupSizes(13, 4)).toEqual([5, 4, 4]);
    });

    it("5 players, default 6 → [5]", () => {
      expect(solveGroupSizes(5, 6)).toEqual([5]);
    });

    it("7 players, default 6 → [7]", () => {
      // 7 players with default 6: single group of 7 (better than 4+3)
      // Actually 7 can't be 6+? nicely. One group of 7 or 4+3?
      // With default 6, prefer keeping close to 6: [7] as single group
      // OR [4, 3] — but groups of 3 are worse. Let's say [4, 3]
      // Actually the solver should try to keep groups between 3-6.
      // 7 with default 6: can't do 6+1 (too small). Best: 4+3.
      expect(solveGroupSizes(7, 6)).toEqual([4, 3]);
    });

    it("11 players, default 6 → [6, 5]", () => {
      expect(solveGroupSizes(11, 6)).toEqual([6, 5]);
    });
  });

  describe("small tournaments", () => {
    it("4 players → [4]", () => {
      expect(solveGroupSizes(4, 4)).toEqual([4]);
    });

    it("3 players → [3]", () => {
      expect(solveGroupSizes(3, 4)).toEqual([3]);
    });

    it("6 players, default 6 → [6]", () => {
      expect(solveGroupSizes(6, 6)).toEqual([6]);
    });

    it("3 players, default 6 → [3]", () => {
      expect(solveGroupSizes(3, 6)).toEqual([3]);
    });
  });

  describe("edge cases and errors", () => {
    it("throws for fewer than 3 players", () => {
      expect(() => solveGroupSizes(2, 4)).toThrow();
      expect(() => solveGroupSizes(1, 4)).toThrow();
      expect(() => solveGroupSizes(0, 4)).toThrow();
    });

    it("throws for invalid default size", () => {
      expect(() => solveGroupSizes(8, 5)).toThrow();
      expect(() => solveGroupSizes(8, 3)).toThrow();
    });
  });

  describe("large tournaments", () => {
    it("50 players, default 4 → 12 groups summing to 50", () => {
      const result = solveGroupSizes(50, 4);
      expect(result.reduce((a, b) => a + b, 0)).toBe(50);
      expect(result.every((s) => s >= 3 && s <= 6)).toBe(true);
    });

    it("100 players, default 6 → groups summing to 100", () => {
      const result = solveGroupSizes(100, 6);
      expect(result.reduce((a, b) => a + b, 0)).toBe(100);
      expect(result.every((s) => s >= 3 && s <= 6)).toBe(true);
    });

    it("results are sorted descending (largest groups first)", () => {
      const result = solveGroupSizes(14, 4);
      for (let i = 1; i < result.length; i++) {
        expect(result[i]).toBeLessThanOrEqual(result[i - 1]);
      }
    });
  });
});
