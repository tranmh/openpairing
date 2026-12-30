import { describe, it, expect } from "vitest";
import { aggregateAcrossTiebreakChain } from "../tiebreak-chain";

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

describe("aggregateAcrossTiebreakChain", () => {
  it("returns the parent round results unchanged when there is no chain", () => {
    const parent: ChainRoundFixture = {
      roundNumber: 1,
      koTiebreakStage: null,
      pairings: [
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "WHITE_WIN", koBracketSlot: 1 },
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "WHITE_WIN", koBracketSlot: 1 },
      ],
    };

    const result = aggregateAcrossTiebreakChain([parent]);
    expect(result).toEqual([
      {
        slotNumber: 1,
        playerAId: "pA",
        playerBId: "pB",
        playerAScore: 2,
        playerBScore: 0,
      },
    ]);
  });

  it("merges parent + child round scores per slot (decisive child resolves a tied parent)", () => {
    const parent: ChainRoundFixture = {
      roundNumber: 1,
      koTiebreakStage: null,
      pairings: [
        // slot 1: parent finished 2.5-2.5 (tied)
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "WHITE_WIN", koBracketSlot: 1 },
        { whitePlayerId: "pB", blackPlayerId: "pA", result: "WHITE_WIN", koBracketSlot: 1 },
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "DRAW", koBracketSlot: 1 },
        { whitePlayerId: "pB", blackPlayerId: "pA", result: "DRAW", koBracketSlot: 1 },
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "DRAW", koBracketSlot: 1 },
        // slot 2: parent decisive (already advanced)
        { whitePlayerId: "pC", blackPlayerId: "pD", result: "WHITE_WIN", koBracketSlot: 2 },
        { whitePlayerId: "pC", blackPlayerId: "pD", result: "WHITE_WIN", koBracketSlot: 2 },
        { whitePlayerId: "pC", blackPlayerId: "pD", result: "WHITE_WIN", koBracketSlot: 2 },
      ],
    };
    const child: ChainRoundFixture = {
      roundNumber: 2,
      koTiebreakStage: "RAPID",
      pairings: [
        // slot 1 only — child only paired the tied slot
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "WHITE_WIN", koBracketSlot: 1 },
        { whitePlayerId: "pB", blackPlayerId: "pA", result: "DRAW", koBracketSlot: 1 },
      ],
    };

    const result = aggregateAcrossTiebreakChain([parent, child]);

    // Slot 1: parent identity is whitePlayerId=pA. Across both rounds:
    //   parent: pA scored 1+0+0.5+0.5+0.5 = 2.5; pB scored 0+1+0.5+0.5+0.5 = 2.5
    //   child:  pA white in g1 → score +1 for pA; pB white in g2 → drew → pA +0.5
    //   total: pA=4, pB=3 → decisive for pA (white)
    expect(result).toContainEqual({
      slotNumber: 1,
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 4,
      playerBScore: 3,
    });
    // Slot 2 carried over from parent decisive 3-0
    expect(result).toContainEqual({
      slotNumber: 2,
      playerAId: "pC",
      playerBId: "pD",
      playerAScore: 3,
      playerBScore: 0,
    });
  });

  it("escalates tied even after a child stage when scores remain equal across the chain", () => {
    const parent: ChainRoundFixture = {
      roundNumber: 1,
      koTiebreakStage: null,
      pairings: [
        // slot 1: 0.5-0.5 tied (1-game classical match drawn)
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "DRAW", koBracketSlot: 1 },
      ],
    };
    const childRapid: ChainRoundFixture = {
      roundNumber: 2,
      koTiebreakStage: "RAPID",
      pairings: [
        // slot 1: 1-1 (drew the rapid stage)
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "WHITE_WIN", koBracketSlot: 1 },
        { whitePlayerId: "pB", blackPlayerId: "pA", result: "WHITE_WIN", koBracketSlot: 1 },
      ],
    };

    const result = aggregateAcrossTiebreakChain([parent, childRapid]);
    // pA = 0.5 + 1 + 0 = 1.5; pB = 0.5 + 0 + 1 = 1.5 → still tied
    expect(result[0].playerAScore).toBe(result[0].playerBScore);
  });

  it("ignores bye pairings (null blackPlayerId)", () => {
    const parent: ChainRoundFixture = {
      roundNumber: 1,
      koTiebreakStage: null,
      pairings: [
        { whitePlayerId: "pA", blackPlayerId: null, result: "BYE", koBracketSlot: 1 },
        { whitePlayerId: "pC", blackPlayerId: "pD", result: "WHITE_WIN", koBracketSlot: 2 },
      ],
    };

    const result = aggregateAcrossTiebreakChain([parent]);
    // Bye slot is excluded — caller handles bye advancers separately.
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      slotNumber: 2,
      playerAId: "pC",
      playerBId: "pD",
      playerAScore: 1,
      playerBScore: 0,
    });
  });

  it("handles role swap across rounds (white in parent, black in child) by canonicalizing on parent identity", () => {
    const parent: ChainRoundFixture = {
      roundNumber: 1,
      koTiebreakStage: null,
      pairings: [
        // slot 1 parent: pA white, pB black, drawn
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "DRAW", koBracketSlot: 1 },
      ],
    };
    const child: ChainRoundFixture = {
      roundNumber: 2,
      koTiebreakStage: "RAPID",
      pairings: [
        // child: pB white in g1, pA white in g2
        { whitePlayerId: "pB", blackPlayerId: "pA", result: "WHITE_WIN", koBracketSlot: 1 },
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "WHITE_WIN", koBracketSlot: 1 },
      ],
    };

    const result = aggregateAcrossTiebreakChain([parent, child]);
    // pA total: 0.5 (parent draw) + 0 (child g1 lost) + 1 (child g2 won) = 1.5
    // pB total: 0.5 + 1 + 0 = 1.5 → still tied
    expect(result[0].playerAId).toBe("pA");
    expect(result[0].playerBId).toBe("pB");
    expect(result[0].playerAScore).toBe(1.5);
    expect(result[0].playerBScore).toBe(1.5);
  });
});

describe("aggregateAcrossTiebreakChain — the anchor is game 1 by number, not the first row", () => {
  // A best-of-three semi-final level 1.5-1.5 (p1 white in game 1), then a
  // drawn Armageddon with game 1's colours: black (p2) has draw odds. The
  // rows come as the database returns them — game 2 first here.
  const g = (white: string, black: string, result: string, koMatchNumber: number) => ({
    whitePlayerId: white,
    blackPlayerId: black,
    result,
    koBracketSlot: 1,
    koMatchNumber,
  });
  const parent = [g("p2", "p1", "WHITE_WIN", 2), g("p1", "p2", "WHITE_WIN", 1), g("p1", "p2", "DRAW", 3)];

  it("side A is game 1's white, side B game 1's black, whatever the row order", () => {
    for (const rows of [parent, [...parent].reverse(), [parent[1], parent[0], parent[2]]]) {
      const [m] = aggregateAcrossTiebreakChain([
        { roundNumber: 4, koTiebreakStage: null, pairings: rows },
        { roundNumber: 5, koTiebreakStage: "ARMAGEDDON", pairings: [g("p1", "p2", "DRAW", 1)] },
      ]);
      expect(m).toMatchObject({ playerAId: "p1", playerBId: "p2", playerAScore: 2, playerBScore: 2.5 });
    }
  });
});
