import { describe, it, expect } from "vitest";
import {
  applySubgroupPreference,
  computeAccelerationVirtualPoints,
  orientPair,
  type PriorRound,
  type SubgroupPreferenceArgs,
} from "../subgroup-preference";
import type { GeneratedPairing } from "../types";

/** Convenience: build args with sensible defaults. */
function makeArgs(
  pairings: GeneratedPairing[],
  subgroups: Record<string, string | null>,
  scores: Record<string, number>,
  priorRounds: PriorRound[] = [],
  extra: Partial<SubgroupPreferenceArgs> = {},
): SubgroupPreferenceArgs {
  return {
    pairings,
    subgroupByPlayer: new Map(Object.entries(subgroups)),
    scoreByPlayer: new Map(Object.entries(scores)),
    priorRounds,
    ...extra,
  };
}

function playerSet(pairings: GeneratedPairing[]): string[] {
  return pairings.flatMap((p) => [p.white, p.black]).sort();
}

/** A played prior round from simple [white, black] tuples. */
function playedRound(roundNumber: number, games: Array<[string, string]>): PriorRound {
  return {
    roundNumber,
    pairings: games.map(([w, b]) => ({
      whitePlayerId: w,
      blackPlayerId: b,
      result: "DRAW" as const,
    })),
  };
}

