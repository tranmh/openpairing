import { describe, test, expect } from "vitest";
import { playerMatchesCategory } from "../predicate";

/**
 * Gender modifier on category predicate.
 *
 * The genderFilter is a MODIFIER composed onto the existing type filter
 * (AGE / AGE_MIN / RATING). When set, the player must match BOTH the
 * type filter AND have `sex === genderFilter`. Player.sex stores DSB/FIDE
 * codes "F" (weiblich) and "M" (männlich).
 *
 * Null sex is treated as "no information" — excluded from any gender-
 * filtered category (we cannot honestly assert a player is in the female
 * category if their sex is unknown).
 */
describe("playerMatchesCategory — gender modifier", () => {
  test("genderFilter='F' includes female players (with rating filter)", () => {
    expect(
      playerMatchesCategory(
        { birthDate: null, rating: 1500, sex: "F" },
        { type: "RATING", maxValue: 9999, genderFilter: "F" },
      ),
    ).toBe(true);
  });

  test("genderFilter='F' excludes male players", () => {
    expect(
      playerMatchesCategory(
        { birthDate: null, rating: 1500, sex: "M" },
        { type: "RATING", maxValue: 9999, genderFilter: "F" },
      ),
    ).toBe(false);
  });

  test("genderFilter='F' excludes players with null/unknown sex", () => {
    expect(
      playerMatchesCategory(
        { birthDate: null, rating: 1500, sex: null },
        { type: "RATING", maxValue: 9999, genderFilter: "F" },
      ),
    ).toBe(false);
  });

  test("genderFilter='M' is the inverse — male included, female excluded", () => {
    expect(
      playerMatchesCategory(
        { birthDate: null, rating: 1500, sex: "M" },
        { type: "RATING", maxValue: 9999, genderFilter: "M" },
      ),
    ).toBe(true);
    expect(
      playerMatchesCategory(
        { birthDate: null, rating: 1500, sex: "F" },
        { type: "RATING", maxValue: 9999, genderFilter: "M" },
      ),
    ).toBe(false);
  });

  test("genderFilter=null/undefined behaves identically to today (no gender filter)", () => {
    // Was: every player below the rating cap matched — including null sex.
    expect(
      playerMatchesCategory(
        { birthDate: null, rating: 1500, sex: null },
        { type: "RATING", maxValue: 1600 },
      ),
    ).toBe(true);
    expect(
      playerMatchesCategory(
        { birthDate: null, rating: 1500, sex: "M" },
        { type: "RATING", maxValue: 1600, genderFilter: null },
      ),
    ).toBe(true);
  });

  test("composition with AGE: only female U18s qualify (born ≥ 2008 + sex='F')", () => {
    // Female, in age range → in
    expect(
      playerMatchesCategory(
        { birthDate: new Date("2010-06-01"), rating: 1500, sex: "F" },
        { type: "AGE", maxValue: 2008, genderFilter: "F" },
      ),
    ).toBe(true);
    // Male, in age range → out (fails gender)
    expect(
      playerMatchesCategory(
        { birthDate: new Date("2010-06-01"), rating: 1500, sex: "M" },
        { type: "AGE", maxValue: 2008, genderFilter: "F" },
      ),
    ).toBe(false);
    // Female, too old → out (fails age)
    expect(
      playerMatchesCategory(
        { birthDate: new Date("2000-06-01"), rating: 1500, sex: "F" },
        { type: "AGE", maxValue: 2008, genderFilter: "F" },
      ),
    ).toBe(false);
    // Female, no birthDate → out (fails age — AGE requires birthDate)
    expect(
      playerMatchesCategory(
        { birthDate: null, rating: 1500, sex: "F" },
        { type: "AGE", maxValue: 2008, genderFilter: "F" },
      ),
    ).toBe(false);
  });

  test("composition with RATING: only female under-N qualify", () => {
    expect(
      playerMatchesCategory(
        { birthDate: null, rating: 1599, sex: "F" },
        { type: "RATING", maxValue: 1600, genderFilter: "F" },
      ),
    ).toBe(true);
    expect(
      playerMatchesCategory(
        { birthDate: null, rating: 1599, sex: "M" },
        { type: "RATING", maxValue: 1600, genderFilter: "F" },
      ),
    ).toBe(false);
    // Rating at/above cap → out (fails rating before sex even considered)
    expect(
      playerMatchesCategory(
        { birthDate: null, rating: 1600, sex: "F" },
        { type: "RATING", maxValue: 1600, genderFilter: "F" },
      ),
    ).toBe(false);
  });
});
