// src/lib/fide/__tests__/fide-tables.test.ts
import { describe, it, expect } from "vitest";
import { getExpectedScore, getRatingDifference } from "../fide-tables";

describe("getExpectedScore", () => {
  it("returns 0.50 for equal ratings (dp=0)", () => {
    expect(getExpectedScore(0)).toBe(0.5);
  });
  it("returns 0.64 for dp=100", () => {
    expect(getExpectedScore(100)).toBe(0.64);
  });
  it("returns 0.76 for dp=200", () => {
    expect(getExpectedScore(200)).toBe(0.76);
  });
  it("returns 0.85 for dp=300 (Table 8.1.2 range 291-302)", () => {
    expect(getExpectedScore(300)).toBe(0.85);
  });
  it("returns 0.86 for dp=303 (exact table boundary)", () => {
    expect(getExpectedScore(303)).toBe(0.86);
  });
  it("returns 0.92 for dp=400 (range 392-411)", () => {
    expect(getExpectedScore(400)).toBe(0.92);
  });
  it("returns 0.94 for dp=433 (exact table boundary)", () => {
    expect(getExpectedScore(433)).toBe(0.94);
  });
  it("returns 1.00 for dp>=800", () => {
    expect(getExpectedScore(800)).toBe(1.0);
  });
  it("clamps negative differences (uses absolute value)", () => {
    expect(getExpectedScore(-100)).toBe(0.36);
  });
});

describe("getRatingDifference", () => {
  it("returns 0 for 50% score", () => {
    expect(getRatingDifference(0.5)).toBe(0);
  });
  it("returns positive dp for >50% score (Table 8.1.1: .64 → 102)", () => {
    expect(getRatingDifference(0.64)).toBe(102);
  });
  it("returns negative dp for <50% score (Table 8.1.1: .36 → −102)", () => {
    expect(getRatingDifference(0.36)).toBe(-102);
  });
  it("returns 800 for 100% score", () => {
    expect(getRatingDifference(1.0)).toBe(800);
  });
  it("returns -800 for 0% score", () => {
    expect(getRatingDifference(0.0)).toBe(-800);
  });
});
