/// <reference types="vitest/globals" />
import { describe, test, expect } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import {
  mirrorResultForColorSwap,
  roundIsFullyResulted,
} from "../color-swap";
import { gameResultToScore, gameResultToBlackScore } from "../converter";

// Every member of the Prisma GameResult enum (prisma/schema.prisma).
// Kept as an explicit literal list so adding an enum member without updating
// the mirror map fails here as well as at typecheck time.
const ALL_RESULTS = [
  "WHITE_WIN",
  "BLACK_WIN",
  "DRAW",
  "WHITE_WIN_FORFEIT",
  "BLACK_WIN_FORFEIT",
  "DOUBLE_FORFEIT",
  "DRAW_FORFEIT",
  "BYE",
  "HALF_POINT_BYE",
  "ZERO_POINT_BYE",
  "NOT_PLAYED",
] as const satisfies readonly GameResult[];

/** Results that can legitimately sit on a two-player game (byes excluded). */
const NON_BYE_RESULTS = [
  "WHITE_WIN",
  "BLACK_WIN",
  "DRAW",
  "WHITE_WIN_FORFEIT",
  "BLACK_WIN_FORFEIT",
  "DOUBLE_FORFEIT",
  "DRAW_FORFEIT",
  "NOT_PLAYED",
] as const satisfies readonly GameResult[];

/** Results where exactly one point is distributed between the two seats. */
const ZERO_SUM_RESULTS = [
  "WHITE_WIN",
  "BLACK_WIN",
  "DRAW",
  "WHITE_WIN_FORFEIT",
  "BLACK_WIN_FORFEIT",
  "DRAW_FORFEIT",
] as const satisfies readonly GameResult[];

const EXPECTED: Record<GameResult, GameResult> = {
  WHITE_WIN: "BLACK_WIN",
  BLACK_WIN: "WHITE_WIN",
  WHITE_WIN_FORFEIT: "BLACK_WIN_FORFEIT",
  BLACK_WIN_FORFEIT: "WHITE_WIN_FORFEIT",
  DRAW: "DRAW",
  DOUBLE_FORFEIT: "DOUBLE_FORFEIT",
  DRAW_FORFEIT: "DRAW_FORFEIT",
  NOT_PLAYED: "NOT_PLAYED",
  // Byes never get swapped (the route rejects them), but the mapping must be
  // defined and side-effect-free rather than throwing.
  BYE: "BYE",
  HALF_POINT_BYE: "HALF_POINT_BYE",
  ZERO_POINT_BYE: "ZERO_POINT_BYE",
};

describe("mirrorResultForColorSwap — full enum table", () => {
  test.each(ALL_RESULTS)("%s mirrors to the expected member", (result) => {
    expect(mirrorResultForColorSwap(result)).toBe(EXPECTED[result]);
  });

  test.each(ALL_RESULTS)("%s is covered (never returns undefined)", (result) => {
    expect(ALL_RESULTS).toContain(mirrorResultForColorSwap(result));
  });

  test.each(ALL_RESULTS)("mirroring %s twice is the identity (involution)", (result) => {
    expect(mirrorResultForColorSwap(mirrorResultForColorSwap(result))).toBe(result);
  });

  test("decisive results flip sides", () => {
    expect(mirrorResultForColorSwap("WHITE_WIN")).toBe("BLACK_WIN");
    expect(mirrorResultForColorSwap("BLACK_WIN")).toBe("WHITE_WIN");
    expect(mirrorResultForColorSwap("WHITE_WIN_FORFEIT")).toBe("BLACK_WIN_FORFEIT");
    expect(mirrorResultForColorSwap("BLACK_WIN_FORFEIT")).toBe("WHITE_WIN_FORFEIT");
  });

  test("symmetric results are untouched", () => {
    for (const r of ["DRAW", "DOUBLE_FORFEIT", "DRAW_FORFEIT", "NOT_PLAYED"] as const) {
      expect(mirrorResultForColorSwap(r)).toBe(r);
    }
  });

  test("bye results are identity-mapped defensively", () => {
    for (const r of ["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"] as const) {
      expect(mirrorResultForColorSwap(r)).toBe(r);
    }
  });
});

