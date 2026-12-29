import { describe, test, expect } from "vitest";
import { buildPerfGapWhere, buildPerfGapOrderBy } from "../perf-gap-query";

describe("buildPerfGapWhere", () => {
  test("default: active persons with a materialized gap, no age filter", () => {
    expect(buildPerfGapWhere({ referenceYear: 2026 })).toEqual({
      active: true,
      dwzPerfGap: { not: null },
    });
  });

  test("a youth bracket bounds the birth year from below", () => {
    expect(
      buildPerfGapWhere({ ageBracket: "U14", referenceYear: 2026 }).birthYear,
    ).toEqual({ gte: 2013 });
  });

  test("a senior bracket bounds the birth year from above (all brackets allowed)", () => {
    expect(
      buildPerfGapWhere({ ageBracket: "S50", referenceYear: 2026 }).birthYear,
    ).toEqual({ lte: 1976 });
  });

  test("state and sex filters pass through, gap guard stays", () => {
    const where = buildPerfGapWhere({
      state: "Bayern",
      sex: "F",
      referenceYear: 2026,
    });
    expect(where).toMatchObject({
      active: true,
      dwzPerfGap: { not: null },
      state: "Bayern",
      sex: "F",
    });
  });

  test("no birthYear key when no bracket is requested", () => {
    expect(buildPerfGapWhere({}).birthYear).toBeUndefined();
  });

  test("lv maps to the resolved lvCode column", () => {
    expect(buildPerfGapWhere({ lv: "C00" })).toMatchObject({ lvCode: "C00" });
  });

  test("bezirk maps to the resolved bezirkCode column", () => {
    expect(buildPerfGapWhere({ bezirk: "C03" })).toMatchObject({
      bezirkCode: "C03",
    });
  });
});

describe("buildPerfGapOrderBy", () => {
  test("orders by gap desc with stable name/personKey tiebreaks", () => {
    expect(buildPerfGapOrderBy()).toEqual([
      { dwzPerfGap: "desc" },
      { name: "asc" },
      { personKey: "asc" },
    ]);
  });
});
