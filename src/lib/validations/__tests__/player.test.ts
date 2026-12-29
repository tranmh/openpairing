import { describe, it, expect } from "vitest";
import { playerFormSchema, playerDefaults } from "../player";

describe("playerFormSchema", () => {
  it("accepts minimal valid player", () => {
    const result = playerFormSchema.safeParse({ name: "Doe, John" });
    expect(result.success).toBe(true);
  });

  it("rejects empty name", () => {
    const result = playerFormSchema.safeParse({ name: "" });
    expect(result.success).toBe(false);
  });

  describe("birthDate (year-only OR full date)", () => {
    it("accepts a 4-digit year only", () => {
      const result = playerFormSchema.safeParse({ name: "P1", birthDate: "1966" });
      expect(result.success).toBe(true);
      expect(result.data!.birthDate).toBe("1966");
    });

    it("accepts a full YYYY-MM-DD date", () => {
      const result = playerFormSchema.safeParse({ name: "P1", birthDate: "1966-03-21" });
      expect(result.success).toBe(true);
      expect(result.data!.birthDate).toBe("1966-03-21");
    });

    it("accepts an empty string (cleared field)", () => {
      const result = playerFormSchema.safeParse({ name: "P1", birthDate: "" });
      expect(result.success).toBe(true);
    });

    it("accepts omitting birthDate (undefined)", () => {
      const result = playerFormSchema.safeParse({ name: "P1" });
      expect(result.success).toBe(true);
      expect(result.data!.birthDate).toBeUndefined();
    });

    it("rejects garbage text", () => {
      const result = playerFormSchema.safeParse({ name: "P1", birthDate: "not-a-date" });
      expect(result.success).toBe(false);
    });

    it("rejects a 2-digit year", () => {
      const result = playerFormSchema.safeParse({ name: "P1", birthDate: "66" });
      expect(result.success).toBe(false);
    });

    it("rejects an out-of-range month", () => {
      const result = playerFormSchema.safeParse({ name: "P1", birthDate: "1966-13-01" });
      expect(result.success).toBe(false);
    });

    it("rejects a partial year-month", () => {
      const result = playerFormSchema.safeParse({ name: "P1", birthDate: "1966-03" });
      expect(result.success).toBe(false);
    });

    it("accepts the current year as a year-only value", () => {
      const year = String(new Date().getFullYear());
      const result = playerFormSchema.safeParse({ name: "P1", birthDate: year });
      expect(result.success).toBe(true);
    });

    it("rejects a future year (year-only)", () => {
      const future = String(new Date().getFullYear() + 1);
      const result = playerFormSchema.safeParse({ name: "P1", birthDate: future });
      expect(result.success).toBe(false);
    });

    it("rejects an implausibly old year (year-only)", () => {
      const result = playerFormSchema.safeParse({ name: "P1", birthDate: "1899" });
      expect(result.success).toBe(false);
    });

    it("rejects the degenerate year 0000", () => {
      const result = playerFormSchema.safeParse({ name: "P1", birthDate: "0000" });
      expect(result.success).toBe(false);
    });

    it("rejects a future full date", () => {
      const future = `${new Date().getFullYear() + 1}-01-01`;
      const result = playerFormSchema.safeParse({ name: "P1", birthDate: future });
      expect(result.success).toBe(false);
    });

    it("rejects a full date with an implausibly old year", () => {
      const result = playerFormSchema.safeParse({ name: "P1", birthDate: "1899-06-15" });
      expect(result.success).toBe(false);
    });
  });

  describe("pointsAdd (joker points)", () => {
    it("accepts pointsAdd = 0", () => {
      const result = playerFormSchema.safeParse({ name: "P1", pointsAdd: 0 });
      expect(result.success).toBe(true);
      expect(result.data!.pointsAdd).toBe(0);
    });

    it("accepts positive integer joker", () => {
      const result = playerFormSchema.safeParse({ name: "P1", pointsAdd: 100 });
      expect(result.success).toBe(true);
      expect(result.data!.pointsAdd).toBe(100);
    });

    it("accepts fractional joker values", () => {
      const result = playerFormSchema.safeParse({ name: "P1", pointsAdd: 25.5 });
      expect(result.success).toBe(true);
      expect(result.data!.pointsAdd).toBe(25.5);
    });

    it("accepts large joker values", () => {
      const result = playerFormSchema.safeParse({ name: "P1", pointsAdd: 500 });
      expect(result.success).toBe(true);
    });

    it("rejects negative joker", () => {
      const result = playerFormSchema.safeParse({ name: "P1", pointsAdd: -1 });
      expect(result.success).toBe(false);
    });

    it("rejects negative fractional joker", () => {
      const result = playerFormSchema.safeParse({ name: "P1", pointsAdd: -0.5 });
      expect(result.success).toBe(false);
    });

    it("allows omitting pointsAdd (undefined)", () => {
      const result = playerFormSchema.safeParse({ name: "P1" });
      expect(result.success).toBe(true);
      expect(result.data!.pointsAdd).toBeUndefined();
    });

    it("pointsAdd not in defaults", () => {
      expect(playerDefaults.pointsAdd).toBeUndefined();
    });
  });

  describe("klassenstufe (grade level for school tournaments)", () => {
    it("accepts a plain grade number", () => {
      const result = playerFormSchema.safeParse({ name: "P1", klassenstufe: "5" });
      expect(result.success).toBe(true);
      expect(result.data!.klassenstufe).toBe("5");
    });

    it("accepts a grade with a class letter", () => {
      const result = playerFormSchema.safeParse({ name: "P1", klassenstufe: "5a" });
      expect(result.success).toBe(true);
      expect(result.data!.klassenstufe).toBe("5a");
    });

    it("accepts a non-numeric stage label (e.g. Q1)", () => {
      const result = playerFormSchema.safeParse({ name: "P1", klassenstufe: "Q1" });
      expect(result.success).toBe(true);
    });

    it("accepts an empty string (cleared field)", () => {
      const result = playerFormSchema.safeParse({ name: "P1", klassenstufe: "" });
      expect(result.success).toBe(true);
    });

    it("allows omitting klassenstufe (undefined)", () => {
      const result = playerFormSchema.safeParse({ name: "P1" });
      expect(result.success).toBe(true);
      expect(result.data!.klassenstufe).toBeUndefined();
    });

    it("klassenstufe not in defaults", () => {
      expect(playerDefaults.klassenstufe).toBeUndefined();
    });
  });
});
