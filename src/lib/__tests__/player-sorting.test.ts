import { describe, test, expect } from "vitest";
import {
  DEFAULT_SORTING_DISPLAY,
  FIDE_TITLE_ORDER,
  fideTitleRank,
  getSortKey,
  isSortedByRating,
} from "../player-sorting";

type TestPlayer = {
  title?: string | null;
  ratingNational: number;
  ratingInternational: number;
  name: string;
  startingRank: number;
};

function player(
  overrides: Partial<TestPlayer> & { startingRank: number }
): TestPlayer {
  return {
    ratingNational: 0,
    ratingInternational: 0,
    name: "Anon",
    ...overrides,
  };
}

describe("getSortKey", () => {
  test("NATIONAL_RATING sorts by national desc then name asc", () => {
    const key = getSortKey("NATIONAL_RATING");
    expect(key({ ratingNational: 2000, ratingInternational: 0, name: "Bob" })).toEqual([
      -2000,
      8,
      "Bob",
    ]);
  });

  test("NATIONAL_RATING_ONLY behaves same as NATIONAL_RATING", () => {
    expect(
      getSortKey("NATIONAL_RATING_ONLY")({
        ratingNational: 1800,
        ratingInternational: 0,
        name: "A",
      })
    ).toEqual([-1800, 8, "A"]);
  });

  test("INTERNATIONAL_RATING sorts by international desc", () => {
    const key = getSortKey("INTERNATIONAL_RATING");
    expect(key({ ratingNational: 0, ratingInternational: 2400, name: "X" })).toEqual([
      -2400,
      8,
      "X",
    ]);
  });

  test("INTERNATIONAL_RATING_ONLY behaves same as INTERNATIONAL_RATING", () => {
    const key = getSortKey("INTERNATIONAL_RATING_ONLY");
    expect(key({ ratingNational: 0, ratingInternational: 2100, name: "Y" })).toEqual([
      -2100,
      8,
      "Y",
    ]);
  });

  test("INT_THEN_NAT_RATING uses international, then national as tiebreak", () => {
    const key = getSortKey("INT_THEN_NAT_RATING");
    expect(
      key({ ratingNational: 1900, ratingInternational: 2200, name: "Z" })
    ).toEqual([-2200, 8, -1900, "Z"]);
  });

  test("NAT_THEN_INT_RATING uses national, then international as tiebreak", () => {
    const key = getSortKey("NAT_THEN_INT_RATING");
    expect(
      key({ ratingNational: 1900, ratingInternational: 2200, name: "Z" })
    ).toEqual([-1900, 8, -2200, "Z"]);
  });

  test("INT_THEN_NAT_RATING falls back to the national rating for Elo-less players (FIDE precedence: Rapid/Blitz-Elo → Standard-Elo → DWZ)", () => {
    // getPlayerRating (pairing engine + display) already coalesces
    // int-else-nat for this mode; the sort key must agree, or the resort
    // button seeds a 2200-DWZ player without Elo at the very bottom.
    const key = getSortKey("INT_THEN_NAT_RATING");
    const eloLess = key({ ratingNational: 2200, ratingInternational: 0, name: "A" });
    const withElo = key({ ratingNational: 0, ratingInternational: 2000, name: "B" });
    expect(eloLess[0]).toBe(-2200);
    expect(withElo[0]).toBe(-2000);
    // 2200 DWZ seeds above 2000 Elo:
    expect(
      isSortedByRating(
        [
          { ratingNational: 2200, ratingInternational: 0, name: "A", startingRank: 1 },
          { ratingNational: 0, ratingInternational: 2000, name: "B", startingRank: 2 },
        ],
        "INT_THEN_NAT_RATING"
      )
    ).toBe(true);
  });

  test("NAT_THEN_INT_RATING falls back to the international rating for DWZ-less players", () => {
    const key = getSortKey("NAT_THEN_INT_RATING");
    const dwzLess = key({ ratingNational: 0, ratingInternational: 2100, name: "A" });
    expect(dwzLess[0]).toBe(-2100);
  });

  test("RATING_MAX uses max of national and international", () => {
    const key = getSortKey("RATING_MAX");
    expect(
      key({ ratingNational: 1900, ratingInternational: 2200, name: "Z" })
    ).toEqual([-2200, 8, "Z"]);
    expect(
      key({ ratingNational: 2500, ratingInternational: 0, name: "W" })
    ).toEqual([-2500, 8, "W"]);
  });

  test("unknown sortingDisplay falls back to DEFAULT_SORTING_DISPLAY (NAT_THEN_INT_RATING)", () => {
    expect(DEFAULT_SORTING_DISPLAY).toBe("NAT_THEN_INT_RATING");
    const key = getSortKey("SOMETHING_WEIRD");
    const fallback = getSortKey(DEFAULT_SORTING_DISPLAY);
    for (const p of [
      { ratingNational: 1500, ratingInternational: 2400, name: "F" },
      { ratingNational: 0, ratingInternational: 2400, name: "G", title: "IM" },
    ]) {
      expect(key(p)).toEqual(fallback(p));
    }
    // DWZ-less player falls back to the Elo, as NAT_THEN_INT_RATING does.
    expect(
      key({ ratingNational: 0, ratingInternational: 2400, name: "G" })[0]
    ).toBe(-2400);
  });
});