describe("applySubgroupPreference", () => {
  it("swaps two tied cross-subgroup pairings into two same-subgroup pairings", () => {
    // a1,a2 in group A; b1,b2 in group B; everyone at 0 points.
    const result = applySubgroupPreference(
      makeArgs(
        [
          { white: "a1", black: "b1" },
          { white: "a2", black: "b2" },
        ],
        { a1: "A", a2: "A", b1: "B", b2: "B" },
        { a1: 0, a2: 0, b1: 0, b2: 0 },
      ),
    );
    expect(result.sameSubgroupPairs).toBe(2);
    expect(result.swapsApplied).toBe(1);
    // Same four players, re-matched intra-group.
    expect(playerSet(result.pairings)).toEqual(["a1", "a2", "b1", "b2"]);
    for (const p of result.pairings) {
      const groups = new Set([p.white[0], p.black[0]]);
      expect(groups.size).toBe(1);
    }
  });

  it("preserves the exact player set and never touches cross-score pairings", () => {
    const pairings: GeneratedPairing[] = [
      { white: "a1", black: "b1" }, // both at 1.0 — swappable class
      { white: "a2", black: "b2" }, // both at 1.0
      { white: "a3", black: "b3" }, // float pairing: 1.0 vs 0.5 — untouchable
    ];
    const result = applySubgroupPreference(
      makeArgs(
        pairings,
        { a1: "A", a2: "A", a3: "A", b1: "B", b2: "B", b3: "B" },
        { a1: 1, a2: 1, b1: 1, b2: 1, a3: 1, b3: 0.5 },
      ),
    );
    expect(playerSet(result.pairings)).toEqual(playerSet(pairings));
    // The float pairing is bit-identical.
    expect(result.pairings[2]).toEqual({ white: "a3", black: "b3" });
    expect(result.sameSubgroupPairs).toBe(2);
  });

  it("never creates a rematch even when that blocks the only improving swap", () => {
    // a1-a2 already played, so intra-A is impossible; pairing must stay as-is.
    const result = applySubgroupPreference(
      makeArgs(
        [
          { white: "a1", black: "b1" },
          { white: "a2", black: "b2" },
        ],
        { a1: "A", a2: "A", b1: "B", b2: "B" },
        { a1: 1, a2: 1, b1: 1, b2: 1 },
        [playedRound(1, [["a1", "a2"], ["b1", "b2"]])],
      ),
    );
    // b1-b2 also played — no legal improvement at all.
    expect(result.swapsApplied).toBe(0);
    expect(result.pairings).toEqual([
      { white: "a1", black: "b1" },
      { white: "a2", black: "b2" },
    ]);
  });

  it("takes the alternative re-matching when the first is a rematch", () => {
    // a1 played a2? No — here a1 played b2's would-be partner. Construct:
    // alternative 1 pairs (a1,a2),(b1,b2); make (a1,a2) a rematch so only
    // alternative 2 — (a1,b2),(b1,a2) — could apply, but that one does not
    // improve (cross-group), so the accepted outcome is: no swap for that
    // combination; with a third same-group pairing available the pass still
    // finds the improvement elsewhere.
    const result = applySubgroupPreference(
      makeArgs(
        [
          { white: "a1", black: "b1" },
          { white: "a2", black: "b2" },
          { white: "a3", black: "b3" },
        ],
        { a1: "A", a2: "A", a3: "A", b1: "B", b2: "B", b3: "B" },
        { a1: 0, a2: 0, a3: 0, b1: 0, b2: 0, b3: 0 },
        [playedRound(1, [["a1", "a2"]])],
      ),
    );
    // a1 can pair a3; a2 remains for... a2 must pair b-someone (a1-a3 taken),
    // so optimum is 2 same-subgroup pairs: (a1,a3),(b?,b?) and a2 vs leftover b.
    expect(result.sameSubgroupPairs).toBe(2);
    const intra = result.pairings.filter((p) => p.white[0] === p.black[0]);
    for (const p of intra) {
      expect([p.white, p.black].sort()).not.toEqual(["a1", "a2"]);
    }
  });

  it("respects forbidden pairs", () => {
    const result = applySubgroupPreference(
      makeArgs(
        [
          { white: "a1", black: "b1" },
          { white: "a2", black: "b2" },
        ],
        { a1: "A", a2: "A", b1: "B", b2: "B" },
        { a1: 0, a2: 0, b1: 0, b2: 0 },
        [],
        { forbiddenPairs: [["a2", "a1"]] },
      ),
    );
    // Intra-A forbidden → intra-B alone is no valid 2-swap (the other new
    // pair would be a1-a2) → nothing changes.
    expect(result.swapsApplied).toBe(0);
  });

  it("respects club-protection groups", () => {
    const result = applySubgroupPreference(
      makeArgs(
        [
          { white: "a1", black: "b1" },
          { white: "a2", black: "b2" },
        ],
        { a1: "A", a2: "A", b1: "B", b2: "B" },
        { a1: 0, a2: 0, b1: 0, b2: 0 },
        [],
        { clubGroups: [["a1", "a2", "x9"]] },
      ),
    );
    expect(result.swapsApplied).toBe(0);
  });

  it("rejects a swap when a new pair has no legal color assignment", () => {
    // a1 has W,W (two whites in a row, diff +2) → must get Black.
    // a2 also has W,W → must get Black. a1-a2 has no legal orientation.
    const prior: PriorRound[] = [
      playedRound(1, [
        ["a1", "b1"],
        ["a2", "b2"],
      ]),
      playedRound(2, [
        ["a1", "b2"],
        ["a2", "b1"],
      ]),
    ];
    const result = applySubgroupPreference(
      makeArgs(
        [
          { white: "a1", black: "b1" },
          { white: "a2", black: "b2" },
        ],
        { a1: "A", a2: "A", b1: "B", b2: "B" },
        { a1: 1, a2: 1, b1: 1, b2: 1 },
        prior,
      ),
    );
    // Only improving re-match is (a1,a2)+(b1,b2): a1-a2 color-impossible,
    // and it is also a...
    // (b1,b2: both have B,B → both must get White → also illegal).
    expect(result.swapsApplied).toBe(0);
  });

  it("assigns colors by due-color preference after a swap", () => {
    // History: a1 was White once, a2 was Black once → a1 due B, a2 due W.
    const prior: PriorRound[] = [
      playedRound(1, [
        ["a1", "b1"],
        ["b2", "a2"],
      ]),
    ];
    const result = applySubgroupPreference(
      makeArgs(
        [
          { white: "a1", black: "b2" },
          { white: "b1", black: "a2" },
        ],
        { a1: "A", a2: "A", b1: "B", b2: "B" },
        { a1: 0.5, a2: 0.5, b1: 0.5, b2: 0.5 },
        prior,
      ),
    );
    expect(result.sameSubgroupPairs).toBe(2);
    const pairA = result.pairings.find((p) => p.white[0] === "a" && p.black[0] === "a");
    expect(pairA).toEqual({ white: "a2", black: "a1" });
    const pairB = result.pairings.find((p) => p.white[0] === "b" && p.black[0] === "b");
    // b1 was White once (due B), b2 was White once (due B) — tie: first
    // player of the deterministic pair order gets its due color.
    expect(pairB).toBeDefined();
  });

  it("ignores forfeits and byes for color history", () => {
    // a1 "played" White twice but one was a forfeit win → color diff +1,
    // no two-in-a-row over PLAYED games → White is still legal for a1.
    const prior: PriorRound[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "a1", blackPlayerId: "b1", result: "WHITE_WIN" },
          { whitePlayerId: "a2", blackPlayerId: null, result: "BYE" },
          { whitePlayerId: "b2", blackPlayerId: "x1", result: "DRAW" },
        ],
      },
      {
        roundNumber: 2,
        pairings: [
          { whitePlayerId: "a1", blackPlayerId: "b2", result: "WHITE_WIN_FORFEIT" },
          { whitePlayerId: "a2", blackPlayerId: "x1", result: "DRAW" },
          { whitePlayerId: "b1", blackPlayerId: "x2", result: "DRAW" },
        ],
      },
    ];
    const result = applySubgroupPreference(
      makeArgs(
        [
          { white: "a1", black: "b1" },
          { white: "a2", black: "b2" },
        ],
        { a1: "A", a2: "A", b1: "B", b2: "B" },
        { a1: 2, a2: 2, b1: 2, b2: 2 },
        prior,
      ),
    );
    // a1-a2 is legal: a1 has one PLAYED White (forfeit ignored), a2 has one
    // played White; someone takes Black without violating anything.
    expect(result.sameSubgroupPairs).toBe(2);
    expect(result.swapsApplied).toBe(1);
  });

  it("pairs tied unassigned players against each other", () => {
    const result = applySubgroupPreference(
      makeArgs(
        [
          { white: "n1", black: "a1" },
          { white: "n2", black: "a2" },
        ],
        { a1: "A", a2: "A", n1: null, n2: null },
        { n1: 0, n2: 0, a1: 0, a2: 0 },
      ),
    );
    expect(result.ungroupedPairs).toBe(1);
    expect(result.sameSubgroupPairs).toBe(1);
    const keys = result.pairings.map((p) => [p.white, p.black].sort().join());
    expect(keys).toContain("n1,n2");
    expect(keys).toContain("a1,a2");
  });

  it("pairs unassigned players together even when no subgroup pair results", () => {
    // a1 (A) and b1 (B) can't form a same-subgroup pair, but n1-n2 still wins.
    const result = applySubgroupPreference(
      makeArgs(
        [
          { white: "n1", black: "a1" },
          { white: "b1", black: "n2" },
        ],
        { a1: "A", a2: "A", b1: "B", n1: null, n2: null },
        { n1: 0, n2: 0, a1: 0, b1: 0 },
      ),
    );
    expect(result.ungroupedPairs).toBe(1);
    expect(result.swapsApplied).toBe(1);
  });

  it("prioritises unassigned-vs-unassigned over a same-subgroup pair", () => {
    // b1-b2 already met, so the 2-opt can reach EITHER (a1,a2) OR (n1,n2),
    // not both. The ungrouped pair has priority.
    const result = applySubgroupPreference(
      makeArgs(
        [
          { white: "n1", black: "a1" },
          { white: "n2", black: "b2" },
          { white: "a2", black: "b1" },
        ],
        { a1: "A", a2: "A", b1: "B", b2: "B", n1: null, n2: null },
        { n1: 1, n2: 1, a1: 1, a2: 1, b1: 1, b2: 1 },
        [playedRound(1, [["b1", "b2"]])],
      ),
    );
    expect(result.ungroupedPairs).toBe(1);
    const keys = result.pairings.map((p) => [p.white, p.black].sort().join());
    expect(keys).toContain("n1,n2");
  });

  it("does not pair unassigned players together when that is a rematch", () => {
    const pairings: GeneratedPairing[] = [
      { white: "n1", black: "a1" },
      { white: "n2", black: "b1" },
    ];
    const result = applySubgroupPreference(
      makeArgs(
        pairings,
        { a1: "A", a2: "A", b1: "B", n1: null, n2: null },
        { n1: 1, n2: 1, a1: 1, b1: 1 },
        [playedRound(1, [["n1", "n2"]])],
      ),
    );
    expect(result.swapsApplied).toBe(0);
    expect(result.ungroupedPairs).toBe(0);
    expect(result.pairings).toEqual(pairings);
  });

  it("leaves cross-score pairings with unassigned players untouched", () => {
    const pairings: GeneratedPairing[] = [
      { white: "n1", black: "a1" }, // float: n1 1pt vs a1 0pt
      { white: "n2", black: "a2" },
    ];
    const result = applySubgroupPreference(
      makeArgs(
        pairings,
        { a1: "A", a2: "A", n1: null, n2: null },
        { n1: 1, a1: 0, n2: 0, a2: 0 },
      ),
    );
    expect(result.swapsApplied).toBe(0);
    expect(result.pairings).toEqual(pairings);
  });

  it("is a no-op when fewer than two players are assigned", () => {
    const pairings: GeneratedPairing[] = [
      { white: "a1", black: "n1" },
      { white: "n2", black: "n3" },
    ];
    const result = applySubgroupPreference(
      makeArgs(pairings, { a1: "A", n1: null, n2: null, n3: null }, { a1: 0, n1: 0, n2: 0, n3: 0 }),
    );
    expect(result.pairings).toBe(pairings);
    expect(result.swapsApplied).toBe(0);
  });

  it("is deterministic", () => {
    const build = () =>
      applySubgroupPreference(
        makeArgs(
          [
            { white: "a1", black: "b1" },
            { white: "b2", black: "a2" },
            { white: "a3", black: "c1" },
            { white: "c2", black: "a4" },
          ],
          { a1: "A", a2: "A", a3: "A", a4: "A", b1: "B", b2: "B", c1: "C", c2: "C" },
          { a1: 1, a2: 1, a3: 1, a4: 1, b1: 1, b2: 1, c1: 1, c2: 1 },
        ),
      );
    const first = build();
    const second = build();
    expect(second.pairings).toEqual(first.pairings);
    expect(first.sameSubgroupPairs).toBe(4);
  });

  it("same-subgroup count never decreases (random smoke)", () => {
    // Deterministic PRNG so the test is reproducible.
    let seed = 42;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let trial = 0; trial < 20; trial++) {
      const groups = ["A", "B", "C", null];
      const n = 16;
      const ids = Array.from({ length: n }, (_, i) => `p${i}`);
      const subgroups: Record<string, string | null> = {};
      const scores: Record<string, number> = {};
      for (const id of ids) {
        subgroups[id] = groups[Math.floor(rand() * groups.length)];
        scores[id] = Math.floor(rand() * 2) / 2; // 0 or 0.5
      }
      // Random perfect matching of the 16 players.
      const shuffled = [...ids].sort(() => rand() - 0.5);
      const pairings: GeneratedPairing[] = [];
      for (let i = 0; i < n; i += 2) {
        pairings.push({ white: shuffled[i], black: shuffled[i + 1] });
      }
      const before = pairings.reduce(
        (c, p) =>
          c + (subgroups[p.white] && subgroups[p.white] === subgroups[p.black] ? 1 : 0),
        0,
      );
      const ungroupedBefore = pairings.reduce(
        (c, p) => c + (!subgroups[p.white] && !subgroups[p.black] ? 1 : 0),
        0,
      );
      const result = applySubgroupPreference(makeArgs(pairings, subgroups, scores));
      expect(result.sameSubgroupPairs).toBeGreaterThanOrEqual(before);
      expect(result.ungroupedPairs).toBeGreaterThanOrEqual(ungroupedBefore);
      expect(playerSet(result.pairings)).toEqual(playerSet(pairings));
    }
  });
});

