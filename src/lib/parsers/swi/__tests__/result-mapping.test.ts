import { describe, it, expect } from "vitest";
import { GameResult } from "@/generated/prisma/client";
import { mapSwiResult } from "../result-mapping";

describe("mapSwiResult", () => {
  it.each([
    ["1-0", GameResult.WHITE_WIN],
    ["0-1", GameResult.BLACK_WIN],
    ["1/2-1/2", GameResult.DRAW],
    ["0.5-0.5", GameResult.DRAW],
    ["½-½", GameResult.DRAW],
    ["=", GameResult.DRAW],
    ["+/-", GameResult.WHITE_WIN_FORFEIT],
    ["-/+", GameResult.BLACK_WIN_FORFEIT],
    ["0-0", GameResult.DOUBLE_FORFEIT],
    ["F-F", GameResult.DOUBLE_FORFEIT],
  ] as const)("maps %s -> %s", (token, expected) => {
    const mapped = mapSwiResult(token);
    expect(mapped.result).toBe(expected);
    expect(mapped.unrecognized).toBe(false);
  });

  it("tolerates surrounding whitespace", () => {
    expect(mapSwiResult("  1-0  ").result).toBe(GameResult.WHITE_WIN);
  });

  it("flags an unrecognized token as NOT_PLAYED + unrecognized", () => {
    const mapped = mapSwiResult("???");
    expect(mapped.result).toBe(GameResult.NOT_PLAYED);
    expect(mapped.unrecognized).toBe(true);
  });

  it("flags an empty token as unrecognized", () => {
    const mapped = mapSwiResult("");
    expect(mapped.unrecognized).toBe(true);
  });
});
