import { describe, it, expect } from "vitest";
import { drawSp } from "../draw";

describe("drawSp", () => {
  it("always returns an integer in [0, 959]", () => {
    for (let i = 0; i < 5000; i++) {
      const sp = drawSp();
      expect(Number.isInteger(sp)).toBe(true);
      expect(sp).toBeGreaterThanOrEqual(0);
      expect(sp).toBeLessThanOrEqual(959);
    }
  });

  it("varies across draws (not a constant)", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) seen.add(drawSp());
    // 200 draws over 960 values: a constant or near-constant generator
    // would fail this loose bound; a uniform one passes with ~certainty.
    expect(seen.size).toBeGreaterThan(50);
  });
});
