import { describe, it, expect } from "vitest";
import { clubTalentPipelineQuerySchema } from "../club-talent-pipeline-query";

describe("clubTalentPipelineQuerySchema", () => {
  it("applies defaults for an empty query", () => {
    const parsed = clubTalentPipelineQuerySchema.parse({});
    expect(parsed.sort).toBe("youthDelta_desc");
    expect(parsed.page).toBe(1);
    expect(parsed.state).toBeUndefined();
    expect(parsed.q).toBeUndefined();
  });

  it("accepts every valid sort", () => {
    for (const sort of [
      "youthDelta_desc",
      "youthCount_desc",
      "youthTop10_desc",
      "youthAgeAdjusted_desc",
      "name_asc",
    ]) {
      expect(clubTalentPipelineQuerySchema.parse({ sort }).sort).toBe(sort);
    }
  });

  it("rejects an unknown sort (fails closed)", () => {
    expect(clubTalentPipelineQuerySchema.safeParse({ sort: "bogus" }).success).toBe(
      false,
    );
  });

  it("coerces page from a string and rejects page < 1", () => {
    expect(clubTalentPipelineQuerySchema.parse({ page: "3" }).page).toBe(3);
    expect(clubTalentPipelineQuerySchema.safeParse({ page: "0" }).success).toBe(
      false,
    );
    expect(clubTalentPipelineQuerySchema.safeParse({ page: "-2" }).success).toBe(
      false,
    );
  });

  it("lv/bezirk: accepts short alphanumeric org codes, rejects other shapes", () => {
    expect(clubTalentPipelineQuerySchema.parse({ lv: "C00" }).lv).toBe("C00");
    expect(clubTalentPipelineQuerySchema.parse({ bezirk: "C03" }).bezirk).toBe(
      "C03",
    );
    expect(clubTalentPipelineQuerySchema.safeParse({ lv: "" }).success).toBe(
      false,
    );
    expect(
      clubTalentPipelineQuerySchema.safeParse({ lv: "123456789" }).success,
    ).toBe(false);
    expect(
      clubTalentPipelineQuerySchema.safeParse({ bezirk: "C-3" }).success,
    ).toBe(false);
  });

  it("trims and bounds q / state, rejecting over-long values", () => {
    expect(clubTalentPipelineQuerySchema.parse({ q: "  SC  " }).q).toBe("SC");
    expect(clubTalentPipelineQuerySchema.parse({ state: "  Bayern " }).state).toBe(
      "Bayern",
    );
    expect(
      clubTalentPipelineQuerySchema.safeParse({ q: "x".repeat(101) }).success,
    ).toBe(false);
    expect(
      clubTalentPipelineQuerySchema.safeParse({ state: "x".repeat(65) }).success,
    ).toBe(false);
  });
});