describe("orientPair", () => {
  it("returns null when neither orientation is color-legal", () => {
    const states = new Map([
      ["x", { diff: 2, history: ["W", "W"] as ("W" | "B")[] }],
      ["y", { diff: 2, history: ["W", "W"] as ("W" | "B")[] }],
    ]);
    expect(orientPair("x", "y", states)).toBeNull();
  });

  it("gives White to the player due White by a stronger margin", () => {
    const states = new Map([
      ["x", { diff: -2, history: ["B", "B"] as ("W" | "B")[] }], // absolute due W
      ["y", { diff: -1, history: ["B"] as ("W" | "B")[] }], // strong due W
    ]);
    expect(orientPair("x", "y", states)).toEqual({ white: "x", black: "y" });
  });

  it("defaults to first-as-White with no history", () => {
    expect(orientPair("x", "y", new Map())).toEqual({ white: "x", black: "y" });
  });
});

describe("computeAccelerationVirtualPoints", () => {
  const players = Array.from({ length: 10 }, (_, i) => ({ id: `p${i + 1}` }));

  it("returns empty when no acceleration configured", () => {
    expect(computeAccelerationVirtualPoints(undefined, 9, 1, players).size).toBe(0);
  });

  it("STANDARD: +1 for top half in rounds 1-2 only", () => {
    const r2 = computeAccelerationVirtualPoints("STANDARD", 9, 2, players);
    expect(r2.get("p1")).toBe(1);
    expect(r2.get("p5")).toBe(1);
    expect(r2.get("p6")).toBeUndefined();
    expect(computeAccelerationVirtualPoints("STANDARD", 9, 3, players).size).toBe(0);
  });

  it("BAKU (C.04.7): GA = 2 × ceil(10/4) = 6; 9 rounds → +1 in rounds 1–3, +0.5 in 4–5, nothing after", () => {
    const r3 = computeAccelerationVirtualPoints("BAKU", 9, 3, players);
    expect(r3.get("p1")).toBe(1);
    expect(r3.get("p6")).toBe(1);
    expect(r3.get("p7")).toBeUndefined();
    const r5 = computeAccelerationVirtualPoints("BAKU", 9, 5, players);
    expect(r5.get("p1")).toBe(0.5);
    expect(r5.get("p6")).toBe(0.5);
    expect(r5.get("p7")).toBeUndefined();
    expect(computeAccelerationVirtualPoints("BAKU", 9, 6, players).size).toBe(0);
  });
});
