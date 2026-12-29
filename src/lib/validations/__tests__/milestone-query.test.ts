import { describe, test, expect } from "vitest";
import { milestoneQuerySchema } from "../milestone-query";

describe("milestoneQuerySchema", () => {
  test("defaults: DWZ, threshold 1800, censored hidden, page 1", () => {
    const v = milestoneQuerySchema.parse({});
    expect(v).toMatchObject({
      type: "DWZ",
      threshold: 1800,
      includeCensored: false,
      page: 1,
    });
    expect(v.sex).toBeUndefined();
    expect(v.state).toBeUndefined();
  });

  test("threshold accepts the six milestones (coerced from strings)", () => {
    for (const t of ["1200", "1400", "1600", "1800", "2000", "2200"]) {
      expect(milestoneQuerySchema.parse({ threshold: t }).threshold).toBe(Number(t));
    }
  });

  test("threshold fails closed on non-milestone values", () => {
    for (const t of ["1500", "1000", "2400", "abc", "0"]) {
      expect(milestoneQuerySchema.safeParse({ threshold: t }).success).toBe(false);
    }
  });

  test("includeCensored: 'true' → true, 'false' → false (no RISK-022 coercion)", () => {
    expect(milestoneQuerySchema.parse({ includeCensored: "true" }).includeCensored).toBe(true);
    expect(milestoneQuerySchema.parse({ includeCensored: "false" }).includeCensored).toBe(false);
    expect(milestoneQuerySchema.parse({}).includeCensored).toBe(false);
  });

  test("includeCensored rejects arbitrary strings (fail closed, unlike coerce.boolean)", () => {
    expect(milestoneQuerySchema.safeParse({ includeCensored: "1" }).success).toBe(false);
    expect(milestoneQuerySchema.safeParse({ includeCensored: "yes" }).success).toBe(false);
  });

  test("type enum fails closed", () => {
    expect(milestoneQuerySchema.safeParse({ type: "NATIONAL" }).success).toBe(false);
    expect(milestoneQuerySchema.parse({ type: "FIDE_BLITZ" }).type).toBe("FIDE_BLITZ");
  });

  test("lv/bezirk: accept short alphanumeric org codes, reject other shapes", () => {
    expect(milestoneQuerySchema.parse({ lv: "C00" }).lv).toBe("C00");
    expect(milestoneQuerySchema.parse({ bezirk: "C03" }).bezirk).toBe("C03");
    expect(milestoneQuerySchema.safeParse({ lv: "" }).success).toBe(false);
    expect(milestoneQuerySchema.safeParse({ lv: "123456789" }).success).toBe(
      false,
    );
    expect(milestoneQuerySchema.safeParse({ bezirk: "C-3" }).success).toBe(
      false,
    );
  });

  test("sex enum, state length, and page cap are enforced", () => {
    expect(milestoneQuerySchema.safeParse({ sex: "X" }).success).toBe(false);
    expect(milestoneQuerySchema.safeParse({ state: "x".repeat(65) }).success).toBe(false);
    expect(milestoneQuerySchema.safeParse({ page: "0" }).success).toBe(false);
    expect(milestoneQuerySchema.safeParse({ page: "9999" }).success).toBe(false);
  });
});
