import { afterEach, describe, expect, test, vi } from "vitest";
import {
  ageClassFor,
  ageClassLabel,
  ageGroupTokens,
  defaultAgeClassCutoff,
  effectiveAgeClassCutoff,
  isInAgeClass,
  joinAgeGroupTokens,
  parseAgeClasses,
} from "@/lib/category/age-class";
import { normalizeBirthDate } from "@/lib/validations/player";

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

describe("parseAgeClasses", () => {
  test("U-classes ascending, unique; other tokens and blanks ignored", () => {
    expect(parseAgeClasses("U18,U12")).toEqual([12, 18]);
    expect(parseAgeClasses(" u18 , U12,U18,, Open, Senior 50, U 10, U0, U100")).toEqual([10, 12, 18]);
    expect(parseAgeClasses("")).toEqual([]);
    expect(parseAgeClasses(null)).toEqual([]);
    expect(parseAgeClasses(undefined)).toEqual([]);
  });

  test("label", () => {
    expect(ageClassLabel(18)).toBe("U18");
  });
});

describe("ageGroupTokens / joinAgeGroupTokens (the stored string)", () => {
  test("keeps order and non-U tokens, normalizes U tokens, drops duplicates and blanks", () => {
    expect(ageGroupTokens(" u18, Open ,,U18, U12 ")).toEqual(["U18", "Open", "U12"]);
    expect(joinAgeGroupTokens(["U18", "Open", "U12"])).toBe("U18,Open,U12");
    expect(ageGroupTokens(null)).toEqual([]);
  });
});

describe("cutoff (Stichtag)", () => {
  afterEach(() => vi.useRealTimers());

  test("default: 1 January UTC of the start year", () => {
    expect(defaultAgeClassCutoff(utc(2026, 12, 19))).toEqual(utc(2026, 1, 1));
    // A start date late on 31 December UTC stays in its UTC year.
    expect(defaultAgeClassCutoff(new Date("2026-12-31T23:30:00.000Z"))).toEqual(utc(2026, 1, 1));
    expect(defaultAgeClassCutoff("2027-03-05T00:00:00.000Z")).toEqual(utc(2027, 1, 1));
  });

  test("default without a start date: the current year", () => {
    expect(defaultAgeClassCutoff(null, utc(2028, 6, 1))).toEqual(utc(2028, 1, 1));
  });

  test("the stored cutoff wins over the default", () => {
    expect(effectiveAgeClassCutoff(utc(2026, 9, 1), utc(2026, 12, 19))).toEqual(utc(2026, 9, 1));
    expect(effectiveAgeClassCutoff(null, utc(2026, 12, 19))).toEqual(utc(2026, 1, 1));
    expect(effectiveAgeClassCutoff("not a date", utc(2026, 12, 19))).toEqual(utc(2026, 1, 1));
  });
});

describe("isInAgeClass: born on or after cutoff − n years (UTC)", () => {
  const cutoff = utc(2026, 1, 1);

  test("U18 in 2026 (cutoff 1 Jan) = born 2008 or later", () => {
    expect(isInAgeClass(utc(2008, 1, 1), 18, cutoff)).toBe(true);
    expect(isInAgeClass(utc(2007, 12, 31), 18, cutoff)).toBe(false);
    expect(isInAgeClass(utc(2012, 6, 15), 18, cutoff)).toBe(true);
  });

  test("a year-only birth date (stored as 1 January UTC) counts for its year", () => {
    const born2008 = normalizeBirthDate("2008")!;
    expect(born2008.toISOString()).toBe("2008-01-01T00:00:00.000Z");
    expect(isInAgeClass(born2008, 18, cutoff)).toBe(true);
    expect(isInAgeClass(normalizeBirthDate("2007")!, 18, cutoff)).toBe(false);
    // As the client gets it: an ISO string.
    expect(isInAgeClass("2008-01-01T00:00:00.000Z", 18, "2026-01-01T00:00:00.000Z")).toBe(true);
  });

  test("a mid-year cutoff: the edge day is inside, the day before is not", () => {
    const sept = utc(2026, 9, 1);
    expect(isInAgeClass(utc(2014, 9, 1), 12, sept)).toBe(true);
    expect(isInAgeClass(utc(2014, 8, 31), 12, sept)).toBe(false);
  });

  test("the time of day of a stored value does not move the date", () => {
    expect(isInAgeClass(new Date("2008-01-01T23:59:59.000Z"), 18, new Date("2026-01-01T00:00:00.000Z"))).toBe(true);
  });

  test("a 29 February cutoff in a common target year compares with 28 February", () => {
    const leap = utc(2028, 2, 29);
    // 2028 − 18 = 2010 (no 29 Feb): the threshold is 28 Feb 2010.
    expect(isInAgeClass(utc(2010, 2, 28), 18, leap)).toBe(true);
    expect(isInAgeClass(utc(2010, 2, 27), 18, leap)).toBe(false);
    // 2028 − 16 = 2012 (leap): 29 Feb 2012 itself.
    expect(isInAgeClass(utc(2012, 2, 29), 16, leap)).toBe(true);
    expect(isInAgeClass(utc(2012, 2, 28), 16, leap)).toBe(false);
  });

  test("invalid dates are in no class", () => {
    expect(isInAgeClass("garbage", 18, cutoff)).toBe(false);
  });
});

