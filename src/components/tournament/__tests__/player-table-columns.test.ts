import { describe, it, expect } from "vitest";
import {
  PLAYER_COLUMN_KEYS,
  getDefaultColumnVisibility,
} from "../player-table-columns";

describe("PLAYER_COLUMN_KEYS", () => {
  it("includes the email column", () => {
    expect(PLAYER_COLUMN_KEYS).toContain("email");
  });

  it("places email after the always-visible columns and before fideId", () => {
    const emailIdx = PLAYER_COLUMN_KEYS.indexOf("email");
    const fideIdIdx = PLAYER_COLUMN_KEYS.indexOf("fideId");
    const sexIdx = PLAYER_COLUMN_KEYS.indexOf("sex");
    expect(emailIdx).toBeGreaterThan(sexIdx);
    expect(emailIdx).toBeLessThan(fideIdIdx);
  });

  it("contains all expected columns — dual rating columns post-R1 freeze", () => {
    // The two rating columns are split into a "Start" column (pairing-DWZ,
    // FIDE-conform) and a "Current" column (live, mid-tournament editable).
    // Names match the column IDs used in player-table.tsx.
    const expected = [
      "startingRank",
      "name",
      "title",
      "ratingNationalStart",
      "ratingNationalCurrent",
      "ratingInternationalStart",
      "ratingInternationalCurrent",
      "federation",
      "club",
      "klassenstufe",
      "sex",
      "email",
      "fideId",
      "nationalId",
      "birthDate",
      "ageClass",
      "group",
      "subgroup",
      "kFactor",
      "clubNumber",
      "type",
      "publicRemark",
      "staffRemark",
    ];
    expect([...PLAYER_COLUMN_KEYS]).toEqual(expected);
  });
});

describe("getDefaultColumnVisibility", () => {
  it("hides email by default in standard mode", () => {
    const visibility = getDefaultColumnVisibility("standard");
    expect(visibility.email).toBe(false);
  });

  it("hides email by default in scheveningen mode", () => {
    const visibility = getDefaultColumnVisibility("scheveningen");
    expect(visibility.email).toBe(false);
  });

  it("hides fideId, nationalId, birthDate, kFactor, clubNumber, type by default", () => {
    const visibility = getDefaultColumnVisibility("standard");
    expect(visibility.fideId).toBe(false);
    expect(visibility.nationalId).toBe(false);
    expect(visibility.birthDate).toBe(false);
    expect(visibility.kFactor).toBe(false);
    expect(visibility.clubNumber).toBe(false);
    expect(visibility.type).toBe(false);
  });

  it("hides the age-class and both remark columns by default (PlayerTable shows the age class once classes exist)", () => {
    const visibility = getDefaultColumnVisibility("standard");
    expect(visibility.ageClass).toBe(false);
    expect(visibility.publicRemark).toBe(false);
    expect(visibility.staffRemark).toBe(false);
  });

  it("hides group in standard mode", () => {
    const visibility = getDefaultColumnVisibility("standard");
    expect(visibility.group).toBe(false);
  });

  it("hides subgroup by default (PlayerTable shows it once subgroups exist)", () => {
    expect(getDefaultColumnVisibility("standard").subgroup).toBe(false);
  });

  it("shows group in scheveningen mode", () => {
    const visibility = getDefaultColumnVisibility("scheveningen");
    expect(visibility.group).toBe(true);
  });

  it("does not include always-visible columns (they default to visible)", () => {
    const visibility = getDefaultColumnVisibility("standard");
    const alwaysVisible = [
      "startingRank",
      "name",
      "title",
      "ratingNationalStart",
      "ratingNationalCurrent",
      "ratingInternationalStart",
      "ratingInternationalCurrent",
      "federation",
      "club",
      "sex",
    ];
    for (const col of alwaysVisible) {
      expect(visibility).not.toHaveProperty(col);
    }
  });
});
