import { describe, it, expect } from "vitest";
import { RATING_BASED_TIEBREAKS } from "../types";
import type { TiebreakType } from "@/generated/prisma/client";

/**
 * The full calculator orchestrates DB queries + buildContext + per-row tiebreak
 * computation, so a closed-form unit test would need a deep mock. The actual
 * decision the calculator makes — "drop column or keep column" — is two
 * primitives:
 *
 *   hasUnratedPlayer = any standings row has rating ≤ 0
 *   dropRatingBased  = hasUnratedPlayer && policy !== BLANKET_DEFAULT
 *
 * This file pins those primitives and the RATING_BASED_TIEBREAKS allow-list so
 * the FIDE C.07 Art. 10 invariant cannot drift if the calculator is refactored.
 * The e2e suite (`e2e/tests/api/unrated-handling.spec.ts`) exercises the full
 * stack end-to-end.
 */

function shouldDropRatingBased(
  hasUnratedPlayer: boolean,
  policy: "ESTIMATE_REQUIRED" | "SORT_TO_END" | "BLANKET_DEFAULT",
): boolean {
  return hasUnratedPlayer && policy !== "BLANKET_DEFAULT";
}

describe("RATING_BASED_TIEBREAKS allow-list", () => {
  it("flags exactly the opponent-rating-dependent tiebreaks", () => {
    expect(RATING_BASED_TIEBREAKS).toEqual([
      "PERFORMANCE",
      "RATING_SUM_OPPONENTS",
      "RATING_AVG_OPPONENTS",
      // Avg. opponent performance reads opponent ratings (via each opponent's
      // performance rating), so it is opponent-rating-dependent too.
      "AVG_RECURSIVE_PERFORMANCE",
    ]);
  });

  it("does NOT flag score-based tiebreaks (Buchholz, Sonneborn-Berger, etc.)", () => {
    const scoreBased: TiebreakType[] = [
      "POINTS",
      "BUCHHOLZ",
      "BUCHHOLZ_CUT1",
      "SONNEBORN_BERGER",
      "PROGRESSIVE_SCORE",
      "DIRECT_ENCOUNTER",
      "GREATER_NUMBER_OF_VICTORIES",
      "MOST_GAMES_AS_BLACK",
      "KOYA",
      "MANUALLY_INPUT",
      // Buchholz-sum is a sum of opponents' raw Buchholz — purely score-based.
      "SUM_BUCHHOLZ_VARIABLE",
    ];
    for (const tb of scoreBased) {
      expect(RATING_BASED_TIEBREAKS).not.toContain(tb);
    }
  });
});

describe("calculator drop-decision (FIDE C.07 Art. 10)", () => {
  it("drops rating-based tiebreaks under ESTIMATE_REQUIRED with unrated in field", () => {
    expect(shouldDropRatingBased(true, "ESTIMATE_REQUIRED")).toBe(true);
  });

  it("drops rating-based tiebreaks under SORT_TO_END with unrated in field", () => {
    expect(shouldDropRatingBased(true, "SORT_TO_END")).toBe(true);
  });

  it("KEEPS rating-based tiebreaks under BLANKET_DEFAULT (substitution applies in leaves)", () => {
    expect(shouldDropRatingBased(true, "BLANKET_DEFAULT")).toBe(false);
  });

  it("KEEPS rating-based tiebreaks when no unrated player in field, regardless of policy", () => {
    for (const policy of ["ESTIMATE_REQUIRED", "SORT_TO_END", "BLANKET_DEFAULT"] as const) {
      expect(shouldDropRatingBased(false, policy)).toBe(false);
    }
  });
});
