import { describe, it, expect } from "vitest";
import { getPlayerRating } from "../converter";

describe("getPlayerRating — NAT_THEN_INT_RATING", () => {
  it("returns DWZ when DWZ > 0 (FIDE ignored)", () => {
    expect(getPlayerRating(1900, 2100, "NAT_THEN_INT_RATING")).toBe(1900);
  });

  it("falls back to FIDE when DWZ is 0 (FIDE-only player joining DWZ tournament)", () => {
    expect(getPlayerRating(0, 2000, "NAT_THEN_INT_RATING")).toBe(2000);
  });

  it("returns DWZ when both are 0", () => {
    expect(getPlayerRating(0, 0, "NAT_THEN_INT_RATING")).toBe(0);
  });

  it("returns DWZ when FIDE is 0 (DWZ-only player)", () => {
    expect(getPlayerRating(1850, 0, "NAT_THEN_INT_RATING")).toBe(1850);
  });

  it("does NOT pick the higher of the two (unlike RATING_MAX)", () => {
    expect(getPlayerRating(1900, 2100, "NAT_THEN_INT_RATING")).toBe(1900);
    expect(getPlayerRating(1900, 2100, "RATING_MAX")).toBe(2100);
  });
});

describe("getPlayerRating — INT_THEN_NAT_RATING (regression)", () => {
  it("returns FIDE when FIDE > 0", () => {
    expect(getPlayerRating(1900, 2100, "INT_THEN_NAT_RATING")).toBe(2100);
  });

  it("falls back to DWZ when FIDE is 0", () => {
    expect(getPlayerRating(1900, 0, "INT_THEN_NAT_RATING")).toBe(1900);
  });
});
