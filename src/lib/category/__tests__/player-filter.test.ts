import { describe, test, expect } from "vitest";
import {
  selectPlayersForFilter,
  buildFilterOptions,
  isMissingDwzData,
  isMissingEloData,
  type FilterablePlayer,
  type FilterableCategory,
} from "../player-filter";

function p(overrides: Partial<FilterablePlayer> & { id: string }): FilterablePlayer {
  return {
    id: overrides.id,
    group: overrides.group ?? null,
    birthDate: overrides.birthDate ?? null,
    federation: overrides.federation ?? null,
    ratingNational: overrides.ratingNational ?? 0,
    ratingInternational: overrides.ratingInternational ?? 0,
  };
}

const u20: FilterableCategory = {
  id: "cat-u20",
  type: "AGE",
  name: "U20",
  maxValue: 2007, // 2026 - 20 + 1
};
const u12: FilterableCategory = {
  id: "cat-u12",
  type: "AGE",
  name: "U12",
  maxValue: 2015,
};
const senior50: FilterableCategory = {
  id: "cat-s50",
  type: "AGE_MIN",
  name: "Senior 50+",
  maxValue: 1976,
};
const u1600: FilterableCategory = {
  id: "cat-u1600",
  type: "RATING",
  name: "U1600",
  maxValue: 1600,
};

describe("selectPlayersForFilter", () => {
  const players = [
    p({ id: "young", birthDate: "2010-05-01", ratingNational: 1400, group: "A" }),
    p({ id: "older", birthDate: "2000-05-01", ratingNational: 1800, group: "B" }),
    p({ id: "senior", birthDate: "1970-03-15", ratingNational: 2100, group: null }),
    p({ id: "child", birthDate: "2016-01-01", ratingNational: 1100, group: "A" }),
    p({ id: "nodate", birthDate: null, ratingNational: 1500, group: "C" }),
  ];

  test("'all' returns input unchanged", () => {
    const result = selectPlayersForFilter(players, "all", [u20], "NATIONAL_RATING");
    expect(result).toBe(players);
  });

  test("'cat:<id>' with AGE category filters by birth year", () => {
    const result = selectPlayersForFilter(
      players,
      "cat:cat-u20",
      [u20],
      "NATIONAL_RATING",
    );
    expect(result.map((x) => x.id).sort()).toEqual(["child", "young"]);
  });

  test("'cat:<id>' with U12 includes only the youngest", () => {
    const result = selectPlayersForFilter(
      players,
      "cat:cat-u12",
      [u12],
      "NATIONAL_RATING",
    );
    expect(result.map((x) => x.id)).toEqual(["child"]);
  });

  test("'cat:<id>' with AGE_MIN (senior) filters by lower bound", () => {
    const result = selectPlayersForFilter(
      players,
      "cat:cat-s50",
      [senior50],
      "NATIONAL_RATING",
    );
    expect(result.map((x) => x.id)).toEqual(["senior"]);
  });

  test("'cat:<id>' with RATING uses sortingDisplay-resolved rating", () => {
    const players2 = [
      p({ id: "natlow", ratingNational: 1500, ratingInternational: 1900 }),
      p({ id: "nathigh", ratingNational: 1700, ratingInternational: 1100 }),
    ];
    // NATIONAL_RATING: nat ratings used (1500, 1700) → only 1500 < 1600
    const r1 = selectPlayersForFilter(players2, "cat:cat-u1600", [u1600], "NATIONAL_RATING");
    expect(r1.map((x) => x.id)).toEqual(["natlow"]);
    // INTERNATIONAL_RATING: int ratings used (1900, 1100) → only 1100 < 1600
    const r2 = selectPlayersForFilter(players2, "cat:cat-u1600", [u1600], "INTERNATIONAL_RATING");
    expect(r2.map((x) => x.id)).toEqual(["nathigh"]);
  });

  test("'grp:<value>' filters by exact Player.group match", () => {
    const result = selectPlayersForFilter(players, "grp:A", [], "NATIONAL_RATING");
    expect(result.map((x) => x.id).sort()).toEqual(["child", "young"]);
  });

  test("'grp:<value>' returns empty array when no players match", () => {
    const result = selectPlayersForFilter(players, "grp:Z", [], "NATIONAL_RATING");
    expect(result).toEqual([]);
  });

  test("'cat:<missing-id>' falls back to 'all'", () => {
    const result = selectPlayersForFilter(
      players,
      "cat:does-not-exist",
      [u20],
      "NATIONAL_RATING",
    );
    expect(result).toBe(players);
  });

  test("unknown filter prefix falls back to 'all'", () => {
    const result = selectPlayersForFilter(players, "weird:foo", [u20], "NATIONAL_RATING");
    expect(result).toBe(players);
  });

  test("AGE category excludes players without birthDate", () => {
    const result = selectPlayersForFilter(players, "cat:cat-u20", [u20], "NATIONAL_RATING");
    expect(result.find((x) => x.id === "nodate")).toBeUndefined();
  });
});

