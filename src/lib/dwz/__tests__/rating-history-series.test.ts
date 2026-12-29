import { describe, it, expect } from "vitest";
import {
  buildRatingHistorySeries,
  type RatingHistoryInput,
} from "../rating-history-series";

function input(
  iso: string,
  rating: number,
  dwzIndex: number | null = null,
  validityPeriod: string | null = null,
): RatingHistoryInput {
  return { observedAt: new Date(iso), rating, dwzIndex, validityPeriod };
}

describe("buildRatingHistorySeries", () => {
  it("returns [] for empty input", () => {
    expect(buildRatingHistorySeries([])).toEqual([]);
  });

  it("single point has zero delta/cumulative and start = its rating", () => {
    const [p] = buildRatingHistorySeries([input("2026-01-01", 1900, 65, "202601")]);
    expect(p).toMatchObject({
      rating: 1900,
      dwzIndex: 65,
      validityPeriod: "202601",
      delta: 0,
      cumulativeDelta: 0,
      start: 1900,
    });
  });

  it("sorts by observedAt ascending regardless of input order", () => {
    const series = buildRatingHistorySeries([
      input("2026-03-01", 1950),
      input("2026-01-01", 1900),
      input("2026-02-01", 1925),
    ]);
    expect(series.map((p) => p.rating)).toEqual([1900, 1925, 1950]);
  });

  it("computes per-point delta and running cumulative from the start", () => {
    const series = buildRatingHistorySeries([
      input("2026-01-01", 1900),
      input("2026-02-01", 1912),
      input("2026-03-01", 1908),
    ]);
    expect(series.map((p) => p.delta)).toEqual([0, 12, -4]);
    expect(series.map((p) => p.cumulativeDelta)).toEqual([0, 12, 8]);
    expect(series.every((p) => p.start === 1900)).toBe(true);
  });

  it("preserves null dwzIndex (FIDE series)", () => {
    const series = buildRatingHistorySeries([
      input("2026-01-01", 2400),
      input("2026-02-01", 2410),
    ]);
    expect(series.every((p) => p.dwzIndex === null)).toBe(true);
  });

  it("keeps consecutive equal ratings as points (dedup happens at capture, not here)", () => {
    const series = buildRatingHistorySeries([
      input("2026-01-01", 1900),
      input("2026-02-01", 1900),
    ]);
    expect(series).toHaveLength(2);
    expect(series.map((p) => p.delta)).toEqual([0, 0]);
  });

  it("passes correctedAt through for the corrected-badge rendering", () => {
    const correctedAt = new Date("2026-08-24");
    const series = buildRatingHistorySeries([
      input("2026-01-01", 1900),
      { ...input("2026-02-01", 1912), correctedAt },
    ]);
    expect(series[0].correctedAt).toBeUndefined();
    expect(series[1].correctedAt).toBe(correctedAt);
  });
});
