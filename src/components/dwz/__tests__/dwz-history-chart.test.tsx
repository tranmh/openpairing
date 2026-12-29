import { describe, it, expect } from "vitest";
import { RatingHistoryChart, type RatingChartPoint } from "../dwz-history-chart";

/**
 * `RatingHistoryChart` had zero coverage. It's a client component that uses
 * `useTranslations` (globally mocked to a plain function in
 * src/test/setup-intl.ts — safe to call directly) plus `recharts`/
 * `MeasuredChart` — the LATTER of which DOES use real hooks
 * (ResizeObserver-backed measuring), so we must inspect its returned JSX
 * tree as plain (un-invoked) element data rather than auto-invoking every
 * nested function component, as a `textOf` helper could for hook-free
 * trees. Only the internal, unexported `HistoryTooltip`
 * (itself only `useTranslations`-based) is safe to invoke directly, via the
 * function reference captured in the Tooltip element's `content` prop.
 */

interface ReactEl<P = Record<string, unknown>> {
  type: unknown;
  props: P;
}

function textOf(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  const el = node as ReactEl;
  if (el && typeof el === "object" && "props" in el) return textOf(el.props?.children);
  return "";
}

describe("RatingHistoryChart — empty state", () => {
  it("renders the empty placeholder when no point has a rating", () => {
    const points: RatingChartPoint[] = [
      { round: 1, rating: null, delta: null },
      { round: 2, rating: null, delta: null },
    ];
    const out = RatingHistoryChart({ points, startingRating: 2000, label: "DWZ" }) as ReactEl;
    expect(textOf(out)).toBe("player.dwzHistoryEmpty");
  });

  it("renders the empty placeholder for a completely empty points array", () => {
    const out = RatingHistoryChart({ points: [], startingRating: 0, label: "DWZ" }) as ReactEl;
    expect(textOf(out)).toBe("player.dwzHistoryEmpty");
  });
});

describe("RatingHistoryChart — data present", () => {
  const points: RatingChartPoint[] = [
    { round: 1, rating: 2000, delta: 0 },
    { round: 2, rating: null, delta: null }, // bye/forfeit round
    { round: 3, rating: 2020, delta: 20, opponentName: "Alice", opponentRating: 2100 },
  ];

  it("returns a MeasuredChart wrapper (not the empty placeholder) when at least one round has a rating", () => {
    const out = RatingHistoryChart({ points, startingRating: 2000, label: "DWZ" }) as ReactEl;
    expect(textOf(out)).not.toContain("dwzHistoryEmpty");
    // MeasuredChart's own height prop is set from the module's CHART_HEIGHT constant.
    expect(out.props.height).toBe(288);
    expect(out.props.className).toBe("min-w-0");
    expect(typeof out.props.children).toBe("function");
  });

  it("the render-prop builds a LineChart fed the exact points array (bye rounds pass a null rating through)", () => {
    const out = RatingHistoryChart({ points, startingRating: 2000, label: "DWZ" }) as ReactEl<{
      children: (width: number) => ReactEl;
    }>;
    const lineChart = out.props.children(480);
    expect(lineChart.props.width).toBe(480);
    expect(lineChart.props.height).toBe(288);
    expect(lineChart.props.data).toBe(points);
  });

  it("includes a ReferenceLine at startingRating when startingRating > 0", () => {
    const out = RatingHistoryChart({ points, startingRating: 2000, label: "DWZ" }) as ReactEl<{
      children: (width: number) => ReactEl<{ children: ReactEl[] }>;
    }>;
    const lineChart = out.props.children(480);
    const hasReferenceLine = lineChart.props.children.some(
      (child) => child && typeof child === "object" && (child as ReactEl<{ y?: number }>).props?.y === 2000,
    );
    expect(hasReferenceLine).toBe(true);
  });

  it("omits the ReferenceLine when startingRating <= 0 (unrated player)", () => {
    const out = RatingHistoryChart({ points, startingRating: 0, label: "DWZ" }) as ReactEl<{
      children: (width: number) => ReactEl<{ children: (ReactEl | null | false)[] }>;
    }>;
    const lineChart = out.props.children(480);
    // The conditional `{startingRating > 0 && <ReferenceLine .../>}` becomes
    // `false` (not omitted/undefined) in the children array when the guard fails.
    expect(lineChart.props.children).toContain(false);
  });
});

describe("RatingHistoryChart's internal HistoryTooltip (via the Tooltip content prop)", () => {
  function tooltipFn(label: string) {
    const points: RatingChartPoint[] = [{ round: 1, rating: 2000, delta: 0 }];
    const out = RatingHistoryChart({ points, startingRating: 2000, label }) as ReactEl<{
      children: (width: number) => ReactEl<{ children: ReactEl[] }>;
    }>;
    const lineChart = out.props.children(480);
    const tooltipEl = lineChart.props.children.find(
      (c) => c && typeof c === "object" && (c as ReactEl).type && String((c as ReactEl).type).length > 0 &&
        (c as ReactEl<{ content?: ReactEl }>).props?.content !== undefined,
    ) as ReactEl<{ content: ReactEl }>;
    const historyTooltipEl = tooltipEl.props.content;
    return historyTooltipEl.type as (p: Record<string, unknown>) => unknown;
  }

  it("renders nothing when inactive", () => {
    const HistoryTooltip = tooltipFn("DWZ");
    expect(HistoryTooltip({ active: false, payload: [{ payload: { round: 1, rating: 2000, delta: 0 } }] })).toBeNull();
  });

  it("renders nothing when payload is empty", () => {
    const HistoryTooltip = tooltipFn("DWZ");
    expect(HistoryTooltip({ active: true, payload: [] })).toBeNull();
  });

  it("shows the round, label and rating when active with a payload", () => {
    const HistoryTooltip = tooltipFn("Elo");
    const out = HistoryTooltip({
      active: true,
      payload: [{ payload: { round: 3, rating: 2020, delta: 20, opponentName: "Alice", opponentRating: 2100 } }],
      label: "Elo",
    }) as ReactEl;
    const text = textOf(out);
    expect(text).toContain("player.round");
    expect(text).toContain("3");
    expect(text).toContain("Elo");
    expect(text).toContain("2020");
    expect(text).toContain("Alice");
    expect(text).toContain("(2100)");
    expect(text).toContain("(+20)");
  });

  it("omits the delta parenthetical when delta is 0 (no change to report)", () => {
    const HistoryTooltip = tooltipFn("DWZ");
    const out = HistoryTooltip({
      active: true,
      payload: [{ payload: { round: 1, rating: 2000, delta: 0 } }],
    }) as ReactEl;
    expect(textOf(out)).not.toContain("(+0)");
    expect(textOf(out)).not.toContain("(0)");
  });

  it("omits the opponent line entirely when no opponentName is present (bye/forfeit)", () => {
    const HistoryTooltip = tooltipFn("DWZ");
    const out = HistoryTooltip({
      active: true,
      payload: [{ payload: { round: 2, rating: null, delta: null } }],
    }) as ReactEl;
    expect(textOf(out)).not.toContain("player.opponent");
  });
});