describe("ageClassFor: the youngest class the player fits", () => {
  const cutoff = utc(2026, 1, 1);
  const classes = parseAgeClasses("U18,U12");

  test("youngest fitting class", () => {
    expect(ageClassFor(utc(2015, 3, 1), classes, cutoff)).toBe(12); // fits U12 and U18
    expect(ageClassFor(utc(2014, 1, 1), classes, cutoff)).toBe(12); // edge of U12
    expect(ageClassFor(utc(2013, 12, 31), classes, cutoff)).toBe(18);
    expect(ageClassFor(utc(2008, 1, 1), classes, cutoff)).toBe(18);
  });

  test("none: older than every class, no birth date, no classes", () => {
    expect(ageClassFor(utc(2007, 12, 31), classes, cutoff)).toBeNull();
    expect(ageClassFor(null, classes, cutoff)).toBeNull();
    expect(ageClassFor(undefined, classes, cutoff)).toBeNull();
    expect(ageClassFor(utc(2015, 1, 1), [], cutoff)).toBeNull();
  });

  test("unordered and duplicate classes give the same answer", () => {
    expect(ageClassFor(utc(2015, 3, 1), [18, 12, 18, 12], cutoff)).toBe(12);
    expect(ageClassFor(utc(2015, 3, 1), parseAgeClasses("U18,U12,u12"), cutoff)).toBe(12);
  });

  test("independent of the process time zone (UTC only)", () => {
    const tz = process.env.TZ;
    try {
      for (const zone of ["America/Los_Angeles", "Pacific/Kiritimati", "Europe/Berlin"]) {
        process.env.TZ = zone;
        expect(ageClassFor(normalizeBirthDate("2008"), classes, cutoff), zone).toBe(18);
        expect(ageClassFor(normalizeBirthDate("2007-12-31"), classes, cutoff), zone).toBeNull();
        expect(defaultAgeClassCutoff(utc(2026, 1, 1)).toISOString(), zone).toBe("2026-01-01T00:00:00.000Z");
      }
    } finally {
      process.env.TZ = tz;
    }
  });
});

describe("chip picker edits of the stored string", () => {
  test("toggle adds at the end and removes, normalizing U tokens", async () => {
    const { toggleAgeGroupToken } = await import("@/lib/category/age-class");
    expect(toggleAgeGroupToken("", "U18")).toBe("U18");
    expect(toggleAgeGroupToken("U18", "u12")).toBe("U18,U12");
    expect(toggleAgeGroupToken("U18,U12", "U18")).toBe("U12");
    expect(toggleAgeGroupToken("U18,S50", "S50")).toBe("U18");
    expect(toggleAgeGroupToken("U18", "  ")).toBe("U18");
  });

  test("free entry adds one or several tokens, keeps non-U tokens, drops duplicates", async () => {
    const { addAgeGroupTokens } = await import("@/lib/category/age-class");
    expect(addAgeGroupTokens(null, "U9")).toBe("U9");
    expect(addAgeGroupTokens("U18", "u18, S65 ,U7")).toBe("U18,S65,U7");
    expect(addAgeGroupTokens("U18", "")).toBe("U18");
  });
});
