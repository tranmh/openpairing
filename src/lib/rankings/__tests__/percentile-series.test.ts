import { describe, test, expect } from "vitest";
import {
  mergePercentileSeries,
  hasPercentileTrend,
  type PercentileSeriesByType,
} from "../percentile-series";

function d(iso: string): Date {
  return new Date(iso);
}

const EMPTY: PercentileSeriesByType = {
  DWZ: [],
  FIDE_STANDARD: [],
  FIDE_RAPID: [],
  FIDE_BLITZ: [],
};

describe("mergePercentileSeries", () => {
  test("empty input merges to an empty axis", () => {
    expect(mergePercentileSeries(EMPTY)).toEqual([]);
  });

  test("a single series maps 1:1 onto the axis, sorted ascending", () => {
    const merged = mergePercentileSeries({
      ...EMPTY,
      DWZ: [
        { observedAt: d("2026-03-01"), percentile: 91.2, cohortSize: 4100 },
        { observedAt: d("2025-11-01"), percentile: 88.4, cohortSize: 4000 },
      ],
    });
    expect(merged.map((p) => p.observedAt.toISOString().slice(0, 10))).toEqual([
      "2025-11-01",
      "2026-03-01",
    ]);
    expect(merged[0].DWZ).toBe(88.4);
    expect(merged[1].DWZ).toBe(91.2);
    expect(merged[0].FIDE_STANDARD).toBeUndefined();
  });

  test("series sharing a date collapse into one row; disjoint dates leave gaps", () => {
    const merged = mergePercentileSeries({
      ...EMPTY,
      DWZ: [
        { observedAt: d("2026-01-01"), percentile: 90, cohortSize: 4000 },
        { observedAt: d("2026-02-01"), percentile: 92, cohortSize: 4000 },
      ],
      FIDE_STANDARD: [
        { observedAt: d("2026-01-01"), percentile: 85, cohortSize: 900 },
        { observedAt: d("2026-03-01"), percentile: 87, cohortSize: 950 },
      ],
    });
    expect(merged).toHaveLength(3);
    expect(merged[0]).toMatchObject({ DWZ: 90, FIDE_STANDARD: 85 });
    expect(merged[1].DWZ).toBe(92);
    expect(merged[1].FIDE_STANDARD).toBeUndefined();
    expect(merged[2].FIDE_STANDARD).toBe(87);
    expect(merged[2].DWZ).toBeUndefined();
  });
});

describe("hasPercentileTrend", () => {
  test("false when no series has at least two points", () => {
    expect(hasPercentileTrend(EMPTY)).toBe(false);
    expect(
      hasPercentileTrend({
        ...EMPTY,
        DWZ: [{ observedAt: d("2026-01-01"), percentile: 90, cohortSize: 40 }],
        FIDE_BLITZ: [
          { observedAt: d("2026-02-01"), percentile: 70, cohortSize: 40 },
        ],
      }),
    ).toBe(false);
  });

  test("true as soon as one series can draw a line", () => {
    expect(
      hasPercentileTrend({
        ...EMPTY,
        FIDE_RAPID: [
          { observedAt: d("2026-01-01"), percentile: 90, cohortSize: 40 },
          { observedAt: d("2026-02-01"), percentile: 91, cohortSize: 41 },
        ],
      }),
    ).toBe(true);
  });
});
