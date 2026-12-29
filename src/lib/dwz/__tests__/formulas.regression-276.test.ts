// Regression for the "+276" public-standings bug.
//
// Public standings showed impossible rating previews for established players
// whose DWZ *index* simply wasn't imported (Player.dwzIndex === null → 0):
//   "Player A 2056 → 2332 (+276)" and "Player B 1998 → 2269 (+271)"
// after only three games.
//
// Root cause: developmentCoefficient() treated indexOld<=0 as a brand-new
// player (idx=1 ⇒ E capped at 5×1=5). With E=5 the swing
// ΔR = 800·(W-We)/(E+n) is ~4× too large for an established rated player.
//
// Fix: an established player (rating>0) with an unknown index (indexOld<=0)
// must use the experienced cap (E≤30), not the new-player cap.
//
// These cases use three UPSET wins against much stronger opponents — the
// realistic way a low We (and thus large W-We) arises for a 2000-strength
// player in three games.

import { describe, expect, it } from "vitest";
import { computeDwzSnapshot } from "../calculator";
import { deltaR, developmentCoefficient, expectedScore } from "../formulas";

function snapshotGames(opponents: number[]) {
  return opponents.map((opponentRating, i) => ({
    roundNumber: i + 1,
    opponentRating,
    score: 1, // win
    isForfeit: false,
    isBye: false,
  }));
}

describe("regression: +276 established-player-with-unknown-index", () => {
  it("Player A 2056, index unknown, 3 upset wins → realistic delta, NOT +276", () => {
    const ratingOld = 2056;
    const opponents = [2450, 2500, 2400];
    const snap = computeDwzSnapshot({
      ratingOld,
      age: null,
      indexOld: 0, // missing DWZ index — the trigger for the bug
      games: snapshotGames(opponents),
    });

    // With the bug E was capped at 5 → delta ≈ +271. After the fix the
    // experienced cap (E≤30) applies and the delta is bounded.
    expect(snap.delta).toBeLessThan(100);
    expect(snap.delta).toBeGreaterThan(0); // still a gain — these are upsets
    expect(snap.delta).not.toBe(276);
    expect(snap.ratingNew).toBeLessThan(2156); // <100 over old
    // The development coefficient must be the experienced cap, not 5.
    expect(snap.E).toBe(30);
  });

  it("Player B 1998, index unknown, 3 upset wins → bounded delta, NOT +271", () => {
    const ratingOld = 1998;
    const opponents = [2400, 2450, 2350];
    const snap = computeDwzSnapshot({
      ratingOld,
      age: null,
      indexOld: 0,
      games: snapshotGames(opponents),
    });

    expect(snap.delta).toBeLessThan(100);
    expect(snap.delta).toBeGreaterThan(0);
    expect(snap.delta).not.toBe(271);
    expect(snap.E).toBe(30);
  });

  it("the bug magnitude is real: at E=5 the same input would exceed +250", () => {
    // Demonstrates the 4× swing the fix removes. We recompute by hand with the
    // OLD (buggy) cap of 5 to document why the bug looked so dramatic.
    const ratingOld = 2056;
    const opponents = [2450, 2500, 2400];
    const n = opponents.length;
    const W = n; // all wins
    const We = opponents.reduce((s, o) => s + expectedScore(ratingOld, o), 0);

    const buggyDelta = deltaR({ E: 5, n, W, We });
    expect(Math.round(buggyDelta)).toBeGreaterThan(250); // the old, wrong swing

    // The fixed coefficient (E=30) shrinks it ~4×.
    const fixedE = developmentCoefficient({
      rating: ratingOld,
      age: null,
      indexOld: 0,
      W,
      We,
    });
    expect(fixedE).toBe(30);
    const fixedDelta = deltaR({ E: fixedE, n, W, We });
    expect(Math.round(fixedDelta)).toBeLessThan(100);
  });
});
