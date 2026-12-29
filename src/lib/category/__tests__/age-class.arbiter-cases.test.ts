import { describe, it, expect } from "vitest";
import {
  parseAgeClasses,
  ageGroupTokens,
  toggleAgeGroupToken,
  addAgeGroupTokens,
  defaultAgeClassCutoff,
  effectiveAgeClassCutoff,
  isInAgeClass,
  ageClassFor,
} from "../age-class";
import { gradeForTournament, withSchoolGrade, requireSchoolGrade, GRADE_REQUIRED } from "../../registration/school-grade";

/**
 * Age classes (U8 … U25) with a cutoff date (Stichtag), as the arbiter of a
 * youth championship assigns them: U-n = born on or after cutoff − n years
 * (age-class.ts). And the school grade carried from a registration.
 */

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe("isInAgeClass at the cutoff boundary", () => {
  it.each([
    // [birth, class, cutoff, expected]
    ["2014-01-01", 12, "2026-01-01", true],
    ["2013-12-31", 12, "2026-01-01", false],
    ["2014-07-01", 12, "2026-07-01", true],
    ["2014-06-30", 12, "2026-07-01", false],
    ["2014-12-31", 12, "2026-07-01", true],
    ["2026-01-01", 8, "2026-01-01", true],
    ["2001-01-01", 25, "2026-01-01", true],
    ["2000-12-31", 25, "2026-01-01", false],
  ])("born %s, U%i, cutoff %s → %s", (birth, years, cutoff, inClass) => {
    expect(isInAgeClass(d(birth), years, d(cutoff))).toBe(inClass);
  });

  it("29 February cutoff, target year common: 28 February is the edge", () => {
    expect(isInAgeClass(d("2014-02-28"), 10, d("2024-02-29"))).toBe(true);
    expect(isInAgeClass(d("2014-02-27"), 10, d("2024-02-29"))).toBe(false);
  });

  it("29 February cutoff, target year leap: 29 February is the edge", () => {
    expect(isInAgeClass(d("2016-02-29"), 8, d("2024-02-29"))).toBe(true);
    expect(isInAgeClass(d("2016-02-28"), 8, d("2024-02-29"))).toBe(false);
  });

  it("a player born after the cutoff (a toddler entered by mistake) is in every class", () => {
    expect(isInAgeClass(d("2027-03-01"), 8, d("2026-01-01"))).toBe(true);
  });

  it("ISO strings and Date objects agree", () => {
    expect(isInAgeClass("2014-01-01", 12, "2026-01-01")).toBe(isInAgeClass(d("2014-01-01"), 12, d("2026-01-01")));
  });

  it("an unparseable birth date or cutoff puts nobody in a class", () => {
    expect(isInAgeClass("31.12.2014", 12, "2026-01-01")).toBe(false);
    expect(isInAgeClass("2014-01-01", 12, "not a date")).toBe(false);
  });
});

describe("ageClassFor: the class shown in the player table", () => {
  const classes = [8, 10, 12, 14, 16, 18];
  it.each([
    ["2018-01-01", 8],
    ["2017-12-31", 10],
    ["2014-01-01", 12],
    ["2008-01-01", 18],
    ["2007-12-31", null],
  ])("born %s → %s (cutoff 1 Jan 2026)", (birth, expected) => {
    expect(ageClassFor(d(birth), classes, d("2026-01-01"))).toBe(expected);
  });
  it("no birth date: no class", () => {
    expect(ageClassFor(null, classes, d("2026-01-01"))).toBeNull();
    expect(ageClassFor(undefined, classes, d("2026-01-01"))).toBeNull();
  });
  it("no classes configured: no class", () => {
    expect(ageClassFor(d("2018-01-01"), [], d("2026-01-01"))).toBeNull();
  });
});

describe("the cutoff in effect", () => {
  it("default: 1 January of the start year even for a tournament starting 31 December", () => {
    expect(defaultAgeClassCutoff(d("2026-12-31")).toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });
  it("an unparseable stored cutoff falls back to the default", () => {
    expect(effectiveAgeClassCutoff("garbage", "2026-05-01").toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });
  it("an unparseable start date falls back to the current year", () => {
    expect(defaultAgeClassCutoff("garbage", d("2030-06-01")).toISOString()).toBe("2030-01-01T00:00:00.000Z");
  });
});

describe("the stored class list (Tournament.ageGroups)", () => {
  it.each([
    ["U18,U12", [12, 18]],
    ["u 12, U12 ,U08", [8, 12]],
    ["U0,U100,U-12,Open,Senioren", []],
    ["U99", [99]],
    ["", []],
    [",,,", []],
  ])("%j → %j", (stored, classes) => {
    expect(parseAgeClasses(stored)).toEqual(classes);
  });

  it("tokens keep order, normalise 'u12' to 'U12' and keep free tokens like 'Ü60'", () => {
    expect(ageGroupTokens("Ü60, u12 ,Open,U12,Ü60")).toEqual(["Ü60", "U12", "Open"]);
  });

  it("toggling U12 removes it whichever spelling is stored", () => {
    expect(toggleAgeGroupToken("u12,U14", "U12")).toBe("U14");
  });

  it("toggling a blank token changes nothing", () => {
    expect(toggleAgeGroupToken("U14,U16", "  ")).toBe("U14,U16");
  });

  it("free entry of several classes drops the ones already there", () => {
    expect(addAgeGroupTokens("U10", "u10, U12,U14")).toBe("U10,U12,U14");
  });

  it("free entry into an empty list", () => {
    expect(addAgeGroupTokens(null, "U16")).toBe("U16");
  });
});

describe("school grade from a registration", () => {
  it.each([
    ["  5a ", true, "5a"],
    ["Kl 3/4", true, "Kl 3/4"],
    ["   ", true, undefined],
    [null, true, undefined],
    ["5a", false, undefined],
  ])("grade %j, school tournament %s → %j", (grade, school, kept) => {
    expect(gradeForTournament(grade, school)).toBe(kept);
  });

  it("outside a school tournament the grade key is removed, the other fields stay", () => {
    expect(withSchoolGrade({ name: "Müller, Ida", klassenstufe: "4" }, false)).toEqual({ name: "Müller, Ida" });
  });

  it("a blank grade in a school tournament is removed rather than stored empty", () => {
    expect(withSchoolGrade({ name: "X", klassenstufe: "  " }, true)).toEqual({ name: "X" });
  });

  it("a school tournament's public form refuses a blank grade on the klassenstufe field", () => {
    const issues: unknown[] = [];
    const ctx = { addIssue: (i: unknown) => issues.push(i) } as unknown as Parameters<typeof requireSchoolGrade>[1];
    requireSchoolGrade({ klassenstufe: " \t" }, ctx);
    requireSchoolGrade({ klassenstufe: "3" }, ctx);
    expect(issues).toEqual([{ code: "custom", path: ["klassenstufe"], message: GRADE_REQUIRED }]);
  });
});
