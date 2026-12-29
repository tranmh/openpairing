import { describe, it, expect } from "vitest";
import {
  ingestFeedCreateSchema,
  ingestFeedUpdateSchema,
} from "@/lib/validations/ingest-feed";

describe("ingestFeedCreateSchema", () => {
  it("fills in defaults for omitted fields", () => {
    const parsed = ingestFeedCreateSchema.parse({ source: "LICHESS", ref: "abc" });
    expect(parsed).toStrictEqual({
      source: "LICHESS",
      ref: "abc",
      mode: "SINGLE",
      status: "PAUSED",
      intervalMinutes: 60,
      publishOnIngest: false,
      ratedFide: false,
      ratedNational: false,
    });
  });

  it("requires source and ref", () => {
    expect(ingestFeedCreateSchema.safeParse({ label: "x" }).success).toBe(false);
  });
});

describe("ingestFeedUpdateSchema", () => {
  it("parses { label } to exactly { label } — no create defaults leak in", () => {
    const parsed = ingestFeedUpdateSchema.parse({ label: "x" });
    expect(parsed).toStrictEqual({ label: "x" });
    expect(Object.keys(parsed)).toEqual(["label"]);
  });

  it("parses an empty patch to an empty object", () => {
    expect(ingestFeedUpdateSchema.parse({})).toStrictEqual({});
  });

  it("keeps explicitly provided values, including false / ownerUserId null", () => {
    expect(
      ingestFeedUpdateSchema.parse({ status: "ACTIVE", ratedFide: false, ownerUserId: null }),
    ).toStrictEqual({ status: "ACTIVE", ratedFide: false, ownerUserId: null });
  });

  it("still validates provided fields", () => {
    expect(ingestFeedUpdateSchema.safeParse({ intervalMinutes: 1 }).success).toBe(false);
    expect(ingestFeedUpdateSchema.safeParse({ mode: "BOTH" }).success).toBe(false);
  });
});