describe("missing-data predicates", () => {
  describe("isMissingDwzData", () => {
    test("false when both birthDate and federation present", () => {
      expect(
        isMissingDwzData(p({ id: "x", birthDate: "1990-01-01", federation: "GER" })),
      ).toBe(false);
    });
    test("true when birthDate missing", () => {
      expect(
        isMissingDwzData(p({ id: "x", birthDate: null, federation: "GER" })),
      ).toBe(true);
    });
    test("true when federation missing", () => {
      expect(
        isMissingDwzData(p({ id: "x", birthDate: "1990-01-01", federation: null })),
      ).toBe(true);
    });
    test("true when federation is empty string", () => {
      expect(
        isMissingDwzData(p({ id: "x", birthDate: "1990-01-01", federation: "" })),
      ).toBe(true);
    });
  });

  describe("isMissingEloData", () => {
    test("false when birthDate, federation and a positive intl rating present", () => {
      expect(
        isMissingEloData(
          p({ id: "x", birthDate: "1990-01-01", federation: "GER", ratingInternational: 2100 }),
        ),
      ).toBe(false);
    });
    test("true when international rating is zero", () => {
      expect(
        isMissingEloData(
          p({ id: "x", birthDate: "1990-01-01", federation: "GER", ratingInternational: 0 }),
        ),
      ).toBe(true);
    });
    test("true when birthDate missing even if rating present", () => {
      expect(
        isMissingEloData(
          p({ id: "x", birthDate: null, federation: "GER", ratingInternational: 2100 }),
        ),
      ).toBe(true);
    });
    test("true when federation missing even if rating present", () => {
      expect(
        isMissingEloData(
          p({ id: "x", birthDate: "1990-01-01", federation: null, ratingInternational: 2100 }),
        ),
      ).toBe(true);
    });
  });
});

describe("selectPlayersForFilter — missing-data filters", () => {
  const players = [
    p({ id: "complete", birthDate: "1990-01-01", federation: "GER", ratingInternational: 2000 }),
    p({ id: "noDate", birthDate: null, federation: "GER", ratingInternational: 2000 }),
    p({ id: "noFed", birthDate: "1990-01-01", federation: null, ratingInternational: 2000 }),
    p({ id: "noElo", birthDate: "1990-01-01", federation: "GER", ratingInternational: 0 }),
  ];

  test("'missing:dwz' selects players lacking birthDate or federation", () => {
    const r = selectPlayersForFilter(players, "missing:dwz", [], "NATIONAL_RATING");
    expect(r.map((x) => x.id).sort()).toEqual(["noDate", "noFed"]);
  });

  test("'missing:elo' selects players lacking birthDate, federation, or intl rating", () => {
    const r = selectPlayersForFilter(players, "missing:elo", [], "NATIONAL_RATING");
    expect(r.map((x) => x.id).sort()).toEqual(["noDate", "noElo", "noFed"]);
  });
});

describe("buildFilterOptions", () => {
  test("returns empty when nothing configured", () => {
    const r = buildFilterOptions([], [], []);
    expect(r.categories).toEqual([]);
    expect(r.groups).toEqual([]);
  });

  test("returns categories alone when no manual groups exist", () => {
    const r = buildFilterOptions([u20, u12], [], []);
    expect(r.categories).toEqual([u20, u12]);
    expect(r.groups).toEqual([]);
  });

  test("returns Tournament.ageGroups in original order", () => {
    const r = buildFilterOptions([], ["Open", "Senior", "Youth"], []);
    expect(r.groups).toEqual(["Open", "Senior", "Youth"]);
  });

  test("includes distinct Player.group values not already in ageGroups", () => {
    const players = [
      p({ id: "a", group: "A" }),
      p({ id: "b", group: "B" }),
      p({ id: "c", group: "A" }),
      p({ id: "d", group: null }),
    ];
    const r = buildFilterOptions([], [], players);
    expect(r.groups.sort()).toEqual(["A", "B"]);
  });

  test("merges ageGroups + distinct Player.group, preserving ageGroups order", () => {
    const players = [
      p({ id: "a", group: "A" }),
      p({ id: "b", group: "Open" }),
    ];
    const r = buildFilterOptions([], ["Open", "Senior"], players);
    expect(r.groups).toEqual(["Open", "Senior", "A"]);
  });

  test("dedups: drops manual group whose name matches a CategoryConfig name", () => {
    const players = [p({ id: "a", group: "U20" })];
    const r = buildFilterOptions([u20], ["U20", "Open"], players);
    expect(r.categories).toEqual([u20]);
    expect(r.groups).toEqual(["Open"]);
  });

  test("dedup is case-sensitive", () => {
    const r = buildFilterOptions([u20], ["u20"], []);
    expect(r.groups).toEqual(["u20"]);
  });
});
