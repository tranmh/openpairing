import { describe, it, expect } from "vitest";
import { countUpValue } from "../use-count-up";

describe("countUpValue", () => {
  it("returns start at t=0 and target at t=1", () => {
    expect(countUpValue(0, 100, 0)).toBe(0);
    expect(countUpValue(0, 100, 1)).toBe(100);
  });

  it("is monotonically increasing across t", () => {
    const ts = [0, 0.25, 0.5, 0.75, 1];
    const values = ts.map((t) => countUpValue(0, 100, t));
    for (let i = 1; i < values.length; i++) {
      expect(values[i]).toBeGreaterThan(values[i - 1]!);
    }
  });

  it("is ease-OUT: front-loaded so t=0.5 exceeds the linear midpoint", () => {
    // linear midpoint of 0..100 is 50; ease-out should already be past it.
    expect(countUpValue(0, 100, 0.5)).toBeGreaterThan(50);
  });

  it("works with a non-zero start", () => {
    expect(countUpValue(20, 120, 0)).toBe(20);
    expect(countUpValue(20, 120, 1)).toBe(120);
  });
});
