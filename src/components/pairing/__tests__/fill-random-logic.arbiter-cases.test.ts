/**
 * Arbiter cases for the two dialogs of the rehearsal workflow
 * (docs/plans/arbiter-flexibility.md, Phase 6): "Fill with random results"
 * (src/components/pairing/fill-random-logic.ts) and "Duplicate"
 * (src/components/tournament/duplicate-logic.ts). The body the dialog sends
 * must be one the route accepts (`fillRandomSchema`), and a value the
 * arbiter mistyped must keep the button disabled, never be sent silently
 * changed.
 */
import { describe, expect, it } from "vitest";
import { fillRandomSchema } from "@/lib/validations/fill-random";
import { DEFAULT_DRAW_PERCENT, canFillRandom, fillRandomRequest } from "../fill-random-logic";
import { duplicateBody, duplicateTarget } from "@/components/tournament/duplicate-logic";

const form = (drawPercent: string, seed = "", overwrite = false) => ({ drawPercent, seed, overwrite });

describe("canFillRandom", () => {
  it.each([
    ["PAIRED", true],
    ["IN_PROGRESS", true],
    ["COMPLETED", false],
    ["PENDING", false],
    [null, false],
    [undefined, false],
    ["paired", false],
  ])("a test copy's round in status %s → %s", (status, expected) => {
    expect(canFillRandom({ isTestCopy: true, readOnly: false, status })).toBe(expected);
  });

  it("never on a real tournament, whatever the round's status", () => {
    for (const status of ["PAIRED", "IN_PROGRESS"]) expect(canFillRandom({ isTestCopy: false, readOnly: false, status })).toBe(false);
  });

  it("never for a read-only viewer (a foreign arbiter looking at the test copy)", () => {
    expect(canFillRandom({ isTestCopy: true, readOnly: true, status: "PAIRED" })).toBe(false);
  });
});

describe("fillRandomRequest: the draw rate", () => {
  it("the dialog's default (30 %) becomes 0.3", () => {
    expect(DEFAULT_DRAW_PERCENT).toBe(30);
    expect(fillRandomRequest(form(String(DEFAULT_DRAW_PERCENT)))).toEqual({ drawRate: 0.3 });
  });

  it.each([
    ["0", 0],
    ["100", 1],
    ["50", 0.5],
    [" 25 ", 0.25],
    ["33.3", 0.33],
    ["33.5", 0.34],
    ["0.4", 0],
    ["99.6", 1],
  ])("%s %% → drawRate %f (whole percents)", (text, rate) => {
    expect(fillRandomRequest(form(text))).toEqual({ drawRate: rate });
  });

  it.each([[""], ["   "], ["abc"], ["-1"], ["-0.5"], ["100.5"], ["101"], ["Infinity"], ["NaN"], ["30%"], ["33,5"]])(
    "%s is refused (button disabled)",
    (text) => {
      expect(fillRandomRequest(form(text))).toBeNull();
    },
  );
});

describe("fillRandomRequest: the seed", () => {
  it("an empty seed is left out (the server draws one and reports it back)", () => {
    expect(fillRandomRequest(form("30", ""))).not.toHaveProperty("seed");
    expect(fillRandomRequest(form("30", "   "))).not.toHaveProperty("seed");
  });

  it.each([
    ["0", 0],
    ["42", 42],
    [" 7 ", 7],
    ["4294967295", 4294967295],
  ])("seed %s → %i (repeat a fill exactly)", (text, seed) => {
    expect(fillRandomRequest(form("30", text))).toEqual({ drawRate: 0.3, seed });
  });

  it.each([["-1"], ["4294967296"], ["1.5"], ["abc"], ["1e10"]])("seed %s is refused (outside 0 … 2^32−1 or not whole)", (text) => {
    expect(fillRandomRequest(form("30", text))).toBeNull();
  });

  it("a bad seed refuses the whole request even when the draw rate is fine", () => {
    expect(fillRandomRequest(form("0", "x"))).toBeNull();
  });
});

describe("fillRandomRequest: overwrite", () => {
  it("only sent when the arbiter ticked it", () => {
    expect(fillRandomRequest(form("30", "", false))).not.toHaveProperty("overwrite");
    expect(fillRandomRequest(form("30", "", true))).toEqual({ drawRate: 0.3, overwrite: true });
  });

  it("does not rescue an invalid draw rate", () => {
    expect(fillRandomRequest(form("", "", true))).toBeNull();
  });
});

describe("every body the dialog sends is one the route accepts", () => {
  const inputs = [
    form("0"),
    form("100"),
    form("30", "0"),
    form("30", "4294967295", true),
    form("12.5", "123", false),
    form("99.9", " 8 ", true),
  ];

  it.each(inputs.map((f) => [f]))("%o", (f) => {
    const body = fillRandomRequest(f);
    expect(body).not.toBeNull();
    expect(fillRandomSchema.safeParse(body).success).toBe(true);
  });

  it("the route itself refuses what the dialog refuses: a seed of 2^32 and a rate above 1", () => {
    expect(fillRandomSchema.safeParse({ seed: 4294967296 }).success).toBe(false);
    expect(fillRandomSchema.safeParse({ drawRate: 1.01 }).success).toBe(false);
    expect(fillRandomSchema.safeParse({}).success).toBe(true);
  });
});

describe("duplicate dialog", () => {
  it("a plain copy sends no body, whatever the rounds checkbox says (rounds only travel into a test copy)", () => {
    expect(duplicateBody("copy", false)).toBeUndefined();
    expect(duplicateBody("copy", true)).toBeUndefined();
  });

  it.each([
    [false, { test: true, withRounds: false }],
    [true, { test: true, withRounds: true }],
  ])("a test copy with rounds %s → %o", (withRounds, expected) => {
    expect(duplicateBody("test", withRounds)).toEqual(expected);
  });

  it("a plain copy opens in its settings, a test copy on its pairings", () => {
    expect(duplicateTarget("copy", "abc")).toBe("/tournaments/abc/edit");
    expect(duplicateTarget("test", "abc")).toBe("/tournaments/abc/pairings");
  });
});
