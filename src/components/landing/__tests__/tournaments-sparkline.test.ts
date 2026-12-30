import { describe, it, expect } from "vitest";
import type { ReactNode } from "react";
import { Area, AreaChart } from "recharts";
import { MeasuredChart } from "@/components/charts/measured-chart";
import { findElement, findElements } from "@/test/server-page";
import { TournamentsSparkline } from "../tournaments-sparkline";

/**
 * TournamentsSparkline: a recharts AreaChart of the count per month, inside
 * the SSR-safe MeasuredChart wrapper (no ResponsiveContainer), not animated.
 */
const points = [
  { month: "2026-01", count: 3 },
  { month: "2026-02", count: 5 },
];

/** The chart the MeasuredChart render-prop draws at a measured width. */
function chartAt(width: number) {
  const tree = TournamentsSparkline({ points });
  const measured = findElement<{ children: (w: number) => ReactNode }>(tree, MeasuredChart);
  return measured.props.children(width);
}

describe("TournamentsSparkline", () => {
  it("renders inside the SSR-safe MeasuredChart wrapper, sized to the measured width", () => {
    const tree = TournamentsSparkline({ points });
    expect(findElements(tree, MeasuredChart)).toHaveLength(1);
    expect(findElement(chartAt(320), AreaChart).props).toMatchObject({ width: 320, data: points });
  });

  it("uses recharts AreaChart with an Area on the count dataKey", () => {
    expect(findElement(chartAt(320), Area).props.dataKey).toBe("count");
  });

  it("draws the whole curve at once, without an animation", () => {
    expect(findElement(chartAt(320), Area).props.isAnimationActive).toBe(false);
  });
});
