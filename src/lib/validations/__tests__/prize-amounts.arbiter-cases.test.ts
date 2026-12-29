/**
 * Prize amounts at the API (review R1, finding 7): one rule for place and
 * category prizes — finite, ≥ 0, at most 2 decimals (refused, not rounded),
 * at most 10,000,000; at most 100 prizes per list. Stored values outside the
 * rule still load (backup schema) and are paid as stored.
 */
import { describe, it, expect } from "vitest";
import {
  PRIZE_AMOUNT_MAX,
  PRIZE_LIST_MAX,
  categoryPrizeAmountsSchema,
  isValidPrizeAmount,
  prizeConfigListSchema,
} from "../prize";
import { categoryConfigPutSchema } from "../category";
import { backupSchema } from "../backup";
import { calculatePrizes } from "@/lib/prizes/calculator";
import { parseCategoryAmounts } from "@/components/tournament/prize-config-save";

const place = (amount: unknown) => prizeConfigListSchema.safeParse({ prizes: [{ place: 1, amount }] }).success;
const category = (amounts: unknown[]) =>
  prizeConfigListSchema.safeParse({ prizes: [], categoryPrizes: [{ categoryId: "c", amounts }] }).success;

describe("one amount rule for place and category prizes", () => {
  it.each([
    ["0 (a trophy)", 0],
    ["one cent", 0.01],
    ["33.33", 33.33],
    ["0.1 + 0.2 (a binary fraction of 0.30)", 0.1 + 0.2],
    ["the upper bound 10,000,000", PRIZE_AMOUNT_MAX],
    ["9,999,999.99", 9_999_999.99],
  ])("%s is accepted", (_t, amount) => {
    expect(place(amount)).toBe(true);
    expect(category([amount])).toBe(true);
    expect(isValidPrizeAmount(amount)).toBe(true);
  });

  it.each([
    ["negative", -0.01],
    ["three decimals (10.005)", 10.005],
    ["above the bound", PRIZE_AMOUNT_MAX + 0.01],
    ["1e14 (past exact cent arithmetic)", 1e14],
    ["Infinity", Infinity],
    ["NaN", NaN],
    ["a string", "100"],
  ])("%s is refused", (_t, amount) => {
    expect(place(amount)).toBe(false);
    expect(category([amount])).toBe(false);
    if (typeof amount === "number") expect(isValidPrizeAmount(amount)).toBe(false);
  });

  it("the refusal of 3 decimals says why", () => {
    const r = prizeConfigListSchema.safeParse({ prizes: [{ place: 1, amount: 10.005 }] });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toBe("A prize amount has at most 2 decimal places");
  });

  it("the categories PUT applies the same rule to prizeAmounts", () => {
    const body = (prizeAmounts: number[]) => ({ categories: [{ type: "AGE", name: "U18", maxValue: 2008, priority: 1, prizeAmounts }] });
    expect(categoryConfigPutSchema.safeParse(body([50.5, 20])).success).toBe(true);
    expect(categoryConfigPutSchema.safeParse(body([50.505])).success).toBe(false);
    expect(categoryConfigPutSchema.safeParse(body([PRIZE_AMOUNT_MAX + 1])).success).toBe(false);
  });
});

describe("prizes per list", () => {
  it("100 place prizes accepted, 101 refused (places 1..100 only)", () => {
    const list = (n: number) => Array.from({ length: n }, (_, i) => ({ place: i + 1, amount: 10 }));
    expect(prizeConfigListSchema.safeParse({ prizes: list(PRIZE_LIST_MAX) }).success).toBe(true);
    expect(prizeConfigListSchema.safeParse({ prizes: list(PRIZE_LIST_MAX + 1) }).success).toBe(false);
  });

  it("100 category prizes accepted, 101 refused", () => {
    expect(categoryPrizeAmountsSchema.safeParse(Array(PRIZE_LIST_MAX).fill(5)).success).toBe(true);
    expect(categoryPrizeAmountsSchema.safeParse(Array(PRIZE_LIST_MAX + 1).fill(5)).success).toBe(false);
  });
});

describe("the form's category field uses the same rule", () => {
  it.each([
    ["100; 50,50", [100, 50.5]],
    ["10000000", [10_000_000]],
  ])("%s → %j", (text, expected) => {
    expect(parseCategoryAmounts(text)).toEqual(expected);
  });

  it.each([["10,005"], ["10000000,01"], ["10000001"], [Array(101).fill("5").join("; ")]])("%s → refused", (text) => {
    expect(parseCategoryAmounts(text)).toBeNull();
  });
});

describe("stored amounts written before the rule still load (tolerant read)", () => {
  it("the backup schema reads 10.005 and 2e7 for place and category prizes", () => {
    const shape = backupSchema.shape;
    expect(shape.prizeConfigs.safeParse([{ place: 1, amount: 10.005 }, { place: 2, amount: 2e7 }]).success).toBe(true);
    expect(
      shape.categoryConfigs.safeParse([{ type: "AGE", name: "U18", maxValue: 2008, priority: 1, prizeAmounts: [2e7, 10.005] }]).success,
    ).toBe(true);
  });

  it("the calculator pays a stored 10.005 as cents (10.01 for one player)", () => {
    expect(calculatePrizes([{ playerId: "a", rank: 1, score: 1 }], [{ place: 1, amount: 10.005 }], "HORT")).toEqual([
      { playerId: "a", place: 1, amount: 10.01 },
    ]);
  });
});
