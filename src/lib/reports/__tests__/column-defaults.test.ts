import { describe, it, expect } from "vitest";
import {
  getDefaultColumns,
  isCustomizable,
} from "../column-defaults";

describe("getDefaultColumns", () => {
  it("returns player list columns for starting-rank", () => {
    const cols = getDefaultColumns("starting-rank");
    expect(cols.length).toBeGreaterThan(7);
    const visible = cols.filter((c) => c.visible);
    expect(visible.length).toBe(7);
    expect(visible.map((c) => c.key)).toEqual([
      "startingRank", "name", "title", "rating", "fideId", "federation", "club",
    ]);
  });

  it("returns same column keys for starting-rank and alphabetical", () => {
    const sr = getDefaultColumns("starting-rank");
    const alpha = getDefaultColumns("alphabetical");
    expect(sr.map((c) => c.key)).toEqual(alpha.map((c) => c.key));
  });

  it("returns pairings columns without result", () => {
    const cols = getDefaultColumns("pairings");
    expect(cols.find((c) => c.key === "result")).toBeUndefined();
    expect(cols.find((c) => c.key === "boardNumber")).toBeDefined();
  });

  it("returns results columns with result between white and black", () => {
    const cols = getDefaultColumns("results");
    const visible = cols.filter((c) => c.visible);
    const keys = visible.map((c) => c.key);
    expect(keys).toContain("result");
    const resultIdx = keys.indexOf("result");
    expect(keys[resultIdx - 1]).toBe("whiteName");
    expect(keys[resultIdx + 1]).toBe("blackName");
  });

  it("returns standings columns with rank, name, rating, score", () => {
    const cols = getDefaultColumns("standings");
    expect(cols.map((c) => c.key)).toEqual(["rank", "name", "rating", "score"]);
  });

  it("returns norm-list columns", () => {
    const cols = getDefaultColumns("norm-list");
    expect(cols.find((c) => c.key === "performanceRating")).toBeDefined();
  });

  it("returns deep copies (not shared references)", () => {
    const a = getDefaultColumns("starting-rank");
    const b = getDefaultColumns("starting-rank");
    a[0].label = "CHANGED";
    expect(b[0].label).toBe("Rank");
  });
});

describe("isCustomizable", () => {
  it("returns true for customizable report types", () => {
    expect(isCustomizable("starting-rank")).toBe(true);
    expect(isCustomizable("alphabetical")).toBe(true);
    expect(isCustomizable("pairings")).toBe(true);
    expect(isCustomizable("results")).toBe(true);
    expect(isCustomizable("standings")).toBe(true);
    expect(isCustomizable("standings-2col")).toBe(true);
    expect(isCustomizable("norm-list")).toBe(true);
  });

  it("returns false for fixed report types", () => {
    expect(isCustomizable("crosstable")).toBe(false);
    expect(isCustomizable("it3")).toBe(false);
    expect(isCustomizable("arbiter-report")).toBe(false);
    expect(isCustomizable("statistics")).toBe(false);
    expect(isCustomizable("player-cards")).toBe(false);
  });
});
