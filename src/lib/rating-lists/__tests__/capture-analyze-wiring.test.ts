import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { captureRatingHistory } from "../capture-rating-history";
import { capturePercentileSnapshots } from "../capture-percentile-snapshots";
import { captureMilestoneCrossings } from "../capture-milestone-crossings";

// The import that triggers a capture has just bulk-inserted ~100k rows under a
// brand-new ratingListId, and the first capture of a type fills a previously
// empty snapshot table — so planner stats are stale at exactly the moment the
// big INSERT…SELECT runs. Without a preceding ANALYZE, Postgres estimated ~1
// candidate row and picked a nested-loop plan that re-scanned the snapshot
// index once per inserted row (observed 40+ min on prod for a statement that
// runs in seconds with fresh stats). These tests pin the wiring: each capture
// ANALYZEs exactly its read-set before its INSERT, and an ANALYZE failure
// degrades to stale stats instead of losing the capture.

const queries: string[] = [];
let queryImpl: (sql: string) => Promise<{ rowCount: number; rows: unknown[] }>;

vi.mock("pg", () => ({
  Client: class {
    connect = vi.fn().mockResolvedValue(undefined);
    end = vi.fn().mockResolvedValue(undefined);
    query = vi.fn((sql: string) => {
      queries.push(sql);
      return queryImpl(sql);
    });
  },
}));

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();
const analyzeStatements = () =>
  queries.map(normalize).filter((q) => q.startsWith("ANALYZE"));

beforeEach(() => {
  queries.length = 0;
  queryImpl = () => Promise.resolve({ rowCount: 0, rows: [] });
  vi.stubEnv("DATABASE_URL", "postgresql://test:test@localhost:5432/test");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("captureRatingHistory — ANALYZE wiring", () => {
  it("ANALYZEs its read-set before the INSERT", async () => {
    await captureRatingHistory({
      ratingListId: "list-1",
      type: "DWZ",
      validityPeriod: "202630",
    });

    expect(analyzeStatements()).toEqual([
      'ANALYZE "RatingListEntry", "RatingHistorySnapshot"',
    ]);
    const order = queries.map(normalize);
    expect(order.findIndex((q) => q.startsWith("ANALYZE"))).toBeLessThan(
      order.findIndex((q) => q.includes('INSERT INTO "RatingHistorySnapshot"')),
    );
  });

  it("also ANALYZEs for FIDE types", async () => {
    await captureRatingHistory({
      ratingListId: "list-1",
      type: "FIDE_STANDARD",
      validityPeriod: "2026-07",
    });
    expect(analyzeStatements()).toEqual([
      'ANALYZE "RatingListEntry", "RatingHistorySnapshot"',
    ]);
  });

  it("a failed ANALYZE degrades to stale stats instead of losing the capture", async () => {
    const log = vi.fn();
    queryImpl = (sql) =>
      normalize(sql).startsWith("ANALYZE")
        ? Promise.reject(new Error("permission denied"))
        : Promise.resolve({ rowCount: 1, rows: [{ inserted: 7, corrected: 2 }] });

    await expect(
      captureRatingHistory({
        ratingListId: "list-1",
        type: "DWZ",
        validityPeriod: "202630",
        log,
      }),
    ).resolves.toEqual({ inserted: 7, corrected: 2 });
    expect(log.mock.calls.flat().join("\n")).toMatch(/ANALYZE failed/);
  });
});

describe("capturePercentileSnapshots — ANALYZE wiring", () => {
  it("ANALYZEs its read-set after the monthly-grid gate passes, before the INSERT", async () => {
    await capturePercentileSnapshots({
      ratingListId: "list-1",
      type: "DWZ",
      validityPeriod: "202630",
    });

    expect(analyzeStatements()).toEqual([
      'ANALYZE "RatingListEntry", "PercentileSnapshot"',
    ]);
    const order = queries.map(normalize);
    const gateIdx = order.findIndex((q) => q.startsWith("SELECT 1"));
    const analyzeIdx = order.findIndex((q) => q.startsWith("ANALYZE"));
    const insertIdx = order.findIndex((q) =>
      q.includes('INSERT INTO "PercentileSnapshot"'),
    );
    expect(gateIdx).toBeLessThan(analyzeIdx);
    expect(analyzeIdx).toBeLessThan(insertIdx);
  });

  it("skipped months (monthly grid) never pay for an ANALYZE", async () => {
    queryImpl = (sql) =>
      normalize(sql).startsWith("SELECT 1")
        ? Promise.resolve({ rowCount: 1, rows: [{ "?column?": 1 }] })
        : Promise.resolve({ rowCount: 0, rows: [] });

    await expect(
      capturePercentileSnapshots({
        ratingListId: "list-1",
        type: "DWZ",
        validityPeriod: "202630",
      }),
    ).resolves.toEqual({ inserted: 0, skipped: true });
    expect(analyzeStatements()).toEqual([]);
  });
});

describe("captureMilestoneCrossings — ANALYZE wiring", () => {
  it("ANALYZEs its read-set (incl. the history table the sibling capture just filled) before the INSERT", async () => {
    await captureMilestoneCrossings({
      ratingListId: "list-1",
      type: "DWZ",
      validityPeriod: "202630",
    });

    expect(analyzeStatements()).toEqual([
      'ANALYZE "RatingListEntry", "RatingHistorySnapshot", "MilestoneCrossing"',
    ]);
    const order = queries.map(normalize);
    expect(order.findIndex((q) => q.startsWith("ANALYZE"))).toBeLessThan(
      order.findIndex((q) => q.includes('INSERT INTO "MilestoneCrossing"')),
    );
  });
});
