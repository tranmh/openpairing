import { describe, it, expect } from "vitest";
import { WITHDRAWN_ROW_CLASS, withdrawnRowClass } from "@/lib/withdrawn-row";

/**
 * The withdrawn row of the arbiter's standings / player table: muted and
 * italic (`row-withdrawn`), never the old 50 % opacity (WCAG AA).
 */
describe("withdrawnRowClass", () => {
  it("the class name is the one globals.css styles", () => {
    expect(WITHDRAWN_ROW_CLASS).toBe("row-withdrawn");
  });

  it.each([
    ["border-b", true, "border-b row-withdrawn"],
    ["border-b", false, "border-b"],
    ["border-b", null, "border-b"],
    ["border-b", undefined, "border-b"],
    ["", true, "row-withdrawn"],
    ["", false, ""],
    ["a b", true, "a b row-withdrawn"],
  ] as const)("(%j, %s) → %j", (base, withdrawn, expected) => {
    expect(withdrawnRowClass(base, withdrawn)).toBe(expected);
  });

  it("never adds an opacity utility", () => {
    expect(withdrawnRowClass("row", true)).not.toMatch(/opacity/);
  });
});
