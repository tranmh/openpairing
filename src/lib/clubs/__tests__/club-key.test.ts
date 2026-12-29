import { describe, it, expect } from "vitest";
import {
  vkzOf,
  clubKeyFor,
  zpsFromClubKey,
  slugifyClub,
} from "../club-key";

describe("vkzOf", () => {
  it("extracts the club code prefix from a DSB national id", () => {
    expect(vkzOf("12345-678")).toBe("12345");
  });

  it("accepts the '-0' no-member-number placeholder (vkz is still real)", () => {
    expect(vkzOf("12345-0")).toBe("12345");
  });

  it("returns null for missing / empty input", () => {
    expect(vkzOf(null)).toBeNull();
    expect(vkzOf(undefined)).toBeNull();
    expect(vkzOf("")).toBeNull();
    expect(vkzOf("   ")).toBeNull();
  });

  it("returns null when there is no dash", () => {
    expect(vkzOf("12345")).toBeNull();
  });

  it("returns null for a leading dash or a zero club code", () => {
    expect(vkzOf("-678")).toBeNull();
    expect(vkzOf("0-678")).toBeNull();
  });

  it("handles alphanumeric club codes", () => {
    expect(vkzOf("A12-9")).toBe("A12");
  });
});

describe("clubKeyFor", () => {
  it("prefers the DSB vkz key when a pkz marks the row as DSB", () => {
    expect(
      clubKeyFor({ pkz: "9999", nationalId: "12345-678", club: "SC Göppingen" }),
    ).toBe("vkz:12345");
  });

  it("falls back to a normalized name key for FIDE-only rows (no pkz)", () => {
    expect(
      clubKeyFor({ pkz: null, nationalId: "GER-removed", club: "SC Göppingen" }),
    ).toBe("name:sc goeppingen");
  });

  it("folds umlauts so spelling variants collapse to one name key", () => {
    expect(clubKeyFor({ club: "SC Göppingen" })).toBe(
      clubKeyFor({ club: "SC Goeppingen" }),
    );
  });

  it("falls back to the name key when a DSB row's nationalId lacks a vkz", () => {
    expect(clubKeyFor({ pkz: "9999", nationalId: "0-1", club: "TSV Test" })).toBe(
      "name:tsv test",
    );
  });

  it("returns null when there is no club information at all", () => {
    expect(clubKeyFor({ pkz: "9999", nationalId: "0-1", club: null })).toBeNull();
    expect(clubKeyFor({ club: "   " })).toBeNull();
  });
});

describe("zpsFromClubKey", () => {
  it("returns the code for a vkz key", () => {
    expect(zpsFromClubKey("vkz:12345")).toBe("12345");
  });
  it("returns null for a name key", () => {
    expect(zpsFromClubKey("name:sc goeppingen")).toBeNull();
  });
});

describe("slugifyClub", () => {
  it("folds umlauts and hyphenates", () => {
    expect(slugifyClub("SC Göppingen")).toBe("sc-goeppingen");
  });
  it("collapses runs of separators and trims edges", () => {
    expect(slugifyClub("  TSV 1846 / Esslingen e.V.  ")).toBe(
      "tsv-1846-esslingen-e-v",
    );
  });
  it("falls back to 'club' for an empty result", () => {
    expect(slugifyClub("!!!")).toBe("club");
  });
});
