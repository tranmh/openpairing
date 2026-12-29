import { describe, it, expect } from "vitest";
import {
  formatSignedDelta,
  formatSignedInt,
  signColor,
} from "../talent-pipeline-format";

describe("formatSignedDelta", () => {
  it("prefixes positive values with + and keeps one decimal", () => {
    expect(formatSignedDelta(3.4)).toBe("+3.4");
    expect(formatSignedDelta(0.05)).toBe("+0.1"); // rounds to 1 decimal
  });
  it("keeps the native minus for negatives", () => {
    expect(formatSignedDelta(-2)).toBe("-2.0");
  });
  it("renders zero without a sign", () => {
    expect(formatSignedDelta(0)).toBe("0.0");
  });
  it("renders NULL / undefined as an em dash", () => {
    expect(formatSignedDelta(null)).toBe("—");
    expect(formatSignedDelta(undefined)).toBe("—");
  });
});

describe("formatSignedInt", () => {
  it("prefixes positive values with +", () => {
    expect(formatSignedInt(42)).toBe("+42");
  });
  it("keeps the native minus for negatives", () => {
    expect(formatSignedInt(-15)).toBe("-15");
  });
  it("renders zero without a sign", () => {
    expect(formatSignedInt(0)).toBe("0");
  });
  it("renders NULL / undefined as an em dash", () => {
    expect(formatSignedInt(null)).toBe("—");
    expect(formatSignedInt(undefined)).toBe("—");
  });
});

describe("signColor", () => {
  it("is green for positive, red for negative, muted for zero / NULL", () => {
    expect(signColor(5)).toContain("--bg-ok");
    expect(signColor(-5)).toContain("--bg-err");
    expect(signColor(0)).toContain("--bg-muted");
    expect(signColor(null)).toContain("--bg-muted");
  });
});
