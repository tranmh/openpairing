// src/lib/reports/__tests__/format.test.ts
import { describe, it, expect } from "vitest";
import { formatResult, formatResultCompact, formatScore, formatTiebreak } from "../format";

describe("formatResult", () => {
  it("formats WHITE_WIN", () => {
    expect(formatResult("WHITE_WIN")).toBe("1 - 0");
  });
  it("formats BLACK_WIN", () => {
    expect(formatResult("BLACK_WIN")).toBe("0 - 1");
  });
  it("formats DRAW", () => {
    expect(formatResult("DRAW")).toBe("\u00BD - \u00BD");
  });
  it("formats WHITE_WIN_FORFEIT", () => {
    expect(formatResult("WHITE_WIN_FORFEIT")).toBe("+ - -");
  });
  it("formats BLACK_WIN_FORFEIT", () => {
    expect(formatResult("BLACK_WIN_FORFEIT")).toBe("- - +");
  });
  it("formats DOUBLE_FORFEIT", () => {
    expect(formatResult("DOUBLE_FORFEIT")).toBe("- - -");
  });
  it("formats DRAW_FORFEIT (kampfloses Remis) as a half-point forfeit for both sides", () => {
    expect(formatResult("DRAW_FORFEIT")).toBe("\u00BDff - \u00BDff");
  });
  it("formats BYE", () => {
    expect(formatResult("BYE")).toBe("1 - bye");
  });
  it("formats HALF_POINT_BYE", () => {
    expect(formatResult("HALF_POINT_BYE")).toBe("\u00BD - bye");
  });
  it("formats ZERO_POINT_BYE", () => {
    expect(formatResult("ZERO_POINT_BYE")).toBe("0 - bye");
  });
  it("formats NOT_PLAYED", () => {
    expect(formatResult("NOT_PLAYED")).toBe("");
  });
});

describe("formatResultCompact", () => {
  it("formats wins as 1", () => {
    expect(formatResultCompact("WHITE_WIN")).toBe("1");
  });
  it("formats losses as 0", () => {
    expect(formatResultCompact("BLACK_WIN")).toBe("0");
  });
  it("formats draws as ½", () => {
    expect(formatResultCompact("DRAW")).toBe("\u00BD");
  });
  it("formats forfeit win as +", () => {
    expect(formatResultCompact("WHITE_WIN_FORFEIT")).toBe("+");
  });
  it("formats forfeit loss as -", () => {
    expect(formatResultCompact("BLACK_WIN_FORFEIT")).toBe("-");
  });
  it("formats NOT_PLAYED as empty", () => {
    expect(formatResultCompact("NOT_PLAYED")).toBe("");
  });

  // The black-perspective branch, and the bye/double-forfeit codes, had no
  // direct pins anywhere in this file — a mutant swapping COMPACT_WHITE and
  // COMPACT_BLACK, or one that dropped a bucket to the `?? ""` fallback,
  // would have survived. Crosstable cells for a forfeit-with-opponent (as
  // opposed to a bye, which never reaches this function) rely on exactly
  // this mapping.
  it("formats every result from the black perspective (the mirror of white)", () => {
    expect(formatResultCompact("WHITE_WIN", "black")).toBe("0");
    expect(formatResultCompact("BLACK_WIN", "black")).toBe("1");
    expect(formatResultCompact("DRAW", "black")).toBe("½");
    expect(formatResultCompact("WHITE_WIN_FORFEIT", "black")).toBe("-");
    expect(formatResultCompact("BLACK_WIN_FORFEIT", "black")).toBe("+");
    expect(formatResultCompact("NOT_PLAYED", "black")).toBe("");
  });

  it("formats a double forfeit as a loss ('-') for BOTH perspectives (neither side is credited)", () => {
    expect(formatResultCompact("DOUBLE_FORFEIT", "white")).toBe("-");
    expect(formatResultCompact("DOUBLE_FORFEIT", "black")).toBe("-");
  });

  it("formats a forfeit draw as '½ff' for BOTH perspectives (half point, game not played)", () => {
    expect(formatResultCompact("DRAW_FORFEIT", "white")).toBe("\u00BDff");
    expect(formatResultCompact("DRAW_FORFEIT", "black")).toBe("\u00BDff");
  });

  it("formats byes as a win/half/loss regardless of the perspective argument", () => {
    expect(formatResultCompact("BYE", "white")).toBe("1");
    expect(formatResultCompact("BYE", "black")).toBe("1");
    expect(formatResultCompact("HALF_POINT_BYE", "white")).toBe("½");
    expect(formatResultCompact("HALF_POINT_BYE", "black")).toBe("½");
    expect(formatResultCompact("ZERO_POINT_BYE", "white")).toBe("0");
    expect(formatResultCompact("ZERO_POINT_BYE", "black")).toBe("0");
  });

  it("defaults to the white perspective when none is given", () => {
    expect(formatResultCompact("BLACK_WIN_FORFEIT")).toBe("-");
  });

  it("returns empty string for an unrecognized result code", () => {
    expect(formatResultCompact("SOMETHING_UNKNOWN")).toBe("");
    expect(formatResultCompact("SOMETHING_UNKNOWN", "black")).toBe("");
  });
});

describe("formatScore", () => {
  it("formats whole numbers without decimal", () => {
    expect(formatScore(5)).toBe("5");
  });
  it("formats half points with one decimal", () => {
    expect(formatScore(4.5)).toBe("4.5");
  });
  it("formats zero", () => {
    expect(formatScore(0)).toBe("0");
  });
});

describe("formatTiebreak", () => {
  it("pads integer zero with two decimals", () => {
    expect(formatTiebreak(0)).toBe("0.00");
  });
  it("pads whole numbers with two decimals", () => {
    expect(formatTiebreak(5)).toBe("5.00");
  });
  it("pads half points (Buchholz-style) with two decimals", () => {
    expect(formatTiebreak(4.5)).toBe("4.50");
  });
  it("renders canonical Sonneborn-Berger 0.25 increments exactly", () => {
    expect(formatTiebreak(6.25)).toBe("6.25");
  });
  it("renders higher SB values with trailing 0.75", () => {
    expect(formatTiebreak(14.75)).toBe("14.75");
  });
  it("rounds a trailing 5 in the third decimal up", () => {
    expect(formatTiebreak(0.125)).toBe("0.13");
  });
  it("rounds standard third-decimal values", () => {
    expect(formatTiebreak(12.345)).toBe("12.35");
  });
  it("handles negative values defensively", () => {
    expect(formatTiebreak(-0.5)).toBe("-0.50");
  });
  it("collapses near-zero floating point noise", () => {
    expect(formatTiebreak(1e-10)).toBe("0.00");
  });
});
