import { describe, test, expect } from "vitest";
import { percentileMapQuerySchema } from "../percentile-map-query";

describe("percentileMapQuerySchema", () => {
  test("defaults to DWZ with no state/sex", () => {
    expect(percentileMapQuerySchema.parse({})).toEqual({ type: "DWZ" });
  });

  test("accepts every rating type", () => {
    for (const type of [
      "DWZ",
      "FIDE_STANDARD",
      "FIDE_RAPID",
      "FIDE_BLITZ",
    ] as const) {
      expect(percentileMapQuerySchema.safeParse({ type }).success).toBe(true);
    }
  });

  test("rejects an unknown or lowercased type (fails closed)", () => {
    expect(percentileMapQuerySchema.safeParse({ type: "ELO" }).success).toBe(
      false,
    );
    expect(percentileMapQuerySchema.safeParse({ type: "dwz" }).success).toBe(
      false,
    );
  });

  test("accepts and trims a state", () => {
    expect(
      percentileMapQuerySchema.parse({ state: "  Baden-Württemberg  " }),
    ).toEqual({ type: "DWZ", state: "Baden-Württemberg" });
  });

  test("rejects empty/whitespace-only or overlong state", () => {
    expect(percentileMapQuerySchema.safeParse({ state: "" }).success).toBe(
      false,
    );
    expect(percentileMapQuerySchema.safeParse({ state: "   " }).success).toBe(
      false,
    );
    expect(
      percentileMapQuerySchema.safeParse({ state: "x".repeat(65) }).success,
    ).toBe(false);
  });

  test("lv/bezirk: accept short alphanumeric org codes, reject other shapes", () => {
    expect(percentileMapQuerySchema.parse({ lv: "C00" }).lv).toBe("C00");
    expect(percentileMapQuerySchema.parse({ bezirk: "C03" }).bezirk).toBe(
      "C03",
    );
    expect(percentileMapQuerySchema.safeParse({ lv: "" }).success).toBe(false);
    expect(
      percentileMapQuerySchema.safeParse({ lv: "123456789" }).success,
    ).toBe(false);
    expect(
      percentileMapQuerySchema.safeParse({ bezirk: "C-3" }).success,
    ).toBe(false);
  });

  test("accepts sex M/F only", () => {
    expect(percentileMapQuerySchema.safeParse({ sex: "M" }).success).toBe(true);
    expect(percentileMapQuerySchema.safeParse({ sex: "F" }).success).toBe(true);
    expect(percentileMapQuerySchema.safeParse({ sex: "X" }).success).toBe(false);
    expect(percentileMapQuerySchema.safeParse({ sex: "" }).success).toBe(false);
  });

  test("has no page or ageBracket keys in the parsed output", () => {
    const v = percentileMapQuerySchema.parse({ type: "FIDE_BLITZ" });
    expect(v).not.toHaveProperty("page");
    expect(v).not.toHaveProperty("ageBracket");
  });
});
