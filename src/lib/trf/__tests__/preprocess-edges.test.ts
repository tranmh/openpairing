import { describe, it, expect } from "vitest";
import { preprocessAltFormByes } from "../preprocess";

// Build the 91-char prefix of a 001 line (columns before the result section).
const prefix = "001    1      Player".padEnd(91, " ");

describe("preprocessAltFormByes — slot arithmetic", () => {
  it("converts multiple alt-form slots at the correct 10-char offsets", () => {
    const line = prefix + "   3 w 1  " + "       H  " + "       Z  ";
    const out = preprocessAltFormByes(line);
    expect(out.slice(0, 91)).toBe(prefix);
    expect(out.slice(91, 101)).toBe("   3 w 1  "); // played slot untouched
    expect(out.slice(101, 111)).toBe("0000 - H  ");
    expect(out.slice(111, 121)).toBe("0000 - Z  ");
    expect(out).toHaveLength(line.length);
  });

  it("converts an alt-form slot truncated to exactly 8 chars (right-trimmed line)", () => {
    const line = prefix + "       U"; // result char at slot index 7, no padding
    const out = preprocessAltFormByes(line);
    expect(out.slice(91)).toBe("0000 - U  ");
  });

  it("leaves a slot shorter than 8 chars untouched", () => {
    const line = prefix + "      +"; // only 7 chars — '+' NOT at slot index 7
    expect(preprocessAltFormByes(line)).toBe(line);
  });

  it("leaves a blank-opponent slot with a color marker untouched (not alt-form)", () => {
    const line = prefix + "     w 1  ";
    expect(preprocessAltFormByes(line)).toBe(line);
  });

  it("leaves an opponent-bearing slot with blank color untouched", () => {
    const line = prefix + "   2   H  ";
    expect(preprocessAltFormByes(line)).toBe(line);
  });

  it("leaves lines with no result section (length ≤ 91) untouched", () => {
    const line = "001    1      Short line";
    expect(preprocessAltFormByes(line)).toBe(line);
    expect(preprocessAltFormByes(prefix)).toBe(prefix);
  });

  it("returns empty input unchanged", () => {
    expect(preprocessAltFormByes("")).toBe("");
  });
});

describe("preprocessAltFormByes — CRLF input", () => {
  it("still converts alt-form byes when lines end with \\r", () => {
    const text = "012 Test\r\n" + prefix + "       H  \r\n";
    const out = preprocessAltFormByes(text);
    expect(out).toContain("0000 - H");
    // Non-001 lines keep their \r untouched.
    expect(out.startsWith("012 Test\r\n")).toBe(true);
  });

  it("converts when the \\r rides inside the final short slot", () => {
    // Right-trimmed CRLF file: slot is 8 result chars + \r = 9 chars.
    const text = prefix + "       Z\r\n012 Next";
    const out = preprocessAltFormByes(text);
    expect(out).toContain("0000 - Z");
    expect(out).toContain("012 Next");
  });
});
