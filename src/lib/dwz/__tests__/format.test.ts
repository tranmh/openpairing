import { describe, expect, it } from "vitest";
import { formatDwzWithIndex } from "@/lib/dwz/format";

describe("formatDwzWithIndex", () => {
  it("appends the evaluation index after the rating", () => {
    // DSB convention: "<DWZ> - <number of evaluations>"
    expect(formatDwzWithIndex(1900, 65)).toBe("1900 - 65");
  });

  it("shows just the rating when the index is null", () => {
    expect(formatDwzWithIndex(1900, null)).toBe("1900");
  });

  it("shows just the rating when the index is undefined", () => {
    expect(formatDwzWithIndex(1900, undefined)).toBe("1900");
  });

  it("preserves an index of 0 (valid: provisional/estimated DWZ, no evaluations yet)", () => {
    expect(formatDwzWithIndex(1234, 0)).toBe("1234 - 0");
  });

  it("returns the placeholder when the rating is null", () => {
    expect(formatDwzWithIndex(null, 65)).toBe("—");
  });

  it("returns the placeholder when the rating is undefined", () => {
    expect(formatDwzWithIndex(undefined, 65)).toBe("—");
  });

  it("treats a rating of 0 as no rating (matches `|| placeholder` call sites)", () => {
    expect(formatDwzWithIndex(0, 65)).toBe("—");
  });

  it("honours a custom placeholder (reports use an empty string)", () => {
    expect(formatDwzWithIndex(null, null, "")).toBe("");
    expect(formatDwzWithIndex(0, 12, "")).toBe("");
  });

  it("never appends an index when there is no rating, even with a custom placeholder", () => {
    expect(formatDwzWithIndex(undefined, 65, "n/a")).toBe("n/a");
  });
});
