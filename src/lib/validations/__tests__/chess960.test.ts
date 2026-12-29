import { describe, it, expect } from "vitest";
import { startingPositionOverrideSchema } from "../chess960";
import { tournamentFormSchema, tournamentDefaults } from "../tournament";

describe("startingPositionOverrideSchema", () => {
  it("accepts a bare SP override", () => {
    const r = startingPositionOverrideSchema.safeParse({ sp: 518 });
    expect(r.success).toBe(true);
  });

  it("accepts a FEN override", () => {
    const r = startingPositionOverrideSchema.safeParse({
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    });
    expect(r.success).toBe(true);
  });

  it("accepts a redraw request", () => {
    expect(startingPositionOverrideSchema.safeParse({ redraw: true }).success).toBe(true);
  });

  it("accepts a game-scoped override via pairingId", () => {
    expect(
      startingPositionOverrideSchema.safeParse({ sp: 0, pairingId: "p1" }).success,
    ).toBe(true);
  });

  it.each([
    ["empty body", {}],
    ["sp and fen together", { sp: 1, fen: "x" }],
    ["sp and redraw together", { sp: 1, redraw: true }],
    ["fen and redraw together", { fen: "x", redraw: true }],
    ["redraw false alone", { redraw: false }],
    ["sp out of range high", { sp: 960 }],
    ["sp out of range low", { sp: -1 }],
    ["sp non-integer", { sp: 1.5 }],
    ["both pairingId and boardPairingId", { sp: 1, pairingId: "p1", boardPairingId: "b1" }],
    ["overlong fen", { fen: "x".repeat(121) }],
  ])("rejects %s", (_label, body) => {
    expect(startingPositionOverrideSchema.safeParse(body).success).toBe(false);
  });
});

describe("tournamentFormSchema chess960 fields", () => {
  const base = { ...tournamentDefaults, name: "Test" };

  it("accepts chess960 with a mode", () => {
    const r = tournamentFormSchema.safeParse({
      ...base,
      chess960: true,
      chess960Mode: "GAME",
    });
    expect(r.success).toBe(true);
  });

  it("accepts a preset SP in TOURNAMENT mode", () => {
    const r = tournamentFormSchema.safeParse({
      ...base,
      chess960: true,
      chess960Mode: "TOURNAMENT",
      chess960Sp: 518,
    });
    expect(r.success).toBe(true);
  });

  it("rejects chess960Sp when chess960 is off", () => {
    const r = tournamentFormSchema.safeParse({ ...base, chess960Sp: 518 });
    expect(r.success).toBe(false);
  });

  it("rejects chess960Sp outside TOURNAMENT mode", () => {
    const r = tournamentFormSchema.safeParse({
      ...base,
      chess960: true,
      chess960Mode: "ROUND",
      chess960Sp: 518,
    });
    expect(r.success).toBe(false);
  });

  it("rejects out-of-range SP", () => {
    const r = tournamentFormSchema.safeParse({
      ...base,
      chess960: true,
      chess960Mode: "TOURNAMENT",
      chess960Sp: 960,
    });
    expect(r.success).toBe(false);
  });

  it("defaults keep chess960 off", () => {
    expect(tournamentDefaults.chess960).toBe(false);
    expect(tournamentDefaults.chess960Mode).toBe("ROUND");
    expect(tournamentDefaults.chess960Sp).toBeNull();
  });
});
