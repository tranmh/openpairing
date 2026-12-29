import { describe, test, expect } from "vitest";
import {
  selectPlayersForFilter,
  buildFilterOptions,
  type FilterablePlayer,
  type FilterableCategory,
} from "../player-filter";

function p(
  overrides: Partial<FilterablePlayer> & { id: string },
): FilterablePlayer {
  return {
    id: overrides.id,
    group: overrides.group ?? null,
    birthDate: overrides.birthDate ?? null,
    federation: overrides.federation ?? null,
    ratingNational: overrides.ratingNational ?? 0,
    ratingInternational: overrides.ratingInternational ?? 0,
    sex: overrides.sex ?? null,
  };
}

describe("selectPlayersForFilter — gender-filtered categories", () => {
  const wu1600: FilterableCategory = {
    id: "cat-wu1600",
    type: "RATING",
    name: "WU1600",
    maxValue: 1600,
    genderFilter: "F",
  };

  const players = [
    p({ id: "f-low", ratingNational: 1400, sex: "F" }),
    p({ id: "m-low", ratingNational: 1400, sex: "M" }),
    p({ id: "unknown-low", ratingNational: 1400, sex: null }),
    p({ id: "f-high", ratingNational: 1900, sex: "F" }),
  ];

  test("passes Player.sex through to the predicate (F-only rating category)", () => {
    const result = selectPlayersForFilter(
      players,
      "cat:cat-wu1600",
      [wu1600],
      "NATIONAL_RATING",
    );
    // Male fails the gender filter; null sex is excluded under any non-null
    // filter; f-high fails the rating cap.
    expect(result.map((x) => x.id)).toEqual(["f-low"]);
  });
});

describe("selectPlayersForFilter — fallbacks", () => {
  const players = [p({ id: "a" }), p({ id: "b" })];

  test("'missing:<unknown-kind>' falls back to the full list", () => {
    expect(
      selectPlayersForFilter(players, "missing:fide-title", [], "NATIONAL_RATING"),
    ).toBe(players);
  });

  test("'grp:' with empty value matches nobody (group null !== '')", () => {
    expect(
      selectPlayersForFilter(players, "grp:", [], "NATIONAL_RATING"),
    ).toEqual([]);
  });
});

describe("buildFilterOptions — dedup edges", () => {
  test("duplicate entries inside Tournament.ageGroups are deduped, first occurrence wins", () => {
    const r = buildFilterOptions([], ["Open", "Senior", "Open"], []);
    expect(r.groups).toEqual(["Open", "Senior"]);
  });

  test("player group equal to an ageGroup is not added twice", () => {
    const players = [p({ id: "a", group: "Open" }), p({ id: "b", group: "Open" })];
    const r = buildFilterOptions([], ["Open"], players);
    expect(r.groups).toEqual(["Open"]);
  });
});
