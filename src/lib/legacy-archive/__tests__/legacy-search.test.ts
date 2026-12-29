import { describe, test, expect } from "vitest";
import type { MergedSearchEntry } from "@/lib/rating-lists/search-merge";
import {
  appendLegacyEntries,
  formatLegacyPersonName,
  parseLegacyNameQuery,
  toLegacySearchEntry,
  type LegacyPersonSearchRow,
} from "../legacy-search";

function legacyRow(
  overrides: Partial<LegacyPersonSearchRow> = {},
): LegacyPersonSearchRow {
  return {
    pkz: "10-029-00123",
    name: "Weber",
    vorname: "Klaus",
    title: null,
    fideId: null,
    birthYear: 1964,
    nation: "GER",
    sex: "M",
    ...overrides,
  };
}

function currentEntry(overrides: Partial<MergedSearchEntry> = {}): MergedSearchEntry {
  return {
    identityKey: "pkz:10-029-00123",
    name: "Weber, Klaus",
    title: null,
    fideId: null,
    nationalId: null,
    pkz: "10-029-00123",
    birthDate: null,
    federation: "GER",
    sex: "M",
    club: "SV Musterstadt",
    kFactor: null,
    dwzIndex: 42,
    ratings: { DWZ: 1750 },
    sources: [{ type: "DWZ", validityPeriod: "202601" }],
    ...overrides,
  };
}

describe("parseLegacyNameQuery", () => {
  test("a bare term is a surname prefix", () => {
    expect(parseLegacyNameQuery("Weber")).toEqual({
      surname: "Weber",
      firstName: null,
      contains: false,
    });
  });

  test("splits the DSB 'Nachname,Vorname' spelling", () => {
    expect(parseLegacyNameQuery("Weber, Klaus")).toEqual({
      surname: "Weber",
      firstName: "Klaus",
      contains: false,
    });
  });

  test("a leading * switches to substring matching", () => {
    expect(parseLegacyNameQuery("*eber")).toMatchObject({
      surname: "eber",
      contains: true,
    });
  });

  test("a trailing comma without a first name is not a first-name filter", () => {
    expect(parseLegacyNameQuery("Weber,")).toEqual({
      surname: "Weber",
      firstName: null,
      contains: false,
    });
  });

  test("terms below the minimum length are rejected (also after stripping *)", () => {
    expect(parseLegacyNameQuery("W")).toBeNull();
    expect(parseLegacyNameQuery("*a")).toBeNull();
    expect(parseLegacyNameQuery("  ")).toBeNull();
    expect(parseLegacyNameQuery("W, Klaus")).toBeNull();
  });
});

describe("formatLegacyPersonName", () => {
  test("joins surname and first name in DSB order", () => {
    expect(formatLegacyPersonName({ name: "Weber", vorname: "Klaus" })).toBe(
      "Weber, Klaus",
    );
  });

  test("surname only when the archive has no first name", () => {
    expect(formatLegacyPersonName({ name: "Weber", vorname: null })).toBe("Weber");
  });
});

describe("toLegacySearchEntry", () => {
  test("carries the legacy flag and no ratings", () => {
    const entry = toLegacySearchEntry(legacyRow());
    expect(entry.legacy).toBe(true);
    expect(entry.ratings).toEqual({});
    expect(entry.sources).toEqual([]);
    expect(entry.identityKey).toBe("legacy:10-029-00123");
    expect(entry.name).toBe("Weber, Klaus");
  });

  test("birth year is surfaced, club/index deliberately stay empty", () => {
    const entry = toLegacySearchEntry(legacyRow());
    expect(entry.birthDate).toBe("1964");
    expect(entry.club).toBeNull();
    expect(entry.dwzIndex).toBeNull();
  });
});

describe("appendLegacyEntries", () => {
  test("appends archive people after the current-list rows", () => {
    const merged = appendLegacyEntries(
      [currentEntry({ pkz: "10-029-00999", identityKey: "pkz:10-029-00999" })],
      [legacyRow()],
      50,
    );
    expect(merged).toHaveLength(2);
    expect(merged[0].legacy).toBeUndefined();
    expect(merged[1].legacy).toBe(true);
  });

  test("a current-list hit for the same pkz always wins", () => {
    const merged = appendLegacyEntries([currentEntry()], [legacyRow()], 50);
    expect(merged).toHaveLength(1);
    expect(merged[0].ratings.DWZ).toBe(1750);
  });

  test("dedupes on fideId too, so a FIDE-only current row is not doubled", () => {
    const merged = appendLegacyEntries(
      [currentEntry({ pkz: null, fideId: "4620011" })],
      [legacyRow({ fideId: "4620011" })],
      50,
    );
    expect(merged).toHaveLength(1);
  });

  test("dedupes duplicate archive rows for the same pkz", () => {
    const merged = appendLegacyEntries([], [legacyRow(), legacyRow()], 50);
    expect(merged).toHaveLength(1);
  });

  test("never grows the page past the limit", () => {
    const rows = Array.from({ length: 5 }, (_, i) =>
      legacyRow({ pkz: `10-029-0000${i}` }),
    );
    const merged = appendLegacyEntries([currentEntry()], rows, 3);
    expect(merged).toHaveLength(3);
  });

  test("a full page is returned untouched (same array reference semantics)", () => {
    const current = [currentEntry()];
    expect(appendLegacyEntries(current, [legacyRow({ pkz: "x" })], 1)).toBe(current);
  });

  test("no archive rows → the current page is returned unchanged", () => {
    const current = [currentEntry()];
    expect(appendLegacyEntries(current, [], 50)).toBe(current);
  });
});
