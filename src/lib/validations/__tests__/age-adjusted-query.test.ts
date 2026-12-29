import { describe, test, expect } from "vitest";
import { ageAdjustedQuerySchema } from "../age-adjusted-query";

describe("ageAdjustedQuerySchema", () => {
  test("defaults: DWZ, all ages (no bracket), page 1", () => {
    expect(ageAdjustedQuerySchema.parse({})).toEqual({
      type: "DWZ",
      page: 1,
    });
  });

  test("accepts every rating type", () => {
    for (const type of [
      "DWZ",
      "FIDE_STANDARD",
      "FIDE_RAPID",
      "FIDE_BLITZ",
    ] as const) {
      expect(ageAdjustedQuerySchema.safeParse({ type }).success).toBe(true);
    }
  });

  test("accepts both youth and senior brackets (all ages)", () => {
    const v = ageAdjustedQuerySchema.parse({
      type: "FIDE_RAPID",
      ageBracket: "S50",
      state: "Bayern",
      sex: "F",
      page: "3",
    });
    expect(v).toMatchObject({
      type: "FIDE_RAPID",
      ageBracket: "S50",
      state: "Bayern",
      sex: "F",
      page: 3,
    });
    expect(ageAdjustedQuerySchema.safeParse({ ageBracket: "U14" }).success).toBe(
      true,
    );
  });

  test("rejects an unknown bracket (fails closed, not silently ignored)", () => {
    expect(
      ageAdjustedQuerySchema.safeParse({ ageBracket: "U99" }).success,
    ).toBe(false);
  });

  test("lv/bezirk: accept short alphanumeric org codes, reject other shapes", () => {
    expect(ageAdjustedQuerySchema.parse({ lv: "C00" }).lv).toBe("C00");
    expect(ageAdjustedQuerySchema.parse({ bezirk: "C03" }).bezirk).toBe("C03");
    expect(ageAdjustedQuerySchema.safeParse({ lv: "" }).success).toBe(false);
    expect(
      ageAdjustedQuerySchema.safeParse({ lv: "123456789" }).success,
    ).toBe(false);
    expect(ageAdjustedQuerySchema.safeParse({ bezirk: "C-3" }).success).toBe(
      false,
    );
  });

  test("rejects out-of-range pages", () => {
    expect(ageAdjustedQuerySchema.safeParse({ page: "0" }).success).toBe(false);
    expect(ageAdjustedQuerySchema.safeParse({ page: "99999" }).success).toBe(
      false,
    );
  });
});
