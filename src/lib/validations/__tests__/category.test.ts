import { describe, it, expect } from "vitest";
import { categoryConfigPutSchema } from "../category";

function rating(extra: Record<string, unknown>) {
  return {
    categories: [
      {
        type: "RATING",
        name: "Band",
        maxValue: 2000,
        priority: 1,
        genderFilter: null,
        ...extra,
      },
    ],
  };
}

describe("categoryConfigPutSchema — RATING minValue (range support)", () => {
  it("accepts a RATING category with no minValue (open-ended below)", () => {
    const result = categoryConfigPutSchema.safeParse(rating({}));
    expect(result.success).toBe(true);
  });

  it("accepts a RATING range with minValue < maxValue", () => {
    const result = categoryConfigPutSchema.safeParse(rating({ minValue: 1850 }));
    expect(result.success).toBe(true);
    expect(result.data!.categories[0].minValue).toBe(1850);
  });

  it("accepts minValue === maxValue (degenerate but allowed)", () => {
    const result = categoryConfigPutSchema.safeParse(rating({ minValue: 2000 }));
    expect(result.success).toBe(true);
  });

  it("rejects minValue > maxValue", () => {
    const result = categoryConfigPutSchema.safeParse(rating({ minValue: 2100 }));
    expect(result.success).toBe(false);
  });

  it("accepts minValue null (treated as open-ended)", () => {
    const result = categoryConfigPutSchema.safeParse(rating({ minValue: null }));
    expect(result.success).toBe(true);
  });

  it("rejects negative minValue", () => {
    const result = categoryConfigPutSchema.safeParse(rating({ minValue: -10 }));
    expect(result.success).toBe(false);
  });

  it("ignores minValue range check for AGE categories (no min/max ordering)", () => {
    const result = categoryConfigPutSchema.safeParse({
      categories: [
        { type: "AGE", name: "U18", maxValue: 2008, priority: 1, genderFilter: null },
      ],
    });
    expect(result.success).toBe(true);
  });
});

describe("categoryConfigPutSchema — GRADE (school grade ranges, FINDING-12)", () => {
  const grade = (extra: Record<string, unknown>) => ({
    categories: [{ type: "GRADE", name: "Kl 3/4", minValue: 3, maxValue: 4, priority: 1, ...extra }],
  });

  it("accepts a grade range and a grade cap without a lower bound", () => {
    expect(categoryConfigPutSchema.safeParse(grade({})).success).toBe(true);
    expect(categoryConfigPutSchema.safeParse(grade({ minValue: null, maxValue: 13 })).success).toBe(true);
  });

  it("refuses a grade above 13, a zero grade and a lower bound above the upper", () => {
    expect(categoryConfigPutSchema.safeParse(grade({ maxValue: 14 })).success).toBe(false);
    expect(categoryConfigPutSchema.safeParse(grade({ minValue: null, maxValue: 0 })).success).toBe(false);
    expect(categoryConfigPutSchema.safeParse(grade({ minValue: 5, maxValue: 4 })).success).toBe(false);
    expect(categoryConfigPutSchema.safeParse(grade({ minValue: 0, maxValue: 4 })).success).toBe(false);
  });

  it("the real Altbach grade groups side by side", () => {
    const res = categoryConfigPutSchema.safeParse({
      categories: [
        { type: "GRADE", name: "Kl 3/4", minValue: 3, maxValue: 4, priority: 1 },
        { type: "GRADE", name: "Kl 5/7", minValue: 5, maxValue: 7, priority: 2 },
      ],
    });
    expect(res.success).toBe(true);
  });

  it("an unknown type is still refused", () => {
    expect(categoryConfigPutSchema.safeParse(grade({ type: "KLASSENSTUFE" })).success).toBe(false);
  });
});
