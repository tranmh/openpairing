import { describe, test, expect } from "vitest";
import { talentQuerySchema } from "../talent-query";

describe("talentQuerySchema", () => {
  test("defaults: DWZ, 12m window, U25, page 1", () => {
    expect(talentQuerySchema.parse({})).toEqual({
      type: "DWZ",
      window: "12m",
      ageBracket: "U25",
      page: 1,
    });
  });

  test("accepts every window; rejects an unknown one", () => {
    for (const w of ["1m", "3m", "6m", "12m"]) {
      expect(talentQuerySchema.parse({ window: w }).window).toBe(w);
    }
    expect(talentQuerySchema.safeParse({ window: "9m" }).success).toBe(false);
  });

  test("accepts every youth bracket", () => {
    for (const bracket of ["U8", "U10", "U12", "U14", "U16", "U18", "U20", "U25"]) {
      expect(talentQuerySchema.parse({ ageBracket: bracket }).ageBracket).toBe(
        bracket,
      );
    }
  });

  test("rejects senior brackets — the talent finder is youth-only", () => {
    expect(talentQuerySchema.safeParse({ ageBracket: "S50" }).success).toBe(false);
    expect(talentQuerySchema.safeParse({ ageBracket: "S65" }).success).toBe(false);
  });

  test("rejects unknown types and sexes; fails closed", () => {
    expect(talentQuerySchema.safeParse({ type: "NATIONAL" }).success).toBe(false);
    expect(talentQuerySchema.safeParse({ sex: "X" }).success).toBe(false);
  });

  test("page is coerced, bounded to the deep-offset cap, and never below 1", () => {
    expect(talentQuerySchema.parse({ page: "3" }).page).toBe(3);
    expect(talentQuerySchema.safeParse({ page: 0 }).success).toBe(false);
    expect(talentQuerySchema.safeParse({ page: 100000 }).success).toBe(false);
  });

  test("state is trimmed and length-bounded", () => {
    expect(talentQuerySchema.parse({ state: " Bayern " }).state).toBe("Bayern");
    expect(
      talentQuerySchema.safeParse({ state: "x".repeat(65) }).success,
    ).toBe(false);
  });

  test("lv/bezirk: accept short alphanumeric org codes, reject other shapes", () => {
    expect(talentQuerySchema.parse({ lv: "C00" }).lv).toBe("C00");
    expect(talentQuerySchema.parse({ bezirk: "C03" }).bezirk).toBe("C03");
    expect(talentQuerySchema.safeParse({ lv: "" }).success).toBe(false);
    expect(talentQuerySchema.safeParse({ lv: "123456789" }).success).toBe(
      false,
    );
    expect(talentQuerySchema.safeParse({ bezirk: "C-3" }).success).toBe(false);
  });
});
