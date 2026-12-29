import { describe, test, expect } from "vitest";
import { REBUILD_TIMEOUT_MS } from "../refresh-rankings";

// Guards the RankingEntry rebuild's transaction ceiling. With the staged
// temp-table rebuild the job runs in ~40s on production-scale data (verified on
// prod 2026-07-11). The timeout must stay a generous safety valve well above
// that real runtime: high enough that the healthy fast path never trips it, low
// enough to fail fast if the fast path ever regresses to the old ~40-min
// monster-CTE behavior (docs/plans/ranking-refresh-perf.md) instead of silently
// burning CPU. Anything from a few minutes up satisfies both.
describe("REBUILD_TIMEOUT_MS", () => {
  const OBSERVED_FAST_RUNTIME_MS = 60 * 1000; // ~40s + margin

  test("is a safety valve comfortably above the fast rebuild runtime", () => {
    // At least ~5× headroom over the real runtime so a busy box / data growth
    // does not trip a false timeout.
    expect(REBUILD_TIMEOUT_MS).toBeGreaterThanOrEqual(5 * OBSERVED_FAST_RUNTIME_MS);
    // But not so high it lets a regressed (minutes→tens-of-minutes) rebuild run
    // unbounded — if the fast path breaks we want to fail, not churn for an hour.
    expect(REBUILD_TIMEOUT_MS).toBeLessThanOrEqual(20 * 60 * 1000);
  });
});
