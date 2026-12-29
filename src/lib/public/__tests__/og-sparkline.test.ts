/// <reference types="vitest/globals" />
import { describe, test, expect } from "vitest";
import { buildSparklinePath, buildSparklinePoints } from "../og-sparkline";

const box = { width: 360, height: 80, padding: 4 };

describe("buildSparklinePoints", () => {
  test("returns null for an empty series", () => {
    expect(buildSparklinePoints([], box)).toBeNull();
  });

  test("returns null for a single point", () => {
    expect(buildSparklinePoints([1500], box)).toBeNull();
  });

  test("returns null when only one finite value survives filtering", () => {
    expect(buildSparklinePoints([NaN, 1500, Infinity], box)).toBeNull();
  });

  test("returns null for a degenerate box (padding eats the area)", () => {
    expect(buildSparklinePoints([1, 2], { width: 10, height: 10, padding: 5 })).toBeNull();
    expect(buildSparklinePoints([1, 2], { width: 0, height: 80 })).toBeNull();
  });

  test("returns null for a non-finite box", () => {
    expect(buildSparklinePoints([1, 2], { width: NaN, height: 80 })).toBeNull();
  });

  test("spaces points evenly from left to right", () => {
    const pts = buildSparklinePoints([1500, 1550, 1600], box)!;
    expect(pts).toHaveLength(3);
    expect(pts[0].x).toBe(4); // padding
    expect(pts[1].x).toBe(180); // midpoint of 360
    expect(pts[2].x).toBe(356); // width - padding
  });

  test("maps higher ratings to smaller y (top of the chart)", () => {
    const pts = buildSparklinePoints([1500, 1600], box)!;
    expect(pts[0].y).toBeGreaterThan(pts[1].y);
    expect(pts[1].y).toBe(4); // max sits at top padding
    expect(pts[0].y).toBe(76); // min sits at bottom padding
  });

  test("renders a flat series as a horizontal mid-height line", () => {
    const pts = buildSparklinePoints([1500, 1500, 1500], box)!;
    expect(pts.map((p) => p.y)).toEqual([40, 40, 40]);
  });

  test("drops NaN / Infinity values and lays out the rest", () => {
    const pts = buildSparklinePoints([1500, NaN, 1600, Infinity, -Infinity], box)!;
    expect(pts).toHaveLength(2);
    expect(pts[0].x).toBe(4);
    expect(pts[1].x).toBe(356);
  });

  test("all coordinates stay inside the padded box", () => {
    const pts = buildSparklinePoints([1500, 900, 2400, 2401, 899], box)!;
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(4);
      expect(p.x).toBeLessThanOrEqual(356);
      expect(p.y).toBeGreaterThanOrEqual(4);
      expect(p.y).toBeLessThanOrEqual(76);
    }
  });

  test("rounds coordinates to two decimals", () => {
    const pts = buildSparklinePoints([1, 2, 4], { width: 100, height: 30 })!;
    for (const p of pts) {
      expect(p.x).toBe(Math.round(p.x * 100) / 100);
      expect(p.y).toBe(Math.round(p.y * 100) / 100);
    }
  });

  test("works without padding (defaults to 0)", () => {
    const pts = buildSparklinePoints([1, 2], { width: 100, height: 50 })!;
    expect(pts[0]).toEqual({ x: 0, y: 50 }); // min at bottom edge
    expect(pts[1]).toEqual({ x: 100, y: 0 });
  });
});

describe("buildSparklinePath", () => {
  test("returns null when the point builder does", () => {
    expect(buildSparklinePath([], box)).toBeNull();
    expect(buildSparklinePath([1500], box)).toBeNull();
  });

  test("builds an M/L path from the points", () => {
    const d = buildSparklinePath([1500, 1600], box)!;
    expect(d).toBe("M 4 76 L 356 4");
  });

  test("emits one segment per point", () => {
    const d = buildSparklinePath([1, 2, 3, 4], box)!;
    expect(d.match(/[ML]/g)).toEqual(["M", "L", "L", "L"]);
  });
});
