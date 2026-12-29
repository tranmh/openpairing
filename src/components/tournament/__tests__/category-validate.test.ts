import { describe, test, expect } from "vitest";
import {
  validateCategoryItems,
  type CategoryDraft,
} from "../category-validate";

const YEAR = 2026;

function item(overrides: Partial<CategoryDraft>): CategoryDraft {
  return { type: "RATING", name: "Unter 2000", maxValue: 2000, ...overrides };
}

describe("validateCategoryItems", () => {
  test("accepts a valid mixed set", () => {
    expect(
      validateCategoryItems(
        [
          item({ type: "AGE", name: "U18", maxValue: 2009 }),
          item({ type: "AGE_MIN", name: "S50", maxValue: 1976 }),
          item({ type: "RATING", name: "Unter 1850", maxValue: 1849, minValue: 1700 }),
          item({ type: "RATING", name: "Frauen", maxValue: 9999, genderFilter: "F" }),
        ],
        YEAR,
      ),
    ).toBeNull();
  });

  test("rejects empty / whitespace names", () => {
    expect(validateCategoryItems([item({ name: "  " })], YEAR)).toEqual({
      code: "emptyName",
      type: "RATING",
    });
  });

  test("rejects a RATING lower bound above the upper bound", () => {
    expect(
      validateCategoryItems(
        [item({ name: "Kaputt", maxValue: 1800, minValue: 1900 })],
        YEAR,
      ),
    ).toEqual({ code: "minAboveMax", name: "Kaputt" });
  });

  test("rejects senior birth years outside 1920..currentYear", () => {
    expect(
      validateCategoryItems([item({ type: "AGE_MIN", name: "S99", maxValue: 1900 })], YEAR),
    ).toEqual({ code: "seniorYearOutOfRange", name: "S99" });
    expect(
      validateCategoryItems([item({ type: "AGE_MIN", name: "S0", maxValue: 2030 })], YEAR),
    ).toEqual({ code: "seniorYearOutOfRange", name: "S0" });
  });

  test("GRADE: grade ranges 1..13, lower bound not above the upper (FINDING-12)", () => {
    const grade = (extra: Record<string, unknown>) => item({ type: "GRADE", name: "Kl 5/7", minValue: 5, maxValue: 7, ...extra });
    expect(validateCategoryItems([grade({}), grade({ name: "Kl 3/4", minValue: 3, maxValue: 4 })], YEAR)).toBeNull();
    expect(validateCategoryItems([grade({ minValue: null, maxValue: 4 })], YEAR)).toBeNull();
    expect(validateCategoryItems([grade({ minValue: 8 })], YEAR)).toEqual({ code: "minAboveMax", name: "Kl 5/7" });
    expect(validateCategoryItems([grade({ maxValue: 14 })], YEAR)).toEqual({ code: "gradeOutOfRange", name: "Kl 5/7" });
    expect(validateCategoryItems([grade({ minValue: 0 })], YEAR)).toEqual({ code: "gradeOutOfRange", name: "Kl 5/7" });
  });

  test("rejects duplicate (type, name, gender) keys — a rename onto an existing row", () => {
    expect(
      validateCategoryItems(
        [item({ name: "Unter 2000" }), item({ name: "Unter 2000", maxValue: 1998 })],
        YEAR,
      ),
    ).toEqual({ code: "duplicateName", name: "Unter 2000" });
  });

  test("gender variants of the same name are distinct rows", () => {
    expect(
      validateCategoryItems(
        [item({ name: "U18", type: "AGE", maxValue: 2009 }), item({ name: "U18", type: "AGE", maxValue: 2009, genderFilter: "F" })],
        YEAR,
      ),
    ).toBeNull();
  });

  test("rejects NaN values from half-typed number inputs", () => {
    expect(
      validateCategoryItems([item({ name: "Halb", maxValue: Number.NaN })], YEAR),
    ).toEqual({ code: "invalidValue", name: "Halb" });
  });
});
