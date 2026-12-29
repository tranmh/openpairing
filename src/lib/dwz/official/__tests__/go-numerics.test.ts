import { describe, expect, it } from "vitest";

import { goFormatFixed, goRound, goTruncToInt } from "../go-numerics";

describe("goRound (math.Round — half away from zero)", () => {
  it("rounds positive halves up", () => {
    expect(goRound(0.5)).toBe(1);
    expect(goRound(1.5)).toBe(2);
    expect(goRound(2.5)).toBe(3);
  });

  it("rounds negative halves away from zero (unlike Math.round)", () => {
    expect(goRound(-0.5)).toBe(-1);
    expect(goRound(-1.5)).toBe(-2);
    expect(Math.round(-1.5)).toBe(-1); // the JS behaviour we must not use
  });

  it("leaves integers alone", () => {
    expect(goRound(7)).toBe(7);
    expect(goRound(-7)).toBe(-7);
  });
});

describe("goTruncToInt (Go int() conversion)", () => {
  it("truncates toward zero", () => {
    expect(goTruncToInt(798.9)).toBe(798);
    expect(goTruncToInt(-381.7)).toBe(-381);
    expect(goTruncToInt(0.99)).toBe(0);
  });
});

describe("goFormatFixed (fmt.Sprintf %.Nf)", () => {
  it("matches toFixed on ordinary values", () => {
    expect(goFormatFixed(0.5, 2)).toBe("0.50");
    expect(goFormatFixed(0.07, 2)).toBe("0.07");
    expect(goFormatFixed(1, 2)).toBe("1.00");
    expect(goFormatFixed(0.9900000000000007, 2)).toBe("0.99");
    expect(goFormatFixed(3.14159, 3)).toBe("3.142");
  });

  it("rounds exact ties half-to-even, where toFixed rounds away from zero", () => {
    // 0.125 / 0.625 are exactly representable → genuine ties.
    expect(goFormatFixed(0.125, 2)).toBe("0.12");
    expect((0.125).toFixed(2)).toBe("0.13"); // the divergence we guard against
    expect(goFormatFixed(0.625, 2)).toBe("0.62");
    // Odd preceding digit → tie rounds up, agreeing with toFixed.
    expect(goFormatFixed(0.375, 2)).toBe("0.38");
    expect(goFormatFixed(0.875, 2)).toBe("0.88");
  });

  it("uses the exact binary value, not the literal, for non-representable ties", () => {
    // 0.015 is stored as 0.01499999999999999944… → rounds down in Go.
    expect(goFormatFixed(0.015, 2)).toBe("0.01");
    // 0.005 is stored as 0.005000000000000000104… → rounds up.
    expect(goFormatFixed(0.005, 2)).toBe("0.01");
  });

  it("preserves the sign, including negative zero results", () => {
    expect(goFormatFixed(-0.125, 2)).toBe("-0.12");
    expect(goFormatFixed(-0.001, 2)).toBe("-0.00");
    expect(goFormatFixed(-0, 2)).toBe("-0.00");
    expect(goFormatFixed(0, 2)).toBe("0.00");
  });

  it("handles precision 0 and non-finite values", () => {
    expect(goFormatFixed(2.5, 0)).toBe("2");
    expect(goFormatFixed(3.5, 0)).toBe("4");
    expect(goFormatFixed(Infinity, 2)).toBe("+Inf");
    expect(goFormatFixed(-Infinity, 2)).toBe("-Inf");
    expect(goFormatFixed(NaN, 2)).toBe("NaN");
  });
});
