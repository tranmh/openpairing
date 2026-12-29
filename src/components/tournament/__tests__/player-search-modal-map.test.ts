// Propagation test for the "+276" bug fix (Part 2).
//
// A Player created from a rating-list entry must carry the DWZ index so the
// public standings preview can use the correct development-coefficient cap.
// The picker maps a merged search entry → player form payload; that payload is
// spread into the Player create (POST /api/tournaments/[id]/players), so the
// payload must include `dwzIndex`.

import { describe, expect, it } from "vitest";
import {
  mapEntryToFormData,
  type SearchResult,
} from "../player-search-modal";

function searchResult(overrides: Partial<SearchResult>): SearchResult {
  return {
    identityKey: "fide:1",
    name: "Muster,Max",
    title: null,
    fideId: null,
    nationalId: null,
    pkz: null,
    birthDate: null,
    federation: null,
    sex: null,
    club: null,
    kFactor: null,
    dwzIndex: null,
    ratings: {},
    sources: [],
    ...overrides,
  };
}

describe("mapEntryToFormData — dwzIndex propagation", () => {
  it("propagates dwzIndex into the player form payload", () => {
    const entry = searchResult({
      ratings: { DWZ: 2056 } as SearchResult["ratings"],
      dwzIndex: 87,
    });
    const data = mapEntryToFormData(entry, undefined);
    expect(data.dwzIndex).toBe(87);
    expect(data.ratingNational).toBe(2056);
  });

  it("leaves dwzIndex undefined when the entry has none", () => {
    const entry = searchResult({
      ratings: { FIDE_STANDARD: 2200 } as SearchResult["ratings"],
      dwzIndex: null,
    });
    const data = mapEntryToFormData(entry, "FIDE_STANDARD");
    // null index ⇒ omit the field (don't send 0/null and clobber).
    expect(data.dwzIndex).toBeUndefined();
  });

  it("propagates a small real index unchanged (genuine new player)", () => {
    const entry = searchResult({
      ratings: { DWZ: 1400 } as SearchResult["ratings"],
      dwzIndex: 3,
    });
    const data = mapEntryToFormData(entry, undefined);
    expect(data.dwzIndex).toBe(3);
  });
});

/**
 * Link mode (editing an existing player and picking their rating-list row to
 * fill in the missing IDs). Identity + metadata must fill, but the arbiter's
 * existing ratings must NOT be clobbered — least of all zeroed by the
 * "no rating of that flavour on this row" fallback.
 */
describe("mapEntryToFormData — link mode (includeRatings: false)", () => {
  const FULL = searchResult({
    name: "Muster,Max",
    title: "FM",
    fideId: "24680",
    nationalId: "C0327-9101",
    pkz: "PKZ7",
    birthDate: "1990",
    federation: "GER",
    sex: "M",
    club: "SF Plochingen",
    kFactor: 20,
    dwzIndex: 87,
    ratings: { DWZ: 2056, FIDE_STANDARD: 2100 } as SearchResult["ratings"],
  });

  it("fills identity + metadata fields", () => {
    const data = mapEntryToFormData(FULL, "FIDE_STANDARD", { includeRatings: false });
    expect(data).toMatchObject({
      name: "Muster,Max",
      title: "FM",
      fideId: "24680",
      nationalId: "C0327-9101",
      pkz: "PKZ7",
      federation: "GER",
      club: "SF Plochingen",
      birthDate: "1990",
      sex: "M",
      kFactor: 20,
      dwzIndex: 87,
    });
  });

  it("omits BOTH rating keys entirely so a merge cannot overwrite them", () => {
    const data = mapEntryToFormData(FULL, "FIDE_STANDARD", { includeRatings: false });
    expect("ratingNational" in data).toBe(false);
    expect("ratingInternational" in data).toBe(false);
  });

  it("still omits ratings when the entry has none at all", () => {
    const data = mapEntryToFormData(searchResult({ ratings: {} }), undefined, {
      includeRatings: false,
    });
    expect("ratingNational" in data).toBe(false);
    expect("ratingInternational" in data).toBe(false);
  });
});

describe("mapEntryToFormData — opted-in rating sync never forces a 0", () => {
  it("copies both ratings when the entry actually has them", () => {
    const entry = searchResult({
      ratings: { DWZ: 2056, FIDE_STANDARD: 2100 } as SearchResult["ratings"],
    });
    const data = mapEntryToFormData(entry, "FIDE_STANDARD", { includeRatings: true });
    expect(data.ratingNational).toBe(2056);
    expect(data.ratingInternational).toBe(2100);
  });

  it("omits ratingNational for a FIDE-only human instead of zeroing a correct DWZ", () => {
    const entry = searchResult({
      ratings: { FIDE_STANDARD: 2100 } as SearchResult["ratings"],
    });
    const data = mapEntryToFormData(entry, "FIDE_STANDARD", { includeRatings: true });
    expect(data.ratingInternational).toBe(2100);
    expect("ratingNational" in data).toBe(false);
  });

  it("omits ratingInternational for a DWZ-only human instead of zeroing a correct Elo", () => {
    const entry = searchResult({
      ratings: { DWZ: 2056 } as SearchResult["ratings"],
    });
    const data = mapEntryToFormData(entry, "FIDE_STANDARD", { includeRatings: true });
    expect(data.ratingNational).toBe(2056);
    expect("ratingInternational" in data).toBe(false);
  });

  it("defaults to including ratings (add-mode callers pass no options)", () => {
    const entry = searchResult({
      ratings: { DWZ: 1400 } as SearchResult["ratings"],
    });
    expect(mapEntryToFormData(entry, undefined).ratingNational).toBe(1400);
  });

  it("keeps the FIDE-flavour fallback when the preferred list has no rating", () => {
    const entry = searchResult({
      ratings: { FIDE_BLITZ: 1990 } as SearchResult["ratings"],
    });
    const data = mapEntryToFormData(entry, "FIDE_STANDARD", { includeRatings: true });
    expect(data.ratingInternational).toBe(1990);
  });
});
