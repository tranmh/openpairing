import { describe, it, expect } from "vitest";
import { RatingHistogram, type HistogramBin } from "../rating-histogram";

/**
 * RatingHistogram had zero coverage. It's hook-free at its own top level
 * (only MeasuredChart, which it wraps but never invokes itself, uses real
 * hooks) — direct-call safe as long as we don't try to invoke MeasuredChart,
 * mirroring dwz-history-chart.test.tsx's approach for the same library.
 */
interface ReactEl<P = Record<string, unknown>> {
  type: unknown;
  props: P;
}

const bins: HistogramBin[] = [
  { from: 1000, label: "1000-1099", count: 3 },
  { from: 1100, label: "1100-1199", count: 7 },
];

describe("RatingHistogram", () => {
  it("renders the given title", () => {
    const out = RatingHistogram({ bins, title: "DWZ distribution" }) as ReactEl<{
      children: ReactEl[];
    }>;
    const h3 = out.props.children[0] as ReactEl<{ children: string }>;
    expect(h3.props.children).toBe("DWZ distribution");
  });

  it("feeds MeasuredChart the fixed 220px height", () => {
    const out = RatingHistogram({ bins, title: "T" }) as ReactEl<{ children: ReactEl[] }>;
    const measuredChart = out.props.children[1] as ReactEl<{ height: number }>;
    expect(measuredChart.props.height).toBe(220);
  });

  it("the render-prop builds a BarChart fed the exact bins array and matching width", () => {
    const out = RatingHistogram({ bins, title: "T" }) as ReactEl<{
      children: [unknown, ReactEl<{ children: (width: number) => ReactEl }>];
    }>;
    const barChart = out.props.children[1].props.children(360);
    expect(barChart.props.width).toBe(360);
    expect(barChart.props.height).toBe(220);
    expect(barChart.props.data).toBe(bins);
  });

  it("defaults the bar color to the documented blue when none is passed", () => {
    const out = RatingHistogram({ bins, title: "T" }) as ReactEl<{
      children: [unknown, ReactEl<{ children: (width: number) => ReactEl<{ children: ReactEl[] }> }>];
    }>;
    const barChart = out.props.children[1].props.children(360);
    const bar = barChart.props.children.find(
      (c) => (c as ReactEl<{ fill?: string }>).props?.fill !== undefined,
    ) as ReactEl<{ fill: string }>;
    expect(bar.props.fill).toBe("#2563eb");
  });

  it("an explicit color prop overrides the default", () => {
    const out = RatingHistogram({ bins, title: "T", color: "#dc2626" }) as ReactEl<{
      children: [unknown, ReactEl<{ children: (width: number) => ReactEl<{ children: ReactEl[] }> }>];
    }>;
    const barChart = out.props.children[1].props.children(360);
    const bar = barChart.props.children.find(
      (c) => (c as ReactEl<{ fill?: string }>).props?.fill !== undefined,
    ) as ReactEl<{ fill: string }>;
    expect(bar.props.fill).toBe("#dc2626");
  });
});
