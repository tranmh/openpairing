import { describe, expect, it } from "vitest";
import { computeDwzSnapshot } from "../calculator";
import { resolveStartRating } from "@/lib/pairing/rating-snapshot";
import type { OpponentGame } from "../types";

function game(
  partial: Partial<OpponentGame> & {
    opponentRating: number;
    score: number;
    roundNumber: number;
  },
): OpponentGame {
  return {
    isForfeit: false,
    isBye: false,
    ...partial,
  };
}

/**
 * Regression for the "1530 → 2031 (+501)" bug.
 *
 * A player imported without a DWZ (frozen at ratingNationalAtStart = 0 at R1)
 * who later gains a real DWZ of 1530 must compute his preview off 1530 (the
 * live rating), NOT off 0. The buggy `start ?? live` kept 0 because `??` only
 * falls back on null/undefined; that forced the UNRATED first-DWZ performance
 * path, which (with 5 wins vs ~1230 opponents) bootstraps a ~2031 performance
 * rating — a bogus +501 "delta". `resolveStartRating(0, 1530)` returns 1530 so
 * the calculator takes the rated §3.5 path and produces a realistic delta.
 */
describe("DWZ start-rating fallback (resolveStartRating feeds live into the rated path)", () => {
  // Five wins against opponents around 1230. Resolved start-rating decides the
  // path: 0 → unrated first-DWZ bootstrap (~2031), 1530 → rated player update.
  const games: OpponentGame[] = [
    game({ opponentRating: 1230, score: 1, roundNumber: 1 }),
    game({ opponentRating: 1230, score: 1, roundNumber: 2 }),
    game({ opponentRating: 1230, score: 1, roundNumber: 3 }),
    game({ opponentRating: 1230, score: 1, roundNumber: 4 }),
    game({ opponentRating: 1230, score: 1, roundNumber: 5 }),
  ];

  it("start=0 + live=1530 resolves to 1530 (rated path, not the first-DWZ bootstrap)", () => {
    const ratingOld = resolveStartRating(0, 1530);
    expect(ratingOld).toBe(1530);

    const snap = computeDwzSnapshot({
      ratingOld,
      indexOld: 20,
      age: 30,
      games,
    });

    // Rated player path — NOT a first-DWZ assignment.
    expect(snap.isFirstDwz).toBe(false);
    expect(snap.insufficient).toBe(false);
    // A sane gain for sweeping 5 weaker opponents — nowhere near +501.
    expect(Math.abs(snap.delta)).toBeLessThan(200);
    expect(snap.delta).toBeGreaterThan(0);
  });

  it("contrast: feeding the unfixed start=0 takes the first-DWZ path (1675)", () => {
    // Demonstrates the bug the fix avoids: ratingOld=0 (what `?? ` produced)
    // bootstraps a first DWZ (the ~2031 / +501 artifact the user reported; with
    // the 100 % rule and the Erst-DWZ correction of Wertungsordnung 3.4 now:
    // 5/5 + a fictitious draw vs 1230 → Ri 1646.55 → 1646.55 + 0.08·353.45 = 1675).
    const buggy = computeDwzSnapshot({
      ratingOld: 0,
      indexOld: 20,
      age: 30,
      games,
    });
    expect(buggy.isFirstDwz).toBe(true);
    expect(buggy.ratingNew).toBe(1675);
  });
});