describe("isSortedByRating", () => {
  test("empty list is sorted (vacuously)", () => {
    expect(isSortedByRating([], "NATIONAL_RATING")).toBe(true);
  });

  test("single player is sorted", () => {
    expect(
      isSortedByRating(
        [player({ startingRank: 1, ratingNational: 1500, name: "A" })],
        "NATIONAL_RATING"
      )
    ).toBe(true);
  });

  test("correctly sorted by NATIONAL_RATING returns true", () => {
    const players = [
      player({ startingRank: 1, ratingNational: 2200, name: "Alpha" }),
      player({ startingRank: 2, ratingNational: 2000, name: "Bravo" }),
      player({ startingRank: 3, ratingNational: 1800, name: "Charlie" }),
    ];
    expect(isSortedByRating(players, "NATIONAL_RATING")).toBe(true);
  });

  test("one inversion returns false", () => {
    const players = [
      player({ startingRank: 1, ratingNational: 1800, name: "A" }),
      player({ startingRank: 2, ratingNational: 2200, name: "B" }),
      player({ startingRank: 3, ratingNational: 2000, name: "C" }),
    ];
    expect(isSortedByRating(players, "NATIONAL_RATING")).toBe(false);
  });

  test("tied ratings sorted by name ascending returns true", () => {
    const players = [
      player({ startingRank: 1, ratingNational: 2000, name: "Alice" }),
      player({ startingRank: 2, ratingNational: 2000, name: "Bob" }),
      player({ startingRank: 3, ratingNational: 2000, name: "Charlie" }),
    ];
    expect(isSortedByRating(players, "NATIONAL_RATING")).toBe(true);
  });

  test("tied ratings with names in wrong order returns false", () => {
    const players = [
      player({ startingRank: 1, ratingNational: 2000, name: "Charlie" }),
      player({ startingRank: 2, ratingNational: 2000, name: "Alice" }),
    ];
    expect(isSortedByRating(players, "NATIONAL_RATING")).toBe(false);
  });

  test("detects unsorted list given in scrambled startingRank order", () => {
    // Input order shouldn't matter — we sort by startingRank internally
    const players = [
      player({ startingRank: 3, ratingNational: 2000, name: "C" }),
      player({ startingRank: 1, ratingNational: 1500, name: "A" }),
      player({ startingRank: 2, ratingNational: 1800, name: "B" }),
    ];
    expect(isSortedByRating(players, "NATIONAL_RATING")).toBe(false);
  });

  test("respects INTERNATIONAL_RATING", () => {
    const players = [
      player({
        startingRank: 1,
        ratingNational: 1000,
        ratingInternational: 2400,
        name: "GM",
      }),
      player({
        startingRank: 2,
        ratingNational: 2500,
        ratingInternational: 2200,
        name: "IM",
      }),
    ];
    expect(isSortedByRating(players, "INTERNATIONAL_RATING")).toBe(true);
    expect(isSortedByRating(players, "NATIONAL_RATING")).toBe(false);
  });

  test("respects RATING_MAX", () => {
    const players = [
      player({
        startingRank: 1,
        ratingNational: 1800,
        ratingInternational: 2400,
        name: "A",
      }),
      player({
        startingRank: 2,
        ratingNational: 2200,
        ratingInternational: 0,
        name: "B",
      }),
      player({
        startingRank: 3,
        ratingNational: 2000,
        ratingInternational: 1900,
        name: "C",
      }),
    ];
    expect(isSortedByRating(players, "RATING_MAX")).toBe(true);
  });

  test("respects INT_THEN_NAT_RATING with tiebreak", () => {
    const players = [
      player({
        startingRank: 1,
        ratingNational: 2100,
        ratingInternational: 2200,
        name: "A",
      }),
      player({
        startingRank: 2,
        ratingNational: 2000,
        ratingInternational: 2200,
        name: "B",
      }),
    ];
    expect(isSortedByRating(players, "INT_THEN_NAT_RATING")).toBe(true);
  });

  test("INT_THEN_NAT_RATING inversion on national tiebreak returns false", () => {
    const players = [
      player({
        startingRank: 1,
        ratingNational: 2000,
        ratingInternational: 2200,
        name: "A",
      }),
      player({
        startingRank: 2,
        ratingNational: 2100,
        ratingInternational: 2200,
        name: "B",
      }),
    ];
    expect(isSortedByRating(players, "INT_THEN_NAT_RATING")).toBe(false);
  });
});

