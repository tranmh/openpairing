import { describe, it, expect } from "vitest";
import { GameResult } from "@/generated/prisma/client";
import { mapTrfResult } from "../result-mapping";

describe("mapTrfResult — played games (with opponent)", () => {
  it("maps white wins (color=w, result=1) to WHITE_WIN", () => {
    expect(mapTrfResult({ color: "w", result: "1", hasOpponent: true })).toEqual({
      result: GameResult.WHITE_WIN,
    });
  });

  it("maps white losses (color=w, result=0) to BLACK_WIN", () => {
    expect(mapTrfResult({ color: "w", result: "0", hasOpponent: true })).toEqual({
      result: GameResult.BLACK_WIN,
    });
  });

  it("maps black wins (color=b, result=1) to BLACK_WIN", () => {
    expect(mapTrfResult({ color: "b", result: "1", hasOpponent: true })).toEqual({
      result: GameResult.BLACK_WIN,
    });
  });

  it("maps black losses (color=b, result=0) to WHITE_WIN", () => {
    expect(mapTrfResult({ color: "b", result: "0", hasOpponent: true })).toEqual({
      result: GameResult.WHITE_WIN,
    });
  });

  it("maps played draws (=), both colors, to DRAW", () => {
    expect(mapTrfResult({ color: "w", result: "=", hasOpponent: true })).toEqual({ result: GameResult.DRAW });
    expect(mapTrfResult({ color: "b", result: "=", hasOpponent: true })).toEqual({ result: GameResult.DRAW });
  });

  it("maps TRF16 'D' (draw, not rated / unplayed), both colors, to DRAW_FORFEIT", () => {
    expect(mapTrfResult({ color: "w", result: "D", hasOpponent: true })).toEqual({ result: "DRAW_FORFEIT" });
    expect(mapTrfResult({ color: "b", result: "D", hasOpponent: true })).toEqual({ result: "DRAW_FORFEIT" });
  });

  it("maps forfeit wins (+, W) preserving color: white→WHITE_WIN_FORFEIT, black→BLACK_WIN_FORFEIT", () => {
    expect(mapTrfResult({ color: "w", result: "+", hasOpponent: true })).toEqual({ result: GameResult.WHITE_WIN_FORFEIT });
    expect(mapTrfResult({ color: "w", result: "W", hasOpponent: true })).toEqual({ result: GameResult.WHITE_WIN_FORFEIT });
    expect(mapTrfResult({ color: "b", result: "+", hasOpponent: true })).toEqual({ result: GameResult.BLACK_WIN_FORFEIT });
    expect(mapTrfResult({ color: "b", result: "W", hasOpponent: true })).toEqual({ result: GameResult.BLACK_WIN_FORFEIT });
  });

  it("maps forfeit losses (-, L) flipping color: white→BLACK_WIN_FORFEIT, black→WHITE_WIN_FORFEIT", () => {
    expect(mapTrfResult({ color: "w", result: "-", hasOpponent: true })).toEqual({ result: GameResult.BLACK_WIN_FORFEIT });
    expect(mapTrfResult({ color: "w", result: "L", hasOpponent: true })).toEqual({ result: GameResult.BLACK_WIN_FORFEIT });
    expect(mapTrfResult({ color: "b", result: "-", hasOpponent: true })).toEqual({ result: GameResult.WHITE_WIN_FORFEIT });
    expect(mapTrfResult({ color: "b", result: "L", hasOpponent: true })).toEqual({ result: GameResult.WHITE_WIN_FORFEIT });
  });

  it("maps F with opponent to DOUBLE_FORFEIT regardless of color", () => {
    expect(mapTrfResult({ color: "w", result: "F", hasOpponent: true })).toEqual({ result: GameResult.DOUBLE_FORFEIT });
    expect(mapTrfResult({ color: "b", result: "F", hasOpponent: true })).toEqual({ result: GameResult.DOUBLE_FORFEIT });
  });
});

describe("mapTrfResult — byes (no opponent)", () => {
  it("maps H with no opponent to HALF_POINT_BYE", () => {
    expect(mapTrfResult({ color: "-", result: "H", hasOpponent: false })).toEqual({ result: GameResult.HALF_POINT_BYE });
  });

  it("maps U with no opponent to BYE (full point)", () => {
    expect(mapTrfResult({ color: "-", result: "U", hasOpponent: false })).toEqual({ result: GameResult.BYE });
  });

  it("maps + with no opponent to BYE (rare alt full-point form)", () => {
    expect(mapTrfResult({ color: "-", result: "+", hasOpponent: false })).toEqual({ result: GameResult.BYE });
  });

  it("maps Z with no opponent to ZERO_POINT_BYE", () => {
    expect(mapTrfResult({ color: "-", result: "Z", hasOpponent: false })).toEqual({ result: GameResult.ZERO_POINT_BYE });
  });

  it("maps F with no opponent to BYE (TRF16: F = full-point bye)", () => {
    expect(mapTrfResult({ color: "-", result: "F", hasOpponent: false })).toEqual({ result: GameResult.BYE });
  });

  it("maps bare - withdrawal (Lichess/SwissChess quirk) to ZERO_POINT_BYE with warning", () => {
    const out = mapTrfResult({ color: "-", result: "-", hasOpponent: false });
    expect(out.result).toBe(GameResult.ZERO_POINT_BYE);
    expect(out.warning?.code).toBe("BARE_DASH_AS_WITHDRAWAL");
  });
});

describe("mapTrfResult — fallback for unrecognized combinations", () => {
  it("returns NOT_PLAYED for unknown code without opponent", () => {
    // numeric '1' without opponent is nonsensical — fallback
    expect(mapTrfResult({ color: "-", result: "1", hasOpponent: false })).toEqual({ result: GameResult.NOT_PLAYED });
  });
});
