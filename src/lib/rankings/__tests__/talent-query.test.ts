import { describe, test, expect } from "vitest";
import { buildTalentWhere, buildTalentOrderBy } from "../talent-query";
import { PERCENTILE_COLUMN, DELTA_COLUMN } from "../ranking-query";

describe("buildTalentWhere", () => {
  test("default: active youth (U25) with a materialized delta of the type", () => {
    expect(buildTalentWhere({ type: "DWZ", referenceYear: 2026 })).toEqual({
      active: true,
      dwzPercentileDelta12m: { not: null },
      birthYear: { gte: 2002 },
    });
  });

  test("narrower bracket tightens the birth-year range", () => {
    expect(
      buildTalentWhere({ type: "DWZ", ageBracket: "U14", referenceYear: 2026 })
        .birthYear,
    ).toEqual({ gte: 2013 });
  });

  test("the delta column follows the rating type", () => {
    expect(
      buildTalentWhere({ type: "FIDE_BLITZ", referenceYear: 2026 }),
    ).toMatchObject({ fideBlitzPercentileDelta12m: { not: null } });
  });

  test("the window selects the delta horizon column", () => {
    expect(
      buildTalentWhere({ type: "DWZ", window: "1m", referenceYear: 2026 }),
    ).toMatchObject({ dwzPercentileDelta1m: { not: null } });
    expect(
      buildTalentWhere({ type: "DWZ", window: "6m", referenceYear: 2026 }),
    ).toMatchObject({ dwzPercentileDelta6m: { not: null } });
  });

  test("state and sex filters pass through", () => {
    expect(
      buildTalentWhere({
        type: "DWZ",
        state: "Bayern",
        sex: "F",
        referenceYear: 2026,
      }),
    ).toMatchObject({ state: "Bayern", sex: "F" });
  });

  test("lv maps to the resolved lvCode column", () => {
    expect(
      buildTalentWhere({ type: "DWZ", lv: "C00", referenceYear: 2026 }),
    ).toMatchObject({ lvCode: "C00" });
  });

  test("bezirk maps to the resolved bezirkCode column", () => {
    expect(
      buildTalentWhere({ type: "DWZ", bezirk: "C03", referenceYear: 2026 }),
    ).toMatchObject({ bezirkCode: "C03" });
  });
});

describe("buildTalentOrderBy", () => {
  test("orders by delta desc with the stable rankings tiebreaks (default 12m)", () => {
    expect(buildTalentOrderBy("DWZ")).toEqual([
      { dwzPercentileDelta12m: "desc" },
      { name: "asc" },
      { personKey: "asc" },
    ]);
    expect(buildTalentOrderBy("FIDE_RAPID")[0]).toEqual({
      fideRapidPercentileDelta12m: "desc",
    });
  });

  test("the window picks the horizon column", () => {
    expect(buildTalentOrderBy("DWZ", "3m")[0]).toEqual({
      dwzPercentileDelta3m: "desc",
    });
  });
});

describe("column maps", () => {
  test("percentile covers all four rating types", () => {
    expect(PERCENTILE_COLUMN).toEqual({
      DWZ: "dwzPercentile",
      FIDE_STANDARD: "fideStdPercentile",
      FIDE_RAPID: "fideRapidPercentile",
      FIDE_BLITZ: "fideBlitzPercentile",
    });
  });

  test("delta covers 4 windows × 4 types", () => {
    expect(DELTA_COLUMN["1m"].DWZ).toBe("dwzPercentileDelta1m");
    expect(DELTA_COLUMN["3m"].FIDE_STANDARD).toBe("fideStdPercentileDelta3m");
    expect(DELTA_COLUMN["6m"].FIDE_RAPID).toBe("fideRapidPercentileDelta6m");
    expect(DELTA_COLUMN["12m"].FIDE_BLITZ).toBe("fideBlitzPercentileDelta12m");
  });
});
