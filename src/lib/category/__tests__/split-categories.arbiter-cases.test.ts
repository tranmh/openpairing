/**
 * Arbiter cases: which categories (with their category prizes, D6.3) a part
 * of a split keeps. Rule: every category that takes at least one player of
 * the part, in the original's order; with a split by category, the part's
 * own category is left out (it would repeat the part's ranking).
 */
import { describe, test, expect } from "vitest";
import { categoriesForSplitPart, splitPlayersByCategory, SPLIT_OTHER_GROUP, type SplitCategory } from "../split";

type Cat = SplitCategory & { priority: number; prizeAmounts: number[] };

function player(over: Partial<{ birthYear: number; rating: number; sex: string; grade: string }> = {}) {
  return {
    birthDate: over.birthYear ? new Date(Date.UTC(over.birthYear, 0, 1)) : null,
    ratingNational: over.rating ?? 0,
    ratingInternational: 0,
    sex: over.sex ?? null,
    klassenstufe: over.grade ?? null,
  };
}

const U10: Cat = { type: "AGE", name: "U10", maxValue: 2017, minValue: null, genderFilter: null, priority: 1, prizeAmounts: [50, 30] };
const U14: Cat = { type: "AGE", name: "U14", maxValue: 2013, minValue: null, genderFilter: null, priority: 2, prizeAmounts: [40] };
const WOMEN: Cat = { type: "RATING", name: "Women", maxValue: 9999, minValue: null, genderFilter: "F", priority: 3, prizeAmounts: [60] };
const S50: Cat = { type: "AGE_MIN", name: "S50", maxValue: 1976, minValue: null, genderFilter: null, priority: 4, prizeAmounts: [] };
const U1600: Cat = { type: "RATING", name: "U1600", maxValue: 1600, minValue: 1, genderFilter: null, priority: 5, prizeAmounts: [25] };
const GRADE34: Cat = { type: "GRADE", name: "Kl 3-4", maxValue: 4, minValue: 3, genderFilter: null, priority: 6, prizeAmounts: [20] };
const ALL = [U10, U14, WOMEN, S50, U1600, GRADE34];
const names = (cs: Cat[]) => cs.map((c) => c.name);

describe("categoriesForSplitPart", () => {
  test("a part with a U10 girl keeps U10, U14 (born ≥ 2013 too), Women, not S50", () => {
    const part = [player({ birthYear: 2018, sex: "F", rating: 1100 })];
    expect(names(categoriesForSplitPart(part, ALL, "NATIONAL_RATING"))).toEqual(["U10", "U14", "Women", "U1600"]);
  });

  test("a part of adults only keeps S50 / Women / U1600 that someone fits, never the youth categories", () => {
    const part = [player({ birthYear: 1970, rating: 1800 }), player({ birthYear: 1990, sex: "F", rating: 2100 })];
    expect(names(categoriesForSplitPart(part, ALL, "NATIONAL_RATING"))).toEqual(["Women", "S50"]);
  });

  test("the prize amounts travel unchanged with each kept category", () => {
    const part = [player({ birthYear: 2018, sex: "F", rating: 1100 })];
    const kept = categoriesForSplitPart(part, ALL, "NATIONAL_RATING");
    expect(kept.find((c) => c.name === "U10")!.prizeAmounts).toEqual([50, 30]);
    expect(kept.find((c) => c.name === "Women")!.prizeAmounts).toEqual([60]);
  });

  test("a category without prizes is kept too (category standings)", () => {
    const part = [player({ birthYear: 1960 })];
    expect(names(categoriesForSplitPart(part, ALL, "NATIONAL_RATING"))).toEqual(["S50"]);
  });

  test("the part's own category is left out when it was split by category", () => {
    const part = [player({ birthYear: 2018, sex: "F", rating: 1100 })];
    expect(names(categoriesForSplitPart(part, ALL, "NATIONAL_RATING", "U10"))).toEqual(["U14", "Women", "U1600"]);
  });

  test("unrated players are not in a band starting at 1", () => {
    const part = [player({ birthYear: 1990, rating: 0 })];
    expect(names(categoriesForSplitPart(part, ALL, "NATIONAL_RATING"))).toEqual([]);
  });

  test("an unrated player is inside an open-below rating band", () => {
    const open: Cat = { ...U1600, name: "U1600 open", minValue: null };
    expect(names(categoriesForSplitPart([player({ rating: 0 })], [open], "NATIONAL_RATING"))).toEqual(["U1600 open"]);
  });

  test("a grade category needs the player's school grade", () => {
    expect(names(categoriesForSplitPart([player({ grade: "3a" })], ALL, "NATIONAL_RATING"))).toEqual(["Kl 3-4"]);
    expect(names(categoriesForSplitPart([player({ grade: "5" })], ALL, "NATIONAL_RATING"))).toEqual([]);
    expect(names(categoriesForSplitPart([player()], ALL, "NATIONAL_RATING"))).toEqual([]);
  });

  test("an empty part keeps nothing; no categories keeps nothing", () => {
    expect(categoriesForSplitPart([], ALL, "NATIONAL_RATING")).toEqual([]);
    expect(categoriesForSplitPart([player({ birthYear: 2018 })], [], "NATIONAL_RATING")).toEqual([]);
  });

  test("the original's order is kept", () => {
    const part = [player({ birthYear: 2018, sex: "F", rating: 1100, grade: "3" })];
    expect(names(categoriesForSplitPart(part, [GRADE34, WOMEN, U10], "NATIONAL_RATING"))).toEqual(["Kl 3-4", "Women", "U10"]);
  });

  test("the rating used follows the sorting display (international)", () => {
    const p = { ...player(), ratingNational: 1500, ratingInternational: 1700 };
    const band: Cat = { ...U1600, minValue: null };
    expect(names(categoriesForSplitPart([p], [band], "NATIONAL_RATING"))).toEqual(["U1600"]);
    expect(names(categoriesForSplitPart([p], [band], "INTERNATIONAL_RATING"))).toEqual([]);
  });
});

describe("whole split by category: what each part keeps", () => {
  const players = [
    player({ birthYear: 2018, sex: "F", rating: 1000 }), // U10 girl
    player({ birthYear: 2016, rating: 1200 }), // U10? no: 2016 < 2017 → U14
    player({ birthYear: 1970, rating: 1900 }), // S50
    player({ birthYear: 1995, sex: "F", rating: 2000 }), // Women
    player({ birthYear: 1995, rating: 2200 }), // nobody → Other
  ];
  const cats = [U10, U14, WOMEN, S50];
  const groups = splitPlayersByCategory(players, cats, "NATIONAL_RATING");
  const kept = (name: string) =>
    names(categoriesForSplitPart(groups.get(name)!, cats, "NATIONAL_RATING", name === SPLIT_OTHER_GROUP ? null : name));

  test("the groups", () => {
    expect([...groups.keys()]).toEqual(["U10", "U14", "Women", "S50", SPLIT_OTHER_GROUP]);
  });
  test("part U10 keeps U14 (a U10 child is also U14) and Women, not U10 itself", () => {
    expect(kept("U10")).toEqual(["U14", "Women"]);
  });
  test("part U14 keeps nothing (its player is in no other category)", () => {
    expect(kept("U14")).toEqual([]);
  });
  test("part Women keeps nothing else; part S50 nothing else", () => {
    expect(kept("Women")).toEqual([]);
    expect(kept("S50")).toEqual([]);
  });
  test("part Other keeps no category: nobody in it fits one", () => {
    expect(kept(SPLIT_OTHER_GROUP)).toEqual([]);
  });
});
