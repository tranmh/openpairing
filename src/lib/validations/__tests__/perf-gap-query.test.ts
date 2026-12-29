import { describe, it, expect } from "vitest";
import { perfGapQuerySchema } from "../perf-gap-query";

describe("perfGapQuerySchema", () => {
  it("applies defaults for an empty query (no age filter, page 1)", () => {
    const parsed = perfGapQuerySchema.parse({});
    expect(parsed.page).toBe(1);
    expect(parsed.ageBracket).toBeUndefined();
    expect(parsed.state).toBeUndefined();
    expect(parsed.sex).toBeUndefined();
  });

  it("accepts every age bracket, including senior brackets", () => {
    for (const ageBracket of ["U8", "U14", "U25", "S50", "S65"]) {
      expect(perfGapQuerySchema.parse({ ageBracket }).ageBracket).toBe(
        ageBracket,
      );
    }
  });

  it("rejects an unknown age bracket (fails closed)", () => {
    expect(perfGapQuerySchema.safeParse({ ageBracket: "U9" }).success).toBe(
      false,
    );
    expect(perfGapQuerySchema.safeParse({ ageBracket: "bogus" }).success).toBe(
      false,
    );
  });

  it("accepts M/F sex and rejects anything else", () => {
    expect(perfGapQuerySchema.parse({ sex: "F" }).sex).toBe("F");
    expect(perfGapQuerySchema.safeParse({ sex: "X" }).success).toBe(false);
  });

  it("coerces page from a string and rejects page < 1", () => {
    expect(perfGapQuerySchema.parse({ page: "3" }).page).toBe(3);
    expect(perfGapQuerySchema.safeParse({ page: "0" }).success).toBe(false);
    expect(perfGapQuerySchema.safeParse({ page: "-2" }).success).toBe(false);
  });

  it("trims and length-guards the state filter", () => {
    expect(perfGapQuerySchema.parse({ state: " Bayern " }).state).toBe("Bayern");
    expect(perfGapQuerySchema.safeParse({ state: "" }).success).toBe(false);
    expect(
      perfGapQuerySchema.safeParse({ state: "x".repeat(65) }).success,
    ).toBe(false);
  });

  it("lv/bezirk: accepts short alphanumeric org codes, rejects other shapes", () => {
    expect(perfGapQuerySchema.parse({ lv: "C00" }).lv).toBe("C00");
    expect(perfGapQuerySchema.parse({ bezirk: "C03" }).bezirk).toBe("C03");
    expect(perfGapQuerySchema.safeParse({ lv: "" }).success).toBe(false);
    expect(perfGapQuerySchema.safeParse({ lv: "123456789" }).success).toBe(
      false,
    );
    expect(perfGapQuerySchema.safeParse({ bezirk: "C-3" }).success).toBe(false);
  });
});
