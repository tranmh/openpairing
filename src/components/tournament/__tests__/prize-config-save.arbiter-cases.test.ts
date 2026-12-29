/**
 * The category-prize field of the prize tab (D6.3): what an arbiter types
 * ("100; 50") and what the save sends.
 */
import { describe, it, expect, vi } from "vitest";
import { formatCategoryAmounts, parseCategoryAmounts, savePrizeConfig } from "../prize-config-save";
import { tournamentFormSchema, tournamentDefaults } from "@/lib/validations/tournament";

describe("parseCategoryAmounts", () => {
  it.each([
    ["", []],
    ["   ", []],
    ["100", [100]],
    ["100; 50", [100, 50]],
    ["100;50;25", [100, 50, 25]],
    [" 100 ; 50 ", [100, 50]],
    ["100,50; 25", [100.5, 25]],
    ["100.5; 25.25", [100.5, 25.25]],
    ["0", [0]],
    ["50; 50", [50, 50]],
    ["100; 0", [100, 0]],
  ])("%j → %j", (text, expected) => {
    expect(parseCategoryAmounts(text)).toEqual(expected);
  });

  it.each([
    ["50; 100", "a later prize higher than the one before"],
    ["-5", "negative"],
    ["abc", "no number"],
    ["100;", "an empty part"],
    ["100;;50", "an empty part in the middle"],
    ["100, 50", "a comma as separator (read as a decimal mark → not an amount)"],
    ["1.234", "three decimals"],
    ["1e3", "an exponent"],
    ["100 EUR", "a currency"],
  ])("%j → null (%s)", (text) => {
    expect(parseCategoryAmounts(text)).toBeNull();
  });

  it("formats stored amounts back into the field", () => {
    expect(formatCategoryAmounts([100, 50.5, 0])).toBe("100; 50.5; 0");
    expect(formatCategoryAmounts([])).toBe("");
    expect(parseCategoryAmounts(formatCategoryAmounts([100, 50.5, 0]))).toEqual([100, 50.5, 0]);
  });
});

describe("savePrizeConfig sends the category prizes with the place prizes", () => {
  const ok = () => vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => [] });

  it("with category prizes: both in one PUT", async () => {
    const fetchImpl = ok();
    await savePrizeConfig("t1", [{ place: 1, amount: 100 }], fetchImpl as unknown as typeof fetch, [{ categoryId: "c1", amounts: [50] }]);
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual({
      prizes: [{ place: 1, amount: 100 }],
      categoryPrizes: [{ categoryId: "c1", amounts: [50] }],
    });
  });

  it("an empty category list (no categories): the old body", async () => {
    const fetchImpl = ok();
    await savePrizeConfig("t1", [], fetchImpl as unknown as typeof fetch, []);
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual({ prizes: [] });
  });
});

describe("the tournament settings", () => {
  it("a new tournament defaults to no double prizes and cent rounding", () => {
    expect(tournamentDefaults).toMatchObject({ prizeDoublePrizes: "NONE", prizeRounding: "CENT" });
  });

  it.each([
    ["prizeDoublePrizes", "ALLOWED", true],
    ["prizeDoublePrizes", "NONE", true],
    ["prizeDoublePrizes", "SOMETIMES", false],
    ["prizeRounding", "WHOLE", true],
    ["prizeRounding", "CENT", true],
    ["prizeRounding", "TEN", false],
  ])("%s = %s valid: %s", (field, value, valid) => {
    const result = tournamentFormSchema.safeParse({ ...tournamentDefaults, name: "Open", [field]: value });
    expect(result.success).toBe(valid);
  });
});
