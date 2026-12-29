import { describe, expect, it } from "vitest";
import { CONCURRENT_CHANGE_REFUSAL_CODES, classifyGenerationRefusal, deletedWholeSchedule } from "../round-logic";

/**
 * The pure rules the three pairing views share through round-logic.ts
 * (docs/plans/entropy-refactoring-round-2.md, Issue 4).
 */
describe("deletedWholeSchedule", () => {
  it("follows the DELETE answer's scope", () => {
    expect(deletedWholeSchedule("package", false)).toBe(true);
    expect(deletedWholeSchedule("single", true)).toBe(false);
  });

  it("without a scope (a server before it), the view's own rule decides", () => {
    expect(deletedWholeSchedule(undefined, true)).toBe(true);
    expect(deletedWholeSchedule(undefined, false)).toBe(false);
  });
});

describe("classifyGenerationRefusal", () => {
  const both = { lotteryOffered: true, pairManually: true };
  const block = { code: "LATE_ENTRY", reason: "r", workarounds: [] };
  const lotteryBlock = {
    code: "NO_RATING_FOR_DISPLAY",
    reason: "r",
    workarounds: [{ id: "drawUnratedLottery", kind: "action", label: "Draw" }],
  };

  it("the unsorted field first: the sort warning (409 only)", () => {
    expect(classifyGenerationRefusal(409, { code: "PARTICIPANTS_NOT_SORTED" }, both)).toEqual({ kind: "sortWarning" });
    expect(classifyGenerationRefusal(400, { code: "PARTICIPANTS_NOT_SORTED" }, both).kind).toBe("error");
  });

  it("the round-1 lottery when the answer offers it and the view may, else the block or the error", () => {
    const lottery409 = { code: "NO_RATING_FOR_DISPLAY", block: lotteryBlock };
    expect(classifyGenerationRefusal(409, lottery409, both)).toEqual({ kind: "unratedLottery" });
    expect(classifyGenerationRefusal(400, { code: "NO_RATING_FOR_DISPLAY" }, both)).toEqual({ kind: "unratedLottery" });
    expect(classifyGenerationRefusal(409, lottery409, { ...both, lotteryOffered: false })).toEqual({
      kind: "blocked",
      block: lotteryBlock,
    });
    expect(classifyGenerationRefusal(400, { code: "NO_RATING_FOR_DISPLAY" }, { ...both, lotteryOffered: false })).toEqual({
      kind: "error",
      offerPairManually: true,
    });
  });

  it("any other explained block of a 409 opens the dialog", () => {
    expect(classifyGenerationRefusal(409, { code: "LATE_ENTRY", block } as never, both)).toEqual({ kind: "blocked", block });
    expect(classifyGenerationRefusal(400, { code: "LATE_ENTRY", block } as never, both).kind).toBe("error");
  });

  it("the error offers 'pair manually' unless the view has none or the tournament changed meanwhile", () => {
    expect(classifyGenerationRefusal(500, {}, both)).toEqual({ kind: "error", offerPairManually: true });
    expect(classifyGenerationRefusal(500, {}, { ...both, pairManually: false })).toEqual({ kind: "error", offerPairManually: false });
    for (const code of CONCURRENT_CHANGE_REFUSAL_CODES) {
      expect(classifyGenerationRefusal(409, { code }, both)).toEqual({ kind: "error", offerPairManually: false });
      expect(classifyGenerationRefusal(400, { code }, both)).toEqual({ kind: "error", offerPairManually: true });
    }
  });
});
