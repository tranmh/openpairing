import { describe, expect, it } from "vitest";
import { parseGradeLevel, playerMatchesCategory } from "../predicate";

// FINDING-12 (docs/plans/altbach-day-findings.md): a school tournament awards
// prizes per grade ("Kl 3/4", "Kl 5/7"); birth years cannot stand in.

describe("parseGradeLevel", () => {
  it.each([
    ["5", { min: 5, max: 5 }],
    ["5a", { min: 5, max: 5 }],
    ["10 b", { min: 10, max: 10 }],
    ["Kl 5", { min: 5, max: 5 }],
    ["Kl. 5", { min: 5, max: 5 }],
    ["Klasse 7c", { min: 7, max: 7 }],
    ["Klassenstufe 8", { min: 8, max: 8 }],
    ["Jg 6", { min: 6, max: 6 }],
    ["Grade 4", { min: 4, max: 4 }],
    ["Kl 3/4", { min: 3, max: 4 }],
    ["Kl 5/7", { min: 5, max: 7 }],
    ["5-7", { min: 5, max: 7 }],
    ["5 – 7", { min: 5, max: 7 }],
    ["7/5", { min: 5, max: 7 }],
    [" 13 ", { min: 13, max: 13 }],
  ])("%j → %j", (text, expected) => {
    expect(parseGradeLevel(text)).toEqual(expected);
  });

  it.each([null, undefined, "", "Q1", "EF", "Oberstufe", "0", "14", "Kl 12/14", "abc 5"])("%j names no grade", (text) => {
    expect(parseGradeLevel(text)).toBeNull();
  });
});

describe("playerMatchesCategory — GRADE", () => {
  const player = (klassenstufe: string | null) => ({ birthDate: new Date("2015-01-01"), rating: 0, klassenstufe });
  const kl34 = { type: "GRADE" as const, minValue: 3, maxValue: 4 };
  const kl57 = { type: "GRADE" as const, minValue: 5, maxValue: 7 };

  it("a single grade inside the range is in", () => {
    expect(playerMatchesCategory(player("3a"), kl34)).toBe(true);
    expect(playerMatchesCategory(player("4"), kl34)).toBe(true);
    expect(playerMatchesCategory(player("6"), kl57)).toBe(true);
  });

  it("bounds are inclusive on both ends", () => {
    expect(playerMatchesCategory(player("5"), kl57)).toBe(true);
    expect(playerMatchesCategory(player("7"), kl57)).toBe(true);
    expect(playerMatchesCategory(player("2"), kl34)).toBe(false);
    expect(playerMatchesCategory(player("8"), kl57)).toBe(false);
  });

  it("a grade-group label is in the category whose range holds the whole group (the Altbach field)", () => {
    expect(playerMatchesCategory(player("Kl 3/4"), kl34)).toBe(true);
    expect(playerMatchesCategory(player("Kl 3/4"), kl57)).toBe(false);
    expect(playerMatchesCategory(player("Kl 5/7"), kl57)).toBe(true);
    expect(playerMatchesCategory(player("Kl 5/7"), kl34)).toBe(false);
    // A group label straddling the cut is in neither narrower category.
    expect(playerMatchesCategory(player("4/5"), kl34)).toBe(false);
    expect(playerMatchesCategory(player("4/5"), kl57)).toBe(false);
  });

  it("no lower bound means from grade 1", () => {
    expect(playerMatchesCategory(player("1"), { type: "GRADE", maxValue: 4 })).toBe(true);
    expect(playerMatchesCategory(player("5"), { type: "GRADE", maxValue: 4 })).toBe(false);
  });

  it("a player without a (readable) grade is in no grade category", () => {
    expect(playerMatchesCategory(player(null), kl34)).toBe(false);
    expect(playerMatchesCategory({ birthDate: null, rating: 0 }, kl34)).toBe(false);
    expect(playerMatchesCategory(player("Q1"), { type: "GRADE", minValue: 1, maxValue: 13 })).toBe(false);
  });

  it("composes with the gender modifier", () => {
    const girls = { ...kl34, genderFilter: "F" as const };
    expect(playerMatchesCategory({ ...player("3"), sex: "F" }, girls)).toBe(true);
    expect(playerMatchesCategory({ ...player("3"), sex: "M" }, girls)).toBe(false);
  });

  it("birth year and rating play no part", () => {
    expect(playerMatchesCategory({ birthDate: null, rating: 2400, klassenstufe: "4" }, kl34)).toBe(true);
  });
});
