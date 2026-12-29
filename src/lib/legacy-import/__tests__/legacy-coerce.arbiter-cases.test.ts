import { describe, it, expect } from "vitest";
import { isFlagSet, toDateOrNull, toFloatOrNull, toIntOrNull, toYearOrNull } from "../coerce";
import { formatResultToken, normalizeColor } from "../map-game";
import { mapPerson, normalizeSex } from "../map-person";
import { mapTournament } from "../map-tournament";

/**
 * Importing the legacy Portal64 rating history: MySQL values (partial and
 * impossible dates, flags, numbers as text) must never turn into another
 * person's year, another day or a wrong result.
 */

describe("toDateOrNull — MySQL dates that are not calendar days", () => {
  it.each(["1975-00-00", "1975-06-00", "1975-00-15", "2019-02-30", "2019-02-29", "2019-13-01", "2019-04-31", "2019-06-31 12:00:00"])(
    "%s is no day (null), never rolled into another day",
    (raw) => {
      expect(toDateOrNull(raw)).toBeNull();
    },
  );

  it("the leap day of a leap year is a day", () => {
    expect(toDateOrNull("2024-02-29")).toEqual(new Date("2024-02-29T00:00:00.000Z"));
  });

  it("the last day of every month is a day", () => {
    for (const d of ["2023-01-31", "2023-02-28", "2023-04-30", "2023-12-31"]) {
      expect(toDateOrNull(d)!.toISOString().slice(0, 10)).toBe(d);
    }
  });

  it("a DATETIME with a T separator is read as UTC", () => {
    expect(toDateOrNull("2019-04-07T21:15:00")).toEqual(new Date("2019-04-07T21:15:00.000Z"));
  });
});

describe("toYearOrNull — the birth year survives a partial date", () => {
  it.each([
    ["1975-00-00", 1975],
    ["1975-06-00", 1975],
    ["2019-02-30", 2019],
    ["1850", 1850],
    ["1849", null],
    ["2100", 2100],
    ["2101", null],
  ])("%s → %s", (raw, year) => {
    expect(toYearOrNull(raw)).toBe(year);
  });

  it("a person born 1975 with an unknown day keeps 1975, not 1974", () => {
    const r = mapPerson({ id: 1, pkz: "10012345", name: "Muster", geburtsdatum: "1975-00-00" });
    expect(r.kind === "mapped" && r.person.birthYear).toBe(1975);
  });
});

describe("toIntOrNull / toFloatOrNull — numbers as MySQL hands them over", () => {
  it.each([
    [-3.9, -3],
    [Infinity, null],
    ["-12", -12],
    ["  0 ", 0],
  ])("toIntOrNull(%s) → %s", (raw, n) => {
    expect(toIntOrNull(raw)).toBe(n);
  });

  it.each([
    ["0.5", 0.5],
    [".5", 0.5],
    [-Infinity, null],
  ])("toFloatOrNull(%s) → %s", (raw, n) => {
    expect(toFloatOrNull(raw)).toBe(n);
  });
});

describe("isFlagSet — Datenschutz and other flags", () => {
  it.each([
    [BigInt(1), true],
    [BigInt(0), false],
    [2, true],
    [-1, true],
    [" y ", true],
    ["ja", true],
    ["J", true],
    ["n", false],
    ["2", false],
    [Uint8Array.from([]), false],
    [Uint8Array.from([0, 1]), false],
  ])("%s → %s", (raw, set) => {
    expect(isFlagSet(raw)).toBe(set);
  });

  it("a Datenschutz flag excludes the person before anything else is read", () => {
    expect(mapPerson({ id: "x", datenschutz: "J" })).toEqual({ kind: "excluded", reason: "datenschutz" });
  });
});

describe("normalizeColor", () => {
  it.each([
    [1, "white"],
    [0, "black"],
    [2, "black"],
    [3, null],
    ["W", "white"],
    ["Weiß", "white"],
    ["weiss", "white"],
    ["S", "black"],
    ["Schwarz", "black"],
    ["  b ", "black"],
    ["", null],
    ["x", null],
  ])("%j → %j", (raw, colour) => {
    expect(normalizeColor(raw)).toBe(colour);
  });
});

describe("formatResultToken", () => {
  it.each([
    [1, 0, "1-0"],
    [0, 1, "0-1"],
    [0.5, 0.5, "½-½"],
    [0, 0, "0-0"],
    [1, null, "1-0"],
    [null, 0.5, "0-½"],
    [null, null, null],
    [0.5, 0, "½-0"],
  ])("%s / %s → %s", (w, b, token) => {
    expect(formatResultToken(w, b)).toBe(token);
  });
});

describe("normalizeSex", () => {
  it.each([
    ["m", "M"],
    [1, "M"],
    ["w", "F"],
    ["F", "F"],
    [2, "F"],
    ["d", "D"],
    [3, "D"],
    ["x", null],
    ["", null],
    [null, null],
  ])("%j → %j", (raw, sex) => {
    expect(normalizeSex(raw)).toBe(sex);
  });
});

describe("mapTournament — the archive never lists a nameless tournament", () => {
  it("no name: the tournament code", () => {
    const r = mapTournament({ id: 7, tcode: "B123-456", tname: "  " });
    expect(r.kind === "mapped" && r.tournament.name).toBe("B123-456");
  });

  it("neither name nor code: 'Turnier <id>'", () => {
    const r = mapTournament({ id: 7 });
    expect(r.kind === "mapped" && r.tournament.name).toBe("Turnier 7");
  });

  it("observedAt is the computation date, else the finish date; a partial date is none", () => {
    const a = mapTournament({ id: 1, finishedOn: "2019-03-01", computedOn: "2019-03-05" });
    const b = mapTournament({ id: 1, finishedOn: "2019-03-01", computedOn: "2019-03-00" });
    expect(a.kind === "mapped" && a.tournament.observedAt).toEqual(new Date("2019-03-05T00:00:00.000Z"));
    expect(b.kind === "mapped" && b.tournament.observedAt).toEqual(new Date("2019-03-01T00:00:00.000Z"));
  });
});