describe("mirrorResultForColorSwap — score invariant (no player's score changes)", () => {
  // The players swap seats AND the result mirrors, so the point each *player*
  // receives is unchanged: the score that used to go to the white seat now
  // goes to the black seat and vice versa.
  test.each(NON_BYE_RESULTS)(
    "%s: the black seat after the swap scores what the white seat scored before",
    (result) => {
      const mirrored = mirrorResultForColorSwap(result);
      expect(gameResultToBlackScore(mirrored)).toBe(gameResultToScore(result));
    },
  );

  test.each(NON_BYE_RESULTS)(
    "%s: the white seat after the swap scores what the black seat scored before",
    (result) => {
      const mirrored = mirrorResultForColorSwap(result);
      expect(gameResultToScore(mirrored)).toBe(gameResultToBlackScore(result));
    },
  );

  test.each(ZERO_SUM_RESULTS)(
    "%s is zero-sum: score(mirror(r)) === 1 - score(r)",
    (result) => {
      expect(gameResultToScore(mirrorResultForColorSwap(result))).toBe(
        1 - gameResultToScore(result),
      );
    },
  );

  test.each(NON_BYE_RESULTS)(
    "%s: the total points distributed by the game are unchanged",
    (result) => {
      const mirrored = mirrorResultForColorSwap(result);
      expect(gameResultToScore(mirrored) + gameResultToBlackScore(mirrored)).toBe(
        gameResultToScore(result) + gameResultToBlackScore(result),
      );
    },
  );

  test("DOUBLE_FORFEIT and NOT_PLAYED stay 0/0 for both seats", () => {
    for (const r of ["DOUBLE_FORFEIT", "NOT_PLAYED"] as const) {
      const m = mirrorResultForColorSwap(r);
      expect(gameResultToScore(m)).toBe(0);
      expect(gameResultToBlackScore(m)).toBe(0);
    }
  });
});

describe("roundIsFullyResulted", () => {
  test("true when every pairing has a result", () => {
    expect(
      roundIsFullyResulted([
        { result: "WHITE_WIN" },
        { result: "DRAW" },
        { result: "BLACK_WIN_FORFEIT" },
      ]),
    ).toBe(true);
  });

  test("false when any pairing is still NOT_PLAYED", () => {
    expect(
      roundIsFullyResulted([{ result: "WHITE_WIN" }, { result: "NOT_PLAYED" }]),
    ).toBe(false);
  });

  test("false when a single pairing is NOT_PLAYED", () => {
    expect(roundIsFullyResulted([{ result: "NOT_PLAYED" }])).toBe(false);
  });

  test("byes do not block completion (BYE / HALF_POINT_BYE / ZERO_POINT_BYE count as resulted)", () => {
    expect(
      roundIsFullyResulted([
        { result: "WHITE_WIN" },
        { result: "BYE" },
        { result: "HALF_POINT_BYE" },
        { result: "ZERO_POINT_BYE" },
      ]),
    ).toBe(true);
  });

  test("DOUBLE_FORFEIT counts as resulted", () => {
    expect(roundIsFullyResulted([{ result: "DOUBLE_FORFEIT" }])).toBe(true);
  });

  test("an empty round is vacuously fully resulted (matches the auto-complete branch)", () => {
    expect(roundIsFullyResulted([])).toBe(true);
  });

  test("matches the non-KO auto-complete predicate for a bye-only round", () => {
    // A round consisting only of byes is COMPLETED under the existing
    // `!pairings.some(p => p.result === "NOT_PLAYED")` rule.
    expect(roundIsFullyResulted([{ result: "BYE" }, { result: "BYE" }])).toBe(true);
  });
});
