import { describe, test, expect } from "vitest";
import { compareSortKeys, getSortKey, isSortedByRating } from "../player-sorting";

/**
 * Collation + tie pins for the seeding sort key.
 *
 * The name tiebreak is German collation (DIN 5007-1: ü next to u, case
 * alike), then the code points for names the collator ranks equal (decision
 * D5/7: before, it was raw code point order — "Müller" after "Zug"). The
 * resort route sorts with `compareSortKeys` and the preflight checker
 * (`isSortedByRating`) uses it too, so the checker never flags a list the
 * resorter produced.
 */

type P = { ratingNational: number; ratingInternational: number; name: string };
const p = (name: string, nat = 2000): P => ({
  ratingNational: nat,
  ratingInternational: 0,
  name,
});

describe("name tiebreak collation (German, DIN 5007-1)", () => {
  test("ü sorts with u at equal rating: Müller before Mzz and before Zug", () => {
    const key = getSortKey("NATIONAL_RATING");
    expect(compareSortKeys(key(p("Müller")), key(p("Mzz")))).toBeLessThan(0);
    expect(compareSortKeys(key(p("Müller")), key(p("Zug")))).toBeLessThan(0);
    expect(
      isSortedByRating(
        [
          { ...p("Müller"), startingRank: 1 },
          { ...p("Mzz"), startingRank: 2 },
        ],
        "NATIONAL_RATING",
      ),
    ).toBe(true);
    // The code point order of before (Mzz before Müller) is now unsorted.
    expect(
      isSortedByRating(
        [
          { ...p("Mzz"), startingRank: 1 },
          { ...p("Müller"), startingRank: 2 },
        ],
        "NATIONAL_RATING",
      ),
    ).toBe(false);
  });

  test("case does not decide before the letters do: alice before Bob", () => {
    const key = getSortKey("NATIONAL_RATING");
    expect(compareSortKeys(key(p("alice")), key(p("Bob")))).toBeLessThan(0);
  });

  test("a mixed list sorts by the resort comparator and the checker agrees", () => {
    const names = ["Ärger", "Alice", "Zug", "Müller", "alice", "Ötztal"];
    const key = getSortKey("NATIONAL_RATING");
    const sorted = names
      .map((n) => p(n))
      .sort((a, b) => compareSortKeys(key(a), key(b)))
      .map((pl, i) => ({ ...pl, startingRank: i + 1 }));
    expect(sorted.map((x) => x.name)).toEqual(["alice", "Alice", "Ärger", "Müller", "Ötztal", "Zug"]);
    expect(isSortedByRating(sorted, "NATIONAL_RATING")).toBe(true);
  });
});

describe("ties and missing ratings", () => {
  test("fully identical players (same rating, same name) are 'sorted' in any order", () => {
    const a = { ...p("Doppelganger"), startingRank: 1 };
    const b = { ...p("Doppelganger"), startingRank: 2 };
    expect(isSortedByRating([a, b], "NATIONAL_RATING")).toBe(true);
    expect(isSortedByRating([b, a], "NATIONAL_RATING")).toBe(true);
  });

  test("unrated players (rating 0) tie on rating and fall through to name order", () => {
    const players = [
      { ...p("Anton", 0), startingRank: 1 },
      { ...p("Berta", 0), startingRank: 2 },
    ];
    expect(isSortedByRating(players, "NATIONAL_RATING")).toBe(true);
    expect(
      isSortedByRating(
        [
          { ...p("Berta", 0), startingRank: 1 },
          { ...p("Anton", 0), startingRank: 2 },
        ],
        "NATIONAL_RATING",
      ),
    ).toBe(false);
  });

  test("unrated players sort BELOW rated players (0 is a value, not 'missing')", () => {
    expect(
      isSortedByRating(
        [
          { ...p("Rated", 1200), startingRank: 1 },
          { ...p("Unrated", 0), startingRank: 2 },
        ],
        "NATIONAL_RATING",
      ),
    ).toBe(true);
  });

  test("RATING_MAX treats equal maxima from different sources as a tie", () => {
    const key = getSortKey("RATING_MAX");
    const natOnly = key({ ratingNational: 2100, ratingInternational: 0, name: "A" });
    const intOnly = key({ ratingNational: 0, ratingInternational: 2100, name: "A" });
    expect(natOnly).toEqual(intOnly);
  });

  test("duplicate startingRank values do not crash the checker (degenerate, guarded by unique ranks)", () => {
    const players = [
      { ...p("A", 2200), startingRank: 1 },
      { ...p("B", 2100), startingRank: 1 },
    ];
    expect(isSortedByRating(players, "NATIONAL_RATING")).toBe(true);
  });
});
