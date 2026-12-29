import { describe, expect, test } from "vitest";
import {
  checkKoContinuation,
  countLosses,
  isPowerOfTwo,
  summarizeChain,
  type KoChainSummary,
  type KoContinuationInput,
} from "../manual-continuation";

/**
 * KO_MANUAL_LAYOUT (docs/plans/arbiter-flexibility.md, Phase 2): after rounds
 * made by hand, may advancement continue automatically? It may when the
 * latest round(s) hold exactly the participants still in the bracket and the
 * winner side is a power of two; otherwise the next rounds are made by hand.
 */
function chain(roundNumber: number, pairs: [string, string | null, string | null][], slots?: number): KoChainSummary {
  // [a, b, loser]
  const participants = new Set<string>();
  const losers: string[] = [];
  for (const [a, b, loser] of pairs) {
    participants.add(a);
    if (b) participants.add(b);
    if (loser) losers.push(loser);
  }
  return { roundNumber, participants: [...participants], losers, slotCount: slots ?? pairs.length, tied: false };
}

function input(partial: Partial<KoContinuationInput> & Pick<KoContinuationInput, "winner">): KoContinuationInput {
  const all = new Set<string>();
  for (const c of [partial.winner, partial.loser ?? null]) c?.participants.forEach((p) => all.add(p));
  const bracketParticipants = partial.bracketParticipants ?? all;
  return {
    format: "single",
    loser: null,
    winnerConsumed: false,
    losses: new Map(),
    bracketParticipants,
    activeIds: bracketParticipants,
    ...partial,
  };
}

describe("summarizeChain / countLosses", () => {
  test("participants, losers, slots (a multi-game match is one slot) and ties", () => {
    const s = summarizeChain(
      3,
      [
        { a: "p1", b: "p2", slot: 1 },
        { a: "p2", b: "p1", slot: 1 },
        { a: "p3", b: null, slot: 2 },
        { a: "p4", b: "p5", slot: 3 },
      ],
      [
        { slotNumber: 1, playerAId: "p1", playerBId: "p2", playerAScore: 1.5, playerBScore: 0.5 },
        { slotNumber: 3, playerAId: "p4", playerBId: "p5", playerAScore: 1, playerBScore: 1 },
      ],
    );
    expect(s).toEqual({
      roundNumber: 3,
      participants: ["p1", "p2", "p3", "p4", "p5"],
      losers: ["p2"],
      slotCount: 3,
      tied: true,
      tiedPairs: [["p4", "p5"]],
    });
    expect(countLosses([{ losers: ["a", "b"] }, { losers: ["a"] }])).toEqual(new Map([["a", 2], ["b", 1]]));
  });

  test("isPowerOfTwo", () => {
    expect([1, 2, 4, 8, 16].every(isPowerOfTwo)).toBe(true);
    expect([0, 3, 5, 6, 12].some(isPowerOfTwo)).toBe(false);
  });
});

describe("single elimination", () => {
  test("a semifinal made by hand with every survivor: advancement continues", () => {
    const winner = chain(3, [["p1", "p4", "p4"], ["p2", "p3", "p3"]]);
    const losses = new Map([["p3", 1], ["p4", 1], ["p5", 1], ["p6", 1]]);
    expect(
      checkKoContinuation(input({ winner, losses, bracketParticipants: new Set(["p1", "p2", "p3", "p4", "p5", "p6"]) })),
    ).toBeNull();
  });

  test("three matches: the winners could not be paired (1, 2, 4, 8 … needed)", () => {
    const winner = chain(2, [["p1", "p2", "p2"], ["p3", "p4", "p4"], ["p5", "p6", "p6"]]);
    expect(checkKoContinuation(input({ winner, losses: new Map([["p2", 1], ["p4", 1], ["p6", 1]]) }))).toEqual({
      kind: "slots",
      roundNumber: 2,
      found: 3,
    });
  });

  test("the final (one match) completes the bracket", () => {
    expect(checkKoContinuation(input({ winner: chain(4, [["p1", "p2", "p2"]]), losses: new Map([["p2", 1]]) }))).toBeNull();
  });

  test("a survivor left out of the round", () => {
    const winner = chain(3, [["p1", "p4", "p4"], ["p2", null, null]]);
    const losses = new Map([["p4", 1]]);
    const result = checkKoContinuation(
      input({ winner, losses, bracketParticipants: new Set(["p1", "p2", "p3", "p4"]) }),
    );
    expect(result).toEqual({ kind: "missing", roundNumber: 3, participantIds: ["p3"] });
  });

  test("a withdrawn survivor may be left out", () => {
    const winner = chain(3, [["p1", "p4", "p4"], ["p2", null, null]]);
    expect(
      checkKoContinuation(
        input({
          winner,
          losses: new Map([["p4", 1]]),
          bracketParticipants: new Set(["p1", "p2", "p3", "p4"]),
          activeIds: new Set(["p1", "p2", "p4"]),
        }),
      ),
    ).toBeNull();
  });

  test("a participant already out carried on again", () => {
    const winner = chain(3, [["p1", "p4", "p1"], ["p2", "p3", "p3"]]);
    const losses = new Map([["p4", 1], ["p3", 1], ["p1", 1]]);
    // p4 lost earlier and wins now → would advance again.
    const res = checkKoContinuation(input({ winner, losses: new Map([...losses, ["p4", 1]]) }));
    expect(res).toEqual({ kind: "eliminated", roundNumber: 3, participantIds: ["p4"] });
  });

  test("a level match is judged after it is resolved (its own block first)", () => {
    const winner = { ...chain(3, [["p1", "p2", null], ["p3", "p4", "p4"], ["p5", "p6", "p6"]]), tied: true };
    expect(checkKoContinuation(input({ winner }))).toBeNull();
  });
});

