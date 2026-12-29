import { describe, expect, it } from "vitest";
import {
  arbiterControlSchema,
  MAX_CLOCK_MS,
  ONLINE_SETTINGS_DEFAULTS,
  onlineActionSchema,
  onlineChatSchema,
  onlineMoveSchema,
  onlineSettingsSchema,
  onlineStartSchema,
} from "../online";

const ok = (schema: { safeParse: (v: unknown) => { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe("online validations", () => {
  it("accepts UCI moves with an optional promotion only", () => {
    expect(ok(onlineMoveSchema, { uci: "e2e4" })).toBe(true);
    expect(ok(onlineMoveSchema, { uci: "e7e8q" })).toBe(true);
    for (const uci of ["e2e9", "e7e8k", "E2E4", "e2e4 ", "e2", "e2e4qq", ""]) {
      expect(ok(onlineMoveSchema, { uci })).toBe(false);
    }
  });

  it("accepts the four player actions", () => {
    for (const action of ["resign", "offer-draw", "accept-draw", "decline-draw"]) {
      expect(ok(onlineActionSchema, { action })).toBe(true);
    }
    expect(ok(onlineActionSchema, { action: "abort" })).toBe(false);
  });

  it("trims chat text and bounds it to 1..500", () => {
    expect(onlineChatSchema.parse({ text: "  hi  " })).toEqual({ text: "hi" });
    expect(ok(onlineChatSchema, { text: "   " })).toBe(false);
    expect(ok(onlineChatSchema, { text: "x".repeat(500) })).toBe(true);
    expect(ok(onlineChatSchema, { text: "x".repeat(501) })).toBe(false);
  });

  it("validates the arbiter controls", () => {
    for (const action of ["pause", "resume", "abort", "restart"]) {
      expect(ok(arbiterControlSchema, { action })).toBe(true);
    }
    expect(ok(arbiterControlSchema, { action: "set-clocks", whiteMs: 0, blackMs: MAX_CLOCK_MS })).toBe(true);
    expect(ok(arbiterControlSchema, { action: "set-clocks", whiteMs: -1, blackMs: 0 })).toBe(false);
    expect(ok(arbiterControlSchema, { action: "set-clocks", whiteMs: 0, blackMs: MAX_CLOCK_MS + 1 })).toBe(false);
    expect(ok(arbiterControlSchema, { action: "set-clocks", whiteMs: 1.5, blackMs: 0 })).toBe(false);
    expect(ok(arbiterControlSchema, { action: "adjudicate", result: "DOUBLE_FORFEIT" })).toBe(true);
    expect(ok(arbiterControlSchema, { action: "adjudicate", result: "BYE" })).toBe(false);
    expect(ok(arbiterControlSchema, { action: "explode" })).toBe(false);
  });

  it("starts a round, or one board, never two", () => {
    expect(ok(onlineStartSchema, {})).toBe(true);
    expect(ok(onlineStartSchema, { pairingId: "p1" })).toBe(true);
    expect(ok(onlineStartSchema, { boardPairingId: "bp1" })).toBe(true);
    expect(ok(onlineStartSchema, { pairingId: "p1", boardPairingId: "bp1" })).toBe(false);
    expect(ok(onlineStartSchema, { pairingId: "" })).toBe(false);
  });

  it("bounds the tournament settings", () => {
    expect(ok(onlineSettingsSchema, ONLINE_SETTINGS_DEFAULTS)).toBe(true);
    const at = (over: object) => ok(onlineSettingsSchema, { ...ONLINE_SETTINGS_DEFAULTS, ...over });
    expect(at({ onlineBaseMinutes: 1 })).toBe(true);
    expect(at({ onlineBaseMinutes: 180 })).toBe(true);
    expect(at({ onlineBaseMinutes: 0 })).toBe(false);
    expect(at({ onlineBaseMinutes: 181 })).toBe(false);
    expect(at({ onlineIncrementSeconds: 0 })).toBe(true);
    expect(at({ onlineIncrementSeconds: 60 })).toBe(true);
    expect(at({ onlineIncrementSeconds: 61 })).toBe(false);
    expect(at({ onlineIncrementSeconds: 2.5 })).toBe(false);
  });
});
