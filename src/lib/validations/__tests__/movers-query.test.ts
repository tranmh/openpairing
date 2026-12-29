import { describe, it, expect } from "vitest";
import { moversQuerySchema } from "../movers-query";
import {
  MOVERS_DEFAULT_LIMIT,
  MOVERS_MAX_LIMIT,
} from "@/lib/rankings/movers";

describe("moversQuerySchema", () => {
  it("applies the board defaults for an empty query (DWZ, 30 days, gainers)", () => {
    expect(moversQuerySchema.parse({})).toEqual({
      type: "DWZ",
      window: 30,
      direction: "up",
      limit: MOVERS_DEFAULT_LIMIT,
    });
  });

  it("accepts all four rating types and rejects anything else", () => {
    for (const type of [
      "DWZ",
      "FIDE_STANDARD",
      "FIDE_RAPID",
      "FIDE_BLITZ",
    ] as const) {
      expect(moversQuerySchema.parse({ type }).type).toBe(type);
    }
    expect(moversQuerySchema.safeParse({ type: "DWZ_RAPID" }).success).toBe(false);
  });

  it("accepts the three windows as strings and yields numbers", () => {
    expect(moversQuerySchema.parse({ window: "30" }).window).toBe(30);
    expect(moversQuerySchema.parse({ window: "90" }).window).toBe(90);
    expect(moversQuerySchema.parse({ window: "365" }).window).toBe(365);
  });

  it("fails closed on any other window (no unbounded history scans)", () => {
    for (const window of ["1", "45", "3650", "abc", "30.5", ""]) {
      expect(moversQuerySchema.safeParse({ window }).success).toBe(false);
    }
  });

  it("accepts up/down and rejects other directions", () => {
    expect(moversQuerySchema.parse({ direction: "down" }).direction).toBe("down");
    expect(moversQuerySchema.safeParse({ direction: "sideways" }).success).toBe(
      false,
    );
  });

  it("coerces limit from a string and caps it at MOVERS_MAX_LIMIT", () => {
    expect(moversQuerySchema.parse({ limit: "10" }).limit).toBe(10);
    expect(
      moversQuerySchema.parse({ limit: String(MOVERS_MAX_LIMIT) }).limit,
    ).toBe(MOVERS_MAX_LIMIT);
    expect(
      moversQuerySchema.safeParse({ limit: String(MOVERS_MAX_LIMIT + 1) }).success,
    ).toBe(false);
    expect(moversQuerySchema.safeParse({ limit: "0" }).success).toBe(false);
    expect(moversQuerySchema.safeParse({ limit: "-5" }).success).toBe(false);
  });
});
