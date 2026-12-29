import { describe, test, expect } from "vitest";
import {
  buildTalentIndexWhere,
  buildTalentIndexOrderBy,
} from "../age-adjusted-query";
import { AGE_ADJUSTED_COLUMN } from "../ranking-query";

describe("buildTalentIndexWhere", () => {
  test("default (no bracket): all ages, requires the type's bracket percentile", () => {
    // The leaderboard sorts by percentile, so the percentile column — not the
    // score — is the presence guard, and with no bracket there is no birthYear
    // filter (all ages).
    expect(buildTalentIndexWhere({ type: "DWZ" })).toEqual({
      active: true,
      dwzPercentile: { not: null },
    });
  });

  test("a bracket filter adds a birth-year range (youth or senior)", () => {
    expect(
      buildTalentIndexWhere({
        type: "DWZ",
        ageBracket: "U14",
        referenceYear: 2026,
      }).birthYear,
    ).toEqual({ gte: 2013 });
    expect(
      buildTalentIndexWhere({
        type: "DWZ",
        ageBracket: "S50",
        referenceYear: 2026,
      }).birthYear,
    ).toEqual({ lte: 1976 });
  });

  test("the percentile guard column follows the rating type", () => {
    expect(buildTalentIndexWhere({ type: "FIDE_STANDARD" })).toMatchObject({
      fideStdPercentile: { not: null },
    });
    expect(buildTalentIndexWhere({ type: "FIDE_BLITZ" })).toMatchObject({
      fideBlitzPercentile: { not: null },
    });
  });

  test("state and sex filters pass through", () => {
    expect(
      buildTalentIndexWhere({ type: "DWZ", state: "Bayern", sex: "F" }),
    ).toMatchObject({ state: "Bayern", sex: "F" });
  });

  test("lv maps to the resolved lvCode column", () => {
    expect(buildTalentIndexWhere({ type: "DWZ", lv: "C00" })).toMatchObject({
      lvCode: "C00",
    });
  });

  test("bezirk maps to the resolved bezirkCode column", () => {
    expect(
      buildTalentIndexWhere({ type: "DWZ", bezirk: "C03" }),
    ).toMatchObject({ bezirkCode: "C03" });
  });
});

describe("buildTalentIndexOrderBy", () => {
  test("orders by the age-cohort percentile desc with stable tiebreaks", () => {
    expect(buildTalentIndexOrderBy("DWZ")).toEqual([
      { dwzPercentile: "desc" },
      { name: "asc" },
      { personKey: "asc" },
    ]);
    expect(buildTalentIndexOrderBy("FIDE_RAPID")[0]).toEqual({
      fideRapidPercentile: "desc",
    });
  });
});

describe("age-adjusted column map", () => {
  test("covers all four rating types", () => {
    expect(AGE_ADJUSTED_COLUMN).toEqual({
      DWZ: "dwzAgeAdjusted",
      FIDE_STANDARD: "fideStdAgeAdjusted",
      FIDE_RAPID: "fideRapidAgeAdjusted",
      FIDE_BLITZ: "fideBlitzAgeAdjusted",
    });
  });
});
