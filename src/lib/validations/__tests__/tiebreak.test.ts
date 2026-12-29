import { describe, it, expect } from "vitest";
import { tiebreakConfigPutSchema } from "../tiebreak";

describe("tiebreakConfigPutSchema", () => {
  it("accepts parameters: null (DB returns null for paramless tiebreaks)", () => {
    const result = tiebreakConfigPutSchema.safeParse({
      tiebreaks: [{ type: "POINTS", priority: 1, parameters: null }],
    });
    expect(result.success).toBe(true);
  });

  it("accepts parameters omitted entirely", () => {
    const result = tiebreakConfigPutSchema.safeParse({
      tiebreaks: [{ type: "POINTS", priority: 1 }],
    });
    expect(result.success).toBe(true);
  });

  it("accepts a populated parameters object", () => {
    const result = tiebreakConfigPutSchema.safeParse({
      tiebreaks: [{ type: "BUCHHOLZ", priority: 1, parameters: { cutWorst: 1 } }],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.tiebreaks[0].parameters).toEqual({ cutWorst: 1 });
    }
  });

  it("accepts a mixed list of null, omitted, and populated parameters", () => {
    const result = tiebreakConfigPutSchema.safeParse({
      tiebreaks: [
        { type: "POINTS", priority: 1, parameters: null },
        { type: "BUCHHOLZ_CUT1", priority: 2 },
        { type: "BUCHHOLZ", priority: 3, parameters: { cutWorst: 1 } },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("rejects a non-positive priority", () => {
    const result = tiebreakConfigPutSchema.safeParse({
      tiebreaks: [{ type: "POINTS", priority: 0, parameters: null }],
    });
    expect(result.success).toBe(false);
  });
});
