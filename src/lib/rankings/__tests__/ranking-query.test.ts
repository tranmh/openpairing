import { describe, test, expect } from "vitest";
import {
  buildRankingWhere,
  buildRankingOrderBy,
  RATING_COLUMN,
} from "../ranking-query";

describe("buildRankingWhere", () => {
  test("default: active-only with a non-null rating of the requested type", () => {
    expect(buildRankingWhere({ type: "DWZ" })).toEqual({
      dwz: { not: null },
      active: true,
    });
    expect(buildRankingWhere({ type: "FIDE_BLITZ" })).toEqual({
      fideBlitz: { not: null },
      active: true,
    });
  });

  test("includeInactive drops the active filter but keeps the rating guard", () => {
    expect(buildRankingWhere({ type: "DWZ", includeInactive: true })).toEqual({
      dwz: { not: null },
    });
  });

  test("facet filters map to columns; city matches case-insensitively", () => {
    expect(
      buildRankingWhere({
        type: "DWZ",
        federation: "GER",
        state: "Bayern",
        city: "münchen",
        clubSlug: "sc-aktiv",
        sex: "F",
      }),
    ).toEqual({
      dwz: { not: null },
      active: true,
      federation: "GER",
      state: "Bayern",
      city: { equals: "münchen", mode: "insensitive" },
      clubSlug: "sc-aktiv",
      sex: "F",
    });
  });

  test("age brackets become one-sided birthYear ranges against referenceYear", () => {
    expect(
      buildRankingWhere({ type: "DWZ", ageBracket: "U14", referenceYear: 2026 })
        .birthYear,
    ).toEqual({ gte: 2013 });
    expect(
      buildRankingWhere({ type: "DWZ", ageBracket: "S65", referenceYear: 2026 })
        .birthYear,
    ).toEqual({ lte: 1961 });
  });
});

describe("buildRankingOrderBy", () => {
  test("sorts by the type's rating column desc with stable tiebreaks", () => {
    for (const [type, column] of Object.entries(RATING_COLUMN)) {
      expect(
        buildRankingOrderBy(type as keyof typeof RATING_COLUMN),
      ).toEqual([{ [column]: "desc" }, { name: "asc" }, { personKey: "asc" }]);
    }
  });
});
