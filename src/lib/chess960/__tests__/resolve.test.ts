import { describe, it, expect } from "vitest";
import { resolveChess960Sp } from "../resolve";

const base = {
  chess960: true,
  chess960Mode: "ROUND" as const,
  chess960Sp: null as number | null,
};

describe("resolveChess960Sp", () => {
  it("returns null when chess960 is disabled, regardless of stored values", () => {
    expect(
      resolveChess960Sp({
        tournament: { ...base, chess960: false, chess960Sp: 100 },
        round: { chess960Sp: 200 },
        game: { chess960Sp: 300 },
      }),
    ).toBeNull();
  });

  it("TOURNAMENT mode reads the tournament SP and ignores round/game", () => {
    expect(
      resolveChess960Sp({
        tournament: { ...base, chess960Mode: "TOURNAMENT", chess960Sp: 42 },
        round: { chess960Sp: 200 },
        game: { chess960Sp: 300 },
      }),
    ).toBe(42);
  });

  it("ROUND mode reads the round SP and ignores tournament/game", () => {
    expect(
      resolveChess960Sp({
        tournament: { ...base, chess960Sp: 42 },
        round: { chess960Sp: 200 },
        game: { chess960Sp: 300 },
      }),
    ).toBe(200);
  });

  it("GAME mode reads the game SP", () => {
    expect(
      resolveChess960Sp({
        tournament: { ...base, chess960Mode: "GAME" },
        round: { chess960Sp: 200 },
        game: { chess960Sp: 300 },
      }),
    ).toBe(300);
  });

  it("returns null when the relevant level is undrawn or absent", () => {
    expect(resolveChess960Sp({ tournament: base })).toBeNull();
    expect(
      resolveChess960Sp({ tournament: base, round: { chess960Sp: null } }),
    ).toBeNull();
    expect(
      resolveChess960Sp({
        tournament: { ...base, chess960Mode: "GAME" },
        round: { chess960Sp: 200 },
      }),
    ).toBeNull();
    expect(
      resolveChess960Sp({
        tournament: { ...base, chess960Mode: "TOURNAMENT" },
      }),
    ).toBeNull();
  });

  it("treats SP 0 as a drawn position, not as missing", () => {
    expect(
      resolveChess960Sp({
        tournament: base,
        round: { chess960Sp: 0 },
      }),
    ).toBe(0);
  });
});
