// Ports of the pure helpers from portal64godwz
// `internal/services/evaluation_service.go` (~lines 360-433). The Go source has
// no unit tests for these; the vectors below are read straight off the branches.

import { describe, expect, it } from "vitest";

import {
  OFFICIAL_DEFAULT_RATING,
  officialCalculateAljechinChangeFactor,
  officialCalculateDevelopmentCoefficient,
  officialGetPlayerRating,
} from "../coefficients";

describe("officialGetPlayerRating", () => {
  const player = { dwzRating: 1500, eloRating: 1600, fideRating: 1700 };

  it("selects by rating system", () => {
    expect(officialGetPlayerRating(player, "dwz")).toBe(1500);
    expect(officialGetPlayerRating(player, "elo")).toBe(1600);
    expect(officialGetPlayerRating(player, "fide")).toBe(1700);
  });

  it("defaults to 1200 for a missing player", () => {
    expect(officialGetPlayerRating(null, "dwz")).toBe(OFFICIAL_DEFAULT_RATING);
    expect(officialGetPlayerRating(undefined, "dwz")).toBe(1200);
  });

  it("defaults to 1200 for an unknown rating system", () => {
    expect(officialGetPlayerRating(player, "uscf")).toBe(1200);
    expect(officialGetPlayerRating(player, "")).toBe(1200);
  });

  it("defaults to 1200 when the selected rating is null/undefined", () => {
    expect(officialGetPlayerRating({ dwzRating: null }, "dwz")).toBe(1200);
    expect(officialGetPlayerRating({}, "elo")).toBe(1200);
    expect(officialGetPlayerRating({ dwzRating: 1500 }, "fide")).toBe(1200);
  });

  it("returns a stored zero rating verbatim (Go: non-nil pointer to 0)", () => {
    expect(officialGetPlayerRating({ dwzRating: 0 }, "dwz")).toBe(0);
  });
});

describe("officialCalculateDevelopmentCoefficient", () => {
  it("uses 0.25 below 30 lifetime games", () => {
    expect(officialCalculateDevelopmentCoefficient(0, 5)).toBeCloseTo(0.25, 12);
    expect(officialCalculateDevelopmentCoefficient(29, 5)).toBeCloseTo(
      0.25,
      12,
    );
  });

  it("uses 0.15 between 30 and 49 lifetime games", () => {
    expect(officialCalculateDevelopmentCoefficient(30, 5)).toBeCloseTo(
      0.15,
      12,
    );
    expect(officialCalculateDevelopmentCoefficient(49, 5)).toBeCloseTo(
      0.15,
      12,
    );
  });

  it("uses 0.1 from 50 lifetime games", () => {
    expect(officialCalculateDevelopmentCoefficient(50, 5)).toBeCloseTo(0.1, 12);
    expect(officialCalculateDevelopmentCoefficient(500, 5)).toBeCloseTo(
      0.1,
      12,
    );
  });

  it("multiplies by 1.2 from 9 tournament games", () => {
    expect(officialCalculateDevelopmentCoefficient(50, 9)).toBeCloseTo(
      0.1 * 1.2,
      12,
    );
    expect(officialCalculateDevelopmentCoefficient(0, 11)).toBeCloseTo(
      0.25 * 1.2,
      12,
    );
    expect(officialCalculateDevelopmentCoefficient(50, 8)).toBeCloseTo(
      0.1,
      12,
    );
  });
});

describe("officialCalculateAljechinChangeFactor", () => {
  it("uses 0.20 / 0.12 / 0.08 by lifetime game count", () => {
    expect(officialCalculateAljechinChangeFactor(0)).toBeCloseTo(0.2, 12);
    expect(officialCalculateAljechinChangeFactor(19)).toBeCloseTo(0.2, 12);
    expect(officialCalculateAljechinChangeFactor(20)).toBeCloseTo(0.12, 12);
    expect(officialCalculateAljechinChangeFactor(39)).toBeCloseTo(0.12, 12);
    expect(officialCalculateAljechinChangeFactor(40)).toBeCloseTo(0.08, 12);
  });

  it("ignores the tournament game count (unlike the development coefficient)", () => {
    expect(officialCalculateAljechinChangeFactor(100, 20)).toBeCloseTo(
      0.08,
      12,
    );
    expect(officialCalculateAljechinChangeFactor(100, 1)).toBeCloseTo(0.08, 12);
  });
});
