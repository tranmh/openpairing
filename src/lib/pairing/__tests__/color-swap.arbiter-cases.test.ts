/**
 * Arbiter cases: the colour correction. The stored result is white-relative,
 * so swapping the seats must mirror it or the point moves to the other
 * player. Checked by the points each PLAYER holds, before and after.
 */
import { describe, expect, it } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import { mirrorResultForColorSwap, roundIsFullyResulted } from "../color-swap";
import { gameResultToScore } from "../converter";

const ALL: GameResult[] = [
  "WHITE_WIN",
  "BLACK_WIN",
  "DRAW",
  "WHITE_WIN_FORFEIT",
  "BLACK_WIN_FORFEIT",
  "DOUBLE_FORFEIT",
  "DRAW_FORFEIT",
  "NOT_PLAYED",
  "BYE",
  "HALF_POINT_BYE",
  "ZERO_POINT_BYE",
];

/** Points of (white, black) for a two-seat result, from the scoring rule (double forfeit: 0–0). */
function points(r: GameResult): [number, number] {
  if (r === "DOUBLE_FORFEIT" || r === "NOT_PLAYED") return [0, 0];
  const w = gameResultToScore(r);
  return [w, 1 - w];
}

describe("mirrorResultForColorSwap", () => {
  it.each(ALL)("is an involution for %s", (r) => {
    expect(mirrorResultForColorSwap(mirrorResultForColorSwap(r))).toBe(r);
  });

  it.each(["WHITE_WIN", "BLACK_WIN", "DRAW", "WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW_FORFEIT", "NOT_PLAYED"] as GameResult[])(
    "%s: each player keeps their points after the seats are swapped",
    (r) => {
      const [wBefore, bBefore] = points(r);
      const [wAfter, bAfter] = points(mirrorResultForColorSwap(r));
      // The old white is now black and vice versa.
      expect([bAfter, wAfter]).toEqual([wBefore, bBefore]);
    },
  );

  it("a forfeit stays a forfeit (never turns into a played win)", () => {
    expect(mirrorResultForColorSwap("WHITE_WIN_FORFEIT")).toBe("BLACK_WIN_FORFEIT");
    expect(mirrorResultForColorSwap("BLACK_WIN_FORFEIT")).toBe("WHITE_WIN_FORFEIT");
  });

  it.each(["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"] as GameResult[])("a bye (%s) is left as it is", (r) => {
    expect(mirrorResultForColorSwap(r)).toBe(r);
  });
});

describe("roundIsFullyResulted", () => {
  it("an empty round counts as fully resulted (nothing open)", () => {
    expect(roundIsFullyResulted([])).toBe(true);
  });
  it("one game still open keeps the round open", () => {
    expect(roundIsFullyResulted([{ result: "WHITE_WIN" }, { result: "NOT_PLAYED" }])).toBe(false);
  });
  it("byes of every kind are results", () => {
    expect(roundIsFullyResulted([{ result: "BYE" }, { result: "HALF_POINT_BYE" }, { result: "ZERO_POINT_BYE" }])).toBe(true);
  });
  it("a double forfeit closes its game", () => {
    expect(roundIsFullyResulted([{ result: "DOUBLE_FORFEIT" }, { result: "DRAW" }])).toBe(true);
  });
  it("swapping colours never changes whether the round is fully resulted", () => {
    for (const r of ALL) {
      expect(roundIsFullyResulted([{ result: mirrorResultForColorSwap(r) }])).toBe(roundIsFullyResulted([{ result: r }]));
    }
  });
});
