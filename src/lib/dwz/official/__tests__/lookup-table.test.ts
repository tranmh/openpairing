// Port of portal64godwz `internal/utils/rating_test.go` — lookup-table vectors.
//
// The Go header applies verbatim: these do NOT validate WeO correctness at the
// rating-bureau level (no reference vectors exist for us). They pin shape,
// monotonicity, clamping and the documented boundary values.

import { describe, expect, it } from "vitest";

import {
  buildOfficialLookupTable,
  createOfficialLookupTable,
  getOfficialPERating,
  getOfficialProbability,
  loadOfficialLookupTable,
} from "../lookup-table";

describe("createOfficialLookupTable (TestNewRatingLookupTable_Empty)", () => {
  it("starts with two empty maps", () => {
    const table = createOfficialLookupTable();
    expect(table.probabilityMap).toBeInstanceOf(Map);
    expect(table.peRatingMap).toBeInstanceOf(Map);
    expect(table.probabilityMap.size).toBe(0);
    expect(table.peRatingMap.size).toBe(0);
  });
});

describe("loadOfficialLookupTable (TestLoadFromDatabase_PopulatesMaps)", () => {
  it("spans -900..900 inclusive in the probability map", () => {
    const table = buildOfficialLookupTable();
    expect(table.probabilityMap.size).toBeGreaterThanOrEqual(1801);
    expect(table.probabilityMap.size).toBe(1801);
  });

  it("populates about 101 PE entries", () => {
    const table = buildOfficialLookupTable();
    expect(table.peRatingMap.size).toBeGreaterThanOrEqual(100);
  });

  it("stops at 0.99 — the float64 accumulation never inserts key 1.00", () => {
    // Faithful quirk of `for p := 0.0; p <= 1.0; p += 0.01`.
    const table = buildOfficialLookupTable();
    expect(table.peRatingMap.size).toBe(100);
    expect(table.peRatingMap.has("0.00")).toBe(true);
    expect(table.peRatingMap.has("0.99")).toBe(true);
    expect(table.peRatingMap.has("1.00")).toBe(false);
  });

  it("gives ~0.5 probability at rating difference 0", () => {
    const table = buildOfficialLookupTable();
    expect(getOfficialProbability(table, 0)).toBeCloseTo(0.5, 2);
  });

  it("mutates the table in place and ignores cmapId", () => {
    const table = createOfficialLookupTable();
    loadOfficialLookupTable(table, 42);
    expect(table.probabilityMap.size).toBe(1801);
  });
});

describe("getOfficialProbability (TestGetProbability_MonotonicAndBounded)", () => {
  it("stays within [0, 1] well beyond the table range", () => {
    const table = buildOfficialLookupTable();
    for (let diff = -2000; diff <= 2000; diff += 100) {
      const p = getOfficialProbability(table, diff);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
    }
  });

  it("is monotonically non-decreasing across the table", () => {
    const table = buildOfficialLookupTable();
    let previous = -1;
    for (let diff = -900; diff <= 900; diff += 50) {
      const p = getOfficialProbability(table, diff);
      expect(p).toBeGreaterThanOrEqual(previous);
      previous = p;
    }
  });
});

describe("getOfficialProbability (TestGetProbability_Clamping)", () => {
  it("clamps beyond ±900", () => {
    const table = buildOfficialLookupTable();
    expect(getOfficialProbability(table, 901)).toBe(
      getOfficialProbability(table, 900),
    );
    expect(getOfficialProbability(table, 9999)).toBe(
      getOfficialProbability(table, 900),
    );
    expect(getOfficialProbability(table, -901)).toBe(
      getOfficialProbability(table, -900),
    );
    expect(getOfficialProbability(table, -9999)).toBe(
      getOfficialProbability(table, -900),
    );
  });
});

describe("getOfficialProbability (TestGetProbability_EmptyTableFallback)", () => {
  it("falls back to the raw Elo formula", () => {
    const table = createOfficialLookupTable();
    expect(getOfficialProbability(table, 0)).toBeCloseTo(0.5, 12);

    const p200 = getOfficialProbability(table, 200);
    const p400 = getOfficialProbability(table, 400);
    expect(p200).toBeGreaterThan(0.5);
    expect(p400).toBeGreaterThan(p200);
  });
});

describe("getOfficialProbability (TestFallbackELOFormula_Reference)", () => {
  it("matches the reference formula exactly on an empty table", () => {
    const table = createOfficialLookupTable();
    const expected = 1.0 / (1.0 + Math.pow(10, -200.0 / 400.0));
    expect(getOfficialProbability(table, 200)).toBeCloseTo(expected, 12);
  });
});

describe("getOfficialProbability (TestProbabilitySumsToOne)", () => {
  it("satisfies P(d) + P(-d) ≈ 1", () => {
    const table = buildOfficialLookupTable();
    for (const d of [0, 100, 200, 400, 600, 800]) {
      const sum =
        getOfficialProbability(table, d) + getOfficialProbability(table, -d);
      expect(Math.abs(sum - 1)).toBeLessThanOrEqual(0.05);
    }
  });
});

describe("getOfficialPERating (TestGetPERating_BoundaryClamps)", () => {
  it("maps 0.00 → -677 and 1.00 → 677", () => {
    const table = buildOfficialLookupTable();
    expect(getOfficialPERating(table, 0.0)).toBe(-677);
    // 1.00 is missing from the generated map, so the ≥0.995 fallback answers.
    expect(getOfficialPERating(table, 1.0)).toBe(677);
  });

  it("maps 0.50 to ~0", () => {
    const table = buildOfficialLookupTable();
    expect(Math.abs(getOfficialPERating(table, 0.5))).toBeLessThan(5);
  });
});

describe("getOfficialPERating (TestGetPERating_OutOfTableFallback)", () => {
  it("clamps to ±677 outside [0.005, 0.995] on an empty table", () => {
    const table = createOfficialLookupTable();
    expect(getOfficialPERating(table, 0.995)).toBe(677);
    expect(getOfficialPERating(table, 1.0)).toBe(677);
    expect(getOfficialPERating(table, 0.005)).toBe(-677);
    expect(getOfficialPERating(table, 0.0)).toBe(-677);
  });

  it("uses the truncated logistic inverse mid-range", () => {
    const table = createOfficialLookupTable();
    expect(Math.abs(getOfficialPERating(table, 0.5))).toBeLessThan(5);
  });
});

describe("getOfficialPERating (TestGetPERating_Symmetric)", () => {
  it("mirrors p and 1-p about zero", () => {
    const table = buildOfficialLookupTable();
    for (const p of [0.25, 0.4, 0.6, 0.75]) {
      const sum = getOfficialPERating(table, p) + getOfficialPERating(table, 1 - p);
      expect(Math.abs(sum)).toBeLessThanOrEqual(6);
    }
  });
});

describe("getOfficialPERating — %.2f bucketing is load-bearing", () => {
  it("quantises the probability through Go's formatter before lookup", () => {
    const table = buildOfficialLookupTable();
    // Everything in [0.245, 0.255) collapses onto the "0.25" bucket…
    expect(getOfficialPERating(table, 0.2501)).toBe(
      getOfficialPERating(table, 0.25),
    );
    expect(getOfficialPERating(table, 0.2549)).toBe(
      getOfficialPERating(table, 0.25),
    );
    // …and a Go half-to-even tie lands one bucket BELOW what toFixed picks.
    expect(getOfficialPERating(table, 0.125)).toBe(
      getOfficialPERating(table, 0.12),
    );
    expect(getOfficialPERating(table, 0.125)).not.toBe(
      getOfficialPERating(table, 0.13),
    );
  });
});