describe("double elimination", () => {
  const field = new Set(["a", "b", "c", "d", "e", "f", "g", "h"]);

  test("an automatic-looking state: winners in W, one-loss players in L or dropping", () => {
    // W round (index 1): a–c, e–g; L round (index 0): b–d, f–h.
    const winner = chain(3, [["a", "c", "c"], ["e", "g", "g"]]);
    const loser = chain(4, [["b", "d", "d"], ["f", "h", "h"]]);
    const losses = new Map([["b", 1], ["d", 2], ["f", 1], ["h", 2], ["c", 1], ["g", 1]]);
    expect(
      checkKoContinuation(input({ format: "double", winner, loser, losses, bracketParticipants: field })),
    ).toBeNull();
  });

  test("a one-loss player missing from the loser bracket", () => {
    const winner = chain(3, [["a", "c", "c"], ["e", "g", "g"]]);
    const loser = chain(4, [["b", "d", "d"]]);
    const losses = new Map([["b", 1], ["d", 2], ["f", 1], ["h", 2], ["c", 1], ["g", 1]]);
    expect(
      checkKoContinuation(input({ format: "double", winner, loser, losses, bracketParticipants: field })),
    ).toEqual({ kind: "missing", roundNumber: 4, participantIds: ["f"] });
  });

  test("a twice-beaten player carried on in the loser bracket", () => {
    const winner = chain(3, [["a", "c", "c"], ["e", "g", "g"]]);
    const loser = chain(4, [["b", "d", "b"], ["f", "h", "h"]]);
    const losses = new Map([["b", 2], ["d", 2], ["f", 1], ["h", 2], ["c", 1], ["g", 1]]);
    expect(
      checkKoContinuation(input({ format: "double", winner, loser, losses, bracketParticipants: field })),
    ).toEqual({ kind: "eliminated", roundNumber: 4, participantIds: ["d"] });
  });

  test("three unbeaten players on the winner side cannot be paired", () => {
    const winner = chain(3, [["a", "b", "b"], ["c", "d", "d"], ["e", "f", "f"]]);
    const losses = new Map([["b", 1], ["d", 1], ["f", 1]]);
    expect(
      checkKoContinuation(input({ format: "double", winner, losses, bracketParticipants: new Set(["a", "b", "c", "d", "e", "f"]) })),
    ).toEqual({ kind: "slots", roundNumber: 3, found: 3 });
  });

  test("a finished winner bracket: its losers are no longer dropping", () => {
    const winner = chain(5, [["a", "c", "c"]]);
    const loser = chain(8, [["c", "e", "e"]]);
    const losses = new Map([["c", 1], ["e", 2]]);
    expect(
      checkKoContinuation(
        input({ format: "double", winner, loser, winnerConsumed: true, losses, bracketParticipants: new Set(["a", "c", "e"]) }),
      ),
    ).toBeNull();
  });
});

describe("a level match settled by a round made by hand", () => {
  test("who of the pair went on loses nothing; the other is out", () => {
    const r1 = { losers: ["p8"], participants: ["p1", "p8", "p4", "p5"], tiedPairs: [["p4", "p5"]] as const };
    const r2 = { losers: [], participants: ["p1", "p4"], tiedPairs: [] };
    expect(countLosses([r1, r2])).toEqual(new Map([["p8", 1], ["p5", 1]]));
  });

  test("neither (or both) went on: no loss is guessed", () => {
    const r1 = { losers: [], participants: ["a", "b"], tiedPairs: [["a", "b"]] as const };
    expect(countLosses([r1])).toEqual(new Map());
    expect(countLosses([r1, { losers: [], participants: ["a", "b"] }])).toEqual(new Map());
  });

  test("the bracket continues from a round made by hand over a level match", () => {
    // R1: p1–p8 decided, p4–p5 level (never entered); R2 made by hand with p4 going on.
    const r1 = summarizeChain(
      1,
      [
        { a: "p1", b: "p8", slot: 1 },
        { a: "p4", b: "p5", slot: 2 },
      ],
      [
        { slotNumber: 1, playerAId: "p1", playerBId: "p8", playerAScore: 1, playerBScore: 0 },
        { slotNumber: 2, playerAId: "p4", playerBId: "p5", playerAScore: 0, playerBScore: 0 },
      ],
    );
    const r2 = summarizeChain(2, [{ a: "p1", b: "p4", slot: 1 }], [
      { slotNumber: 1, playerAId: "p1", playerBId: "p4", playerAScore: 1, playerBScore: 0 },
    ]);
    expect(
      checkKoContinuation({
        format: "single",
        winner: r2,
        loser: null,
        winnerConsumed: false,
        losses: countLosses([r1, r2]),
        bracketParticipants: new Set(["p1", "p4", "p5", "p8"]),
        activeIds: new Set(["p1", "p4", "p5", "p8"]),
      }),
    ).toBeNull();
  });
});