describe("FIDE title tiebreak (C.04.2 initial order: rating → title → name)", () => {
  test("title precedence is GM, IM, WGM, FM, WIM, CM, WFM, WCM, untitled", () => {
    expect([...FIDE_TITLE_ORDER]).toEqual([
      "GM", "IM", "WGM", "FM", "WIM", "CM", "WFM", "WCM",
    ]);
    expect(fideTitleRank("GM")).toBe(0);
    expect(fideTitleRank("WCM")).toBe(7);
    expect(fideTitleRank(null)).toBe(8);
    expect(fideTitleRank(undefined)).toBe(8);
    expect(fideTitleRank("")).toBe(8);
    // Arbiter / unknown titles do not rank.
    expect(fideTitleRank("IA")).toBe(8);
    // Tolerant of case and stray whitespace in imported data.
    expect(fideTitleRank(" im ")).toBe(1);
  });

  test("equal rating: titled player ranks above untitled even if the name sorts later", () => {
    const players = [
      player({ startingRank: 1, ratingNational: 2300, name: "Zimmer", title: "FM" }),
      player({ startingRank: 2, ratingNational: 2300, name: "Adler" }),
    ];
    expect(isSortedByRating(players, "NATIONAL_RATING")).toBe(true);
    // The reverse order (alphabetical only) is no longer considered sorted.
    expect(
      isSortedByRating(
        [
          player({ startingRank: 1, ratingNational: 2300, name: "Adler" }),
          player({ startingRank: 2, ratingNational: 2300, name: "Zimmer", title: "FM" }),
        ],
        "NATIONAL_RATING"
      )
    ).toBe(false);
  });

  test("WGM ranks above FM, FM above WIM at equal rating", () => {
    expect(
      isSortedByRating(
        [
          player({ startingRank: 1, ratingInternational: 2350, name: "C", title: "WGM" }),
          player({ startingRank: 2, ratingInternational: 2350, name: "B", title: "FM" }),
          player({ startingRank: 3, ratingInternational: 2350, name: "A", title: "WIM" }),
        ],
        "INTERNATIONAL_RATING"
      )
    ).toBe(true);
  });

  test("rating still dominates the title", () => {
    expect(
      isSortedByRating(
        [
          player({ startingRank: 1, ratingNational: 2400, name: "B" }),
          player({ startingRank: 2, ratingNational: 2300, name: "A", title: "GM" }),
        ],
        "NATIONAL_RATING"
      )
    ).toBe(true);
  });

  test("THEN modes: title decides before the secondary rating", () => {
    // Same effective rating (2200 national), different secondary Elo.
    const titled = { ratingNational: 2200, ratingInternational: 1900, name: "B", title: "CM" };
    const untitled = { ratingNational: 2200, ratingInternational: 2150, name: "A" };
    const key = getSortKey("NAT_THEN_INT_RATING");
    expect(key(titled)[1]).toBeLessThan(key(untitled)[1] as number);
    expect(
      isSortedByRating(
        [
          { ...titled, startingRank: 1 },
          { ...untitled, startingRank: 2 },
        ],
        "NAT_THEN_INT_RATING"
      )
    ).toBe(true);
  });
});
