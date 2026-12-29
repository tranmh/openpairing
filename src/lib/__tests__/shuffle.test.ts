import { describe, test, expect, vi, afterEach } from "vitest";
import { shuffleInPlace, shuffled } from "../shuffle";

afterEach(() => vi.restoreAllMocks());

describe("shuffle", () => {
  test("shuffled() returns a permutation and leaves the input untouched", () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const snapshot = [...input];
    const out = shuffled(input);
    expect(input).toEqual(snapshot);
    expect([...out].sort((a, b) => a - b)).toEqual(snapshot);
  });

  test("shuffleInPlace mutates and returns the same array", () => {
    const arr = [1, 2, 3];
    expect(shuffleInPlace(arr)).toBe(arr);
    expect([...arr].sort()).toEqual([1, 2, 3]);
  });

  test("is a correct Fisher–Yates (deterministic under mocked randomness)", () => {
    // Math.random() = 0 → every draw picks index 0: [a,b,c,d] →
    // i=3: swap(3,0) → [d,b,c,a]; i=2: swap(2,0) → [c,b,d,a]; i=1: swap(1,0)
    // → [b,c,d,a].
    vi.spyOn(Math, "random").mockReturnValue(0);
    expect(shuffled(["a", "b", "c", "d"])).toEqual(["b", "c", "d", "a"]);
  });

  test("handles empty and single-element arrays", () => {
    expect(shuffled([])).toEqual([]);
    expect(shuffled([42])).toEqual([42]);
  });
});
