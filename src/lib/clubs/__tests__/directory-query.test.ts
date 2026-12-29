import { describe, it, expect } from "vitest";
import {
  CLUB_SORTS,
  CLUB_ORDER_BY,
  parseClubSort,
  parseClubFilters,
  buildClubDirectoryWhere,
} from "../directory-query";

describe("parseClubSort", () => {
  it("passes through every valid sort", () => {
    for (const s of CLUB_SORTS) {
      expect(parseClubSort(s)).toBe(s);
    }
  });

  it("defaults unknown / empty / null to members_desc", () => {
    expect(parseClubSort("bogus")).toBe("members_desc");
    expect(parseClubSort("")).toBe("members_desc");
    expect(parseClubSort(null)).toBe("members_desc");
    expect(parseClubSort(undefined)).toBe("members_desc");
  });

  it("has an ORDER_BY entry for every sort", () => {
    for (const s of CLUB_SORTS) {
      expect(CLUB_ORDER_BY[s]).toBeDefined();
      expect(CLUB_ORDER_BY[s].length).toBeGreaterThan(0);
    }
  });
});

describe("parseClubFilters", () => {
  it("trims each filter", () => {
    const sp = new URLSearchParams({ q: "  SC ", postalCode: " 70 ", city: " Stuttgart " });
    expect(parseClubFilters(sp)).toEqual({ q: "SC", postalCode: "70", city: "Stuttgart" });
  });

  it("defaults missing params to empty strings", () => {
    expect(parseClubFilters(new URLSearchParams())).toEqual({
      q: "",
      postalCode: "",
      city: "",
    });
  });
});

describe("buildClubDirectoryWhere", () => {
  it("always requires at least one member", () => {
    const where = buildClubDirectoryWhere({ q: "", postalCode: "", city: "" });
    expect(where.memberCount).toEqual({ gt: 0 });
    expect(where.name).toBeUndefined();
    expect(where.postalCode).toBeUndefined();
    expect(where.city).toBeUndefined();
  });

  it("name is a case-insensitive contains; postalCode is a prefix; city is case-insensitive contains", () => {
    const where = buildClubDirectoryWhere({ q: "Bayern", postalCode: "80", city: "München" });
    expect(where.name).toEqual({ contains: "Bayern", mode: "insensitive" });
    expect(where.postalCode).toEqual({ startsWith: "80" });
    expect(where.city).toEqual({ contains: "München", mode: "insensitive" });
  });

  it("omits empty filters individually", () => {
    const where = buildClubDirectoryWhere({ q: "SC", postalCode: "", city: "" });
    expect(where.name).toEqual({ contains: "SC", mode: "insensitive" });
    expect(where.postalCode).toBeUndefined();
    expect(where.city).toBeUndefined();
  });
});
