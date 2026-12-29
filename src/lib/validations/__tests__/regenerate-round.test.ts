import { describe, it, expect } from "vitest";
import { regenerateRoundSchema } from "../pairing";

/** Body of POST /api/tournaments/[id]/rounds/[roundNumber]/regenerate. */
describe("regenerateRoundSchema", () => {
  it("accepts an empty body (full regenerate, today's behaviour)", () => {
    expect(regenerateRoundSchema.parse({})).toEqual({});
  });

  it("accepts keepPaired: true (pair the rest automatically)", () => {
    expect(regenerateRoundSchema.parse({ keepPaired: true })).toEqual({ keepPaired: true });
  });

  it("accepts keepPaired: false", () => {
    expect(regenerateRoundSchema.parse({ keepPaired: false })).toEqual({ keepPaired: false });
  });

  it.each(["yes", 1, null])("rejects a non-boolean keepPaired (%s)", (v) => {
    expect(regenerateRoundSchema.safeParse({ keepPaired: v }).success).toBe(false);
  });
});
