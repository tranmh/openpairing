import { describe, it, expect } from "vitest";
import { advanceDoubleElimination } from "../advancement";
import type { KoMatchResult } from "../types";

const result = (
  slot: number,
  a: string,
  b: string,
  aScore: number,
  bScore: number,
): KoMatchResult => ({
  slotNumber: slot,
  playerAId: a,
  playerBId: b,
  playerAScore: aScore,
  playerBScore: bScore,
});

// ─── Loser-bracket feed order (mutation pins) ───────────────────────
//
// advanceDoubleElimination interleaves loser-bracket winners with the
// freshly dropped winner-bracket losers in REVERSED drop order, so a
// player never immediately rematches the opponent who just beat them.
// Every existing test asserted this via Set equality, so deleting the
// `.reverse()` (or swapping the interleave order) survived the whole
// suite. These tests pin the exact slot order.

describe("advanceDoubleElimination — loser-bracket interleave order", () => {
  it("interleaves LB winners with REVERSED drops: [w1, d2, w2, d1]", () => {
    const winnerResults = [
      result(1, "a", "d1", 1, 0), // a advances, d1 drops
      result(2, "b", "d2", 1, 0), // b advances, d2 drops
    ];
    const loserResults = [
      result(1, "w1", "x", 1, 0), // w1 survives LB, x eliminated
      result(2, "w2", "y", 1, 0), // w2 survives LB, y eliminated
    ];

    const out = advanceDoubleElimination(winnerResults, loserResults);
    expect(out.nextLoserSlots.map((s) => s.playerId)).toEqual([
      "w1",
      "d2",
      "w2",
      "d1",
    ]);
    expect(out.nextLoserSlots.map((s) => s.slotNumber)).toEqual([1, 2, 3, 4]);
    expect(out.eliminated).toEqual(["x", "y"]);
  });

  it("8-player concrete case: reversal prevents the immediate W-R1 rematch", () => {
    // W-R1 history (not passed in, reasoning only): p4 beat p5 in pair 2.
    // W-R2: p1 beats p4, p2 beats p3 → drops [p4, p3].
    // L-R1: p5 beat p8, p6 beat p7 → LB winners [p5, p6].
    // Without the reversal, L-R2 would pair p5 v p4 — an immediate rematch
    // of W-R1 pair 2. With it: (p5, p3) and (p6, p4).
    const winnerResults = [
      result(1, "p1", "p4", 1, 0),
      result(2, "p2", "p3", 1, 0),
    ];
    const loserResults = [
      result(1, "p5", "p8", 1, 0),
      result(2, "p6", "p7", 1, 0),
    ];

    const out = advanceDoubleElimination(winnerResults, loserResults);
    expect(out.nextLoserSlots.map((s) => s.playerId)).toEqual([
      "p5",
      "p3",
      "p6",
      "p4",
    ]);
  });

  it("unequal lengths — more LB winners than drops: [w1, d1, w2]", () => {
    const winnerResults = [result(1, "a", "d1", 1, 0)];
    const loserResults = [
      result(1, "w1", "x", 1, 0),
      result(2, "w2", "y", 1, 0),
    ];

    const out = advanceDoubleElimination(winnerResults, loserResults);
    expect(out.nextLoserSlots.map((s) => s.playerId)).toEqual([
      "w1",
      "d1",
      "w2",
    ]);
    expect(out.nextLoserSlots.map((s) => s.slotNumber)).toEqual([1, 2, 3]);
  });

  it("unequal lengths — more drops than LB winners: [w1, d2, d1]", () => {
    const winnerResults = [
      result(1, "a", "d1", 1, 0),
      result(2, "b", "d2", 1, 0),
    ];
    const loserResults = [result(1, "w1", "x", 1, 0)];

    const out = advanceDoubleElimination(winnerResults, loserResults);
    expect(out.nextLoserSlots.map((s) => s.playerId)).toEqual([
      "w1",
      "d2",
      "d1",
    ]);
  });

  it("first LB round (no prior loser results): drops kept in match order", () => {
    const winnerResults = [
      result(1, "p1", "p8", 1, 0),
      result(2, "p4", "p5", 1, 0),
      result(3, "p2", "p7", 1, 0),
      result(4, "p3", "p6", 1, 0),
    ];

    const out = advanceDoubleElimination(winnerResults, []);
    // Losers of bracket-adjacent pairs meet: (p8, p5) and (p7, p6) — never
    // the player who just beat them.
    expect(out.nextLoserSlots.map((s) => s.playerId)).toEqual([
      "p8",
      "p5",
      "p7",
      "p6",
    ]);
    expect(out.eliminated).toEqual([]);
  });
});
