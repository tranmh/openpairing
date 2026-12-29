import { describe, expect, it } from "vitest";
import {
  broadcastManualMatchSchema,
  broadcastSourceDefaults,
  broadcastSourceSchema,
  broadcastSourceUpdateSchema,
} from "../broadcast";

describe("broadcastSourceSchema", () => {
  it("accepts the defaults with a URL for PGN_URL", () => {
    const parsed = broadcastSourceSchema.parse({
      ...broadcastSourceDefaults,
      url: "https://example.com/games.pgn",
    });
    expect(parsed.pollSeconds).toBe(10);
    expect(parsed.suggestResults).toBe(false);
    expect(parsed.roundId).toBeNull();
  });

  it("requires a URL for PGN_URL and LIVECHESS, not for PGN_UPLOAD", () => {
    expect(broadcastSourceSchema.safeParse({ kind: "PGN_URL" }).success).toBe(false);
    expect(broadcastSourceSchema.safeParse({ kind: "LIVECHESS" }).success).toBe(false);
    expect(broadcastSourceSchema.safeParse({ kind: "PGN_UPLOAD" }).success).toBe(true);
  });

  it("rejects non-http(s) URLs", () => {
    expect(
      broadcastSourceSchema.safeParse({ kind: "PGN_URL", url: "ftp://example.com/x.pgn" }).success,
    ).toBe(false);
  });

  it("clamps pollSeconds to 5..120", () => {
    const ok = (pollSeconds: number) =>
      broadcastSourceSchema.safeParse({
        kind: "PGN_URL",
        url: "https://example.com/x.pgn",
        pollSeconds,
      }).success;
    expect(ok(5)).toBe(true);
    expect(ok(120)).toBe(true);
    expect(ok(4)).toBe(false);
    expect(ok(121)).toBe(false);
    expect(ok(10.5)).toBe(false);
  });

  it("validates the board mapping", () => {
    const ok = broadcastSourceSchema.safeParse({
      kind: "PGN_UPLOAD",
      boardMapping: { offset: -4, manual: { "12": "pairing-id" } },
    });
    expect(ok.success).toBe(true);
    const bad = broadcastSourceSchema.safeParse({
      kind: "PGN_UPLOAD",
      boardMapping: { manual: { "not-a-board": "pairing-id" } },
    });
    expect(bad.success).toBe(false);
  });
});

describe("broadcastSourceUpdateSchema", () => {
  it("accepts partial updates including status", () => {
    expect(broadcastSourceUpdateSchema.safeParse({ status: "PAUSED" }).success).toBe(true);
    expect(broadcastSourceUpdateSchema.safeParse({}).success).toBe(true);
    expect(broadcastSourceUpdateSchema.safeParse({ status: "BROKEN" }).success).toBe(false);
  });
});

describe("broadcastManualMatchSchema", () => {
  it("defaults both targets to null (clear)", () => {
    expect(broadcastManualMatchSchema.parse({})).toEqual({ pairingId: null, boardPairingId: null });
  });
});
