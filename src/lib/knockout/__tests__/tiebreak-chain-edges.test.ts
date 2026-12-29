import { describe, it, expect } from "vitest";
import { aggregateAcrossTiebreakChain } from "../tiebreak-chain";

// ─── Batch 06 audit: tiebreak-chain edge pins ────────────
//
// tiebreak-chain.test.ts covers WHITE_WIN / BLACK_WIN / DRAW and the
// canonical-identity reattribution. These pins close the remaining
// mutation survivors: the forfeit result codes (deleting either case
// label survived the whole suite), the 0-score default branch, the
// unknown-slot child guard (`if (!c) continue`), the empty-input early
// return, and the slotNumber output ordering.

interface ChainRoundFixture {
  roundNumber: number;
  koTiebreakStage: "RAPID" | "BLITZ" | "ARMAGEDDON" | null;
  pairings: Array<{
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: string;
    koBracketSlot: number | null;
  }>;
}

describe("aggregateAcrossTiebreakChain — edges", () => {
  it("returns [] for an empty round list", () => {
    expect(aggregateAcrossTiebreakChain([])).toEqual([]);
  });

  it("scores forfeit results like their played counterparts (WHITE_WIN_FORFEIT / BLACK_WIN_FORFEIT)", () => {
    const parent: ChainRoundFixture = {
      roundNumber: 1,
      koTiebreakStage: null,
      pairings: [
        // g1: pA (white) wins by forfeit → pA +1.
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "WHITE_WIN_FORFEIT", koBracketSlot: 1 },
        // g2: colors flipped, black (= pA) wins by forfeit → pA +1.
        { whitePlayerId: "pB", blackPlayerId: "pA", result: "BLACK_WIN_FORFEIT", koBracketSlot: 1 },
      ],
    };

    expect(aggregateAcrossTiebreakChain([parent])).toEqual([
      {
        slotNumber: 1,
        playerAId: "pA",
        playerBId: "pB",
        playerAScore: 2,
        playerBScore: 0,
      },
    ]);
  });

  it("scores a forfeit draw (DRAW_FORFEIT) like a played draw — ½ to each side", () => {
    const parent: ChainRoundFixture = {
      roundNumber: 1,
      koTiebreakStage: null,
      pairings: [
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "DRAW_FORFEIT", koBracketSlot: 1 },
        { whitePlayerId: "pB", blackPlayerId: "pA", result: "WHITE_WIN", koBracketSlot: 1 },
      ],
    };

    expect(aggregateAcrossTiebreakChain([parent])).toEqual([
      {
        slotNumber: 1,
        playerAId: "pA",
        playerBId: "pB",
        playerAScore: 0.5,
        playerBScore: 1.5,
      },
    ]);
  });

  it("NOT_PLAYED (and any unknown result code) contributes 0 to both sides", () => {
    const parent: ChainRoundFixture = {
      roundNumber: 1,
      koTiebreakStage: null,
      pairings: [
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "DRAW", koBracketSlot: 1 },
      ],
    };
    const child: ChainRoundFixture = {
      roundNumber: 2,
      koTiebreakStage: "BLITZ",
      pairings: [
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "NOT_PLAYED", koBracketSlot: 1 },
        { whitePlayerId: "pB", blackPlayerId: "pA", result: "SOMETHING_ELSE", koBracketSlot: 1 },
      ],
    };

    // Parent draw stands; the unplayed/unknown child games add nothing.
    expect(aggregateAcrossTiebreakChain([parent, child])).toEqual([
      {
        slotNumber: 1,
        playerAId: "pA",
        playerBId: "pB",
        playerAScore: 0.5,
        playerBScore: 0.5,
      },
    ]);
  });

  it("ignores child pairings for a slot with no parent anchor (no phantom slots)", () => {
    const parent: ChainRoundFixture = {
      roundNumber: 1,
      koTiebreakStage: null,
      pairings: [
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "DRAW", koBracketSlot: 1 },
      ],
    };
    const child: ChainRoundFixture = {
      roundNumber: 2,
      koTiebreakStage: "RAPID",
      pairings: [
        // Slot 2 never existed in the parent — a stray/corrupt row must not
        // fabricate a match out of thin air.
        { whitePlayerId: "pX", blackPlayerId: "pY", result: "WHITE_WIN", koBracketSlot: 2 },
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "WHITE_WIN", koBracketSlot: 1 },
      ],
    };

    const result = aggregateAcrossTiebreakChain([parent, child]);
    expect(result).toEqual([
      {
        slotNumber: 1,
        playerAId: "pA",
        playerBId: "pB",
        playerAScore: 1.5,
        playerBScore: 0.5,
      },
    ]);
  });

  it("returns results sorted by slotNumber even when the parent lists slots in reverse", () => {
    const parent: ChainRoundFixture = {
      roundNumber: 1,
      koTiebreakStage: null,
      pairings: [
        { whitePlayerId: "pC", blackPlayerId: "pD", result: "WHITE_WIN", koBracketSlot: 2 },
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "BLACK_WIN", koBracketSlot: 1 },
      ],
    };

    expect(aggregateAcrossTiebreakChain([parent])).toEqual([
      { slotNumber: 1, playerAId: "pA", playerBId: "pB", playerAScore: 0, playerBScore: 1 },
      { slotNumber: 2, playerAId: "pC", playerBId: "pD", playerAScore: 1, playerBScore: 0 },
    ]);
  });
});
