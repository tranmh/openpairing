/**
 * The "not yet met" round: a round robin continued by hand after the arbiter
 * converted a Swiss / WAM mid-event. Rules (doc comment of not-yet-met.ts):
 * - never a rematch; as many games as possible (a maximum matching);
 * - an odd field: one bye, to the entrant with the fewest byes, the
 *   lowest-placed first, for whom everybody else can still be paired;
 *   whoever has nobody left to meet gets a bye too;
 * - colours: FIDE C.04.3 section E (grant both preferences, the stronger
 *   one, alternate from the last game with different colours, the
 *   higher-placed entrant's preference; no preference: higher-placed White);
 * - boards in starting order of the higher-placed entrant of each pair.
 */
import { describe, expect, it } from "vitest";
import {
  maximumMatching,
  pairNotYetMet,
  type NotYetMetEntrant,
  type NotYetMetRound,
} from "@/lib/pairing/not-yet-met";

// ── helpers ────────────────────────────────────────────────────────────────

function graph(n: number, edges: [number, number][]): number[][] {
  const adj = Array.from({ length: n }, () => [] as number[]);
  for (const [a, b] of edges) {
    adj[a].push(b);
    adj[b].push(a);
  }
  return adj;
}

/** The result is a matching of the graph; returns its size. */
function checkMatching(adj: number[][], mate: number[]): number {
  expect(mate).toHaveLength(adj.length);
  let size = 0;
  mate.forEach((m, v) => {
    if (m === -1) return;
    expect(mate[m]).toBe(v);
    expect(adj[v]).toContain(m);
    if (v < m) size++;
  });
  return size;
}

function bruteMax(adj: number[][]): number {
  const n = adj.length;
  const go = (used: number): number => {
    let v = 0;
    while (v < n && used & (1 << v)) v++;
    if (v >= n) return 0;
    let best = go(used | (1 << v));
    for (const w of adj[v]) if (!(used & (1 << w)) && w !== v) best = Math.max(best, 1 + go(used | (1 << v) | (1 << w)));
    return best;
  };
  return go(0);
}

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);
const plain = (n: number): NotYetMetEntrant[] => ids(n).map((id) => ({ id }));
const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Invariants every pre-filled round must meet. */
function checkRound(entrants: NotYetMetEntrant[], met: [string, string][], round: NotYetMetRound) {
  const order = new Map(entrants.map((e, i) => [e.id, i]));
  const metSet = new Set(met.map(([a, b]) => key(a, b)));
  const seated = [...round.pairs.flatMap((p) => [p.white, p.black]), ...round.byes];
  expect(seated.sort()).toEqual(entrants.map((e) => e.id).sort());
  for (const p of round.pairs) {
    expect(p.white).not.toBe(p.black);
    expect(metSet.has(key(p.white, p.black))).toBe(false);
  }
  const firsts = round.pairs.map((p) => Math.min(order.get(p.white)!, order.get(p.black)!));
  expect(firsts).toEqual([...firsts].sort((a, b) => a - b));
  const byeOrder = round.byes.map((b) => order.get(b)!);
  expect(byeOrder).toEqual([...byeOrder].sort((a, b) => a - b));
}

// ── maximumMatching ────────────────────────────────────────────────────────

describe("maximumMatching: graphs with a known maximum", () => {
  it.each([
    ["no vertices", 0, [], 0],
    ["one isolated vertex", 1, [], 0],
    ["three isolated vertices", 3, [], 0],
    ["a single edge", 2, [[0, 1]], 1],
    ["a path of 3", 3, [[0, 1], [1, 2]], 1],
    ["a path of 4 (greedy on the middle edge strands both ends)", 4, [[1, 2], [0, 1], [2, 3]], 2],
    ["a triangle", 3, [[0, 1], [1, 2], [2, 0]], 1],
    ["K4", 4, [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]], 2],
    ["a star with 5 leaves", 6, [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5]], 1],
    ["a 5-cycle", 5, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0]], 2],
    ["a 6-cycle", 6, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]], 3],
    ["two triangles joined by one edge", 6, [[0, 1], [1, 2], [2, 0], [3, 4], [4, 5], [5, 3], [2, 3]], 3],
    [
      "a blossom with a stem (triangle 1-2-3, stem 0-1, tail 3-4)",
      5,
      [[0, 1], [1, 2], [2, 3], [3, 1], [3, 4]],
      2,
    ],
    [
      "the Petersen graph (perfect matching of 5)",
      10,
      [
        [0, 1], [1, 2], [2, 3], [3, 4], [4, 0],
        [0, 5], [1, 6], [2, 7], [3, 8], [4, 9],
        [5, 7], [7, 9], [9, 6], [6, 8], [8, 5],
      ],
      5,
    ],
    [
      "two blossoms sharing a path (needs blossom contraction)",
      8,
      [[0, 1], [1, 2], [2, 0], [2, 3], [3, 4], [4, 5], [5, 6], [6, 4], [6, 7]],
      4,
    ],
  ] as [string, number, [number, number][], number][])("%s: matching of size %i", (_name, n, edges, size) => {
    const adj = graph(n, edges);
    expect(checkMatching(adj, maximumMatching(adj))).toBe(size);
  });

  it.each([11, 12, 13])("K%i: everybody but at most one matched", (n) => {
    const edges: [number, number][] = [];
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) edges.push([a, b]);
    const adj = graph(n, edges);
    expect(checkMatching(adj, maximumMatching(adj))).toBe(Math.floor(n / 2));
  });

  it.each([1, 2, 3, 4, 5, 6])("seeded random dense graphs (seed %i, n = 10..12) reach the brute-force maximum", (seed) => {
    const rnd = mulberry32(seed * 7919);
    for (let t = 0; t < 25; t++) {
      const n = 10 + Math.floor(rnd() * 3);
      const edges: [number, number][] = [];
      for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (rnd() < 0.3) edges.push([a, b]);
      const adj = graph(n, edges);
      expect(checkMatching(adj, maximumMatching(adj))).toBe(bruteMax(adj));
    }
  });

  it("is deterministic for the same adjacency", () => {
    const adj = graph(6, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [0, 3]]);
    expect(maximumMatching(adj)).toEqual(maximumMatching(adj));
  });
});

// ── pairNotYetMet ──────────────────────────────────────────────────────────

describe("pairNotYetMet: tiny fields an arbiter can end up with", () => {
  it("no entrants: no pairs, no byes", () => {
    expect(pairNotYetMet({ entrants: [], met: [] })).toEqual({ pairs: [], byes: [] });
  });

  it("one entrant: the bye", () => {
    expect(pairNotYetMet({ entrants: plain(1), met: [] })).toEqual({ pairs: [], byes: ["p1"] });
  });

  it("two who have not met: one game, the higher-placed White", () => {
    expect(pairNotYetMet({ entrants: plain(2), met: [] })).toEqual({
      pairs: [{ white: "p1", black: "p2" }],
      byes: [],
    });
  });

  it("two who already met: both get a bye, no rematch", () => {
    expect(pairNotYetMet({ entrants: plain(2), met: [["p2", "p1"]] })).toEqual({ pairs: [], byes: ["p1", "p2"] });
  });

  it("three, all met: three byes in starting order", () => {
    const met: [string, string][] = [["p1", "p2"], ["p1", "p3"], ["p2", "p3"]];
    expect(pairNotYetMet({ entrants: plain(3), met })).toEqual({ pairs: [], byes: ["p1", "p2", "p3"] });
  });

  it("three, nobody met: the lowest-placed (p3) has the bye", () => {
    expect(pairNotYetMet({ entrants: plain(3), met: [] })).toEqual({
      pairs: [{ white: "p1", black: "p2" }],
      byes: ["p3"],
    });
  });

  it("three, p1-p2 met: p3 cannot take the bye (p1-p2 would rematch), p2 does", () => {
    expect(pairNotYetMet({ entrants: plain(3), met: [["p1", "p2"]] })).toEqual({
      pairs: [{ white: "p1", black: "p3" }],
      byes: ["p2"],
    });
  });

  it("three, p1-p2 and p1-p3 met: only p2-p3 is left, p1 has the bye", () => {
    expect(pairNotYetMet({ entrants: plain(3), met: [["p1", "p2"], ["p3", "p1"]] })).toEqual({
      pairs: [{ white: "p2", black: "p3" }],
      byes: ["p1"],
    });
  });
});

describe("pairNotYetMet: four and more after a Swiss", () => {
  it("four, 1-2 and 3-4 met, 1-3 and 2-4 met: only 1-4 and 2-3 are left", () => {
    const met: [string, string][] = [["p1", "p2"], ["p3", "p4"], ["p1", "p3"], ["p2", "p4"]];
    expect(pairNotYetMet({ entrants: plain(4), met })).toEqual({
      pairs: [{ white: "p1", black: "p4" }, { white: "p2", black: "p3" }],
      byes: [],
    });
  });

  it("four, everybody met but 1-2: one game, two byes", () => {
    const met: [string, string][] = [["p1", "p3"], ["p1", "p4"], ["p2", "p3"], ["p2", "p4"], ["p3", "p4"]];
    expect(pairNotYetMet({ entrants: plain(4), met })).toEqual({
      pairs: [{ white: "p1", black: "p2" }],
      byes: ["p3", "p4"],
    });
  });

  it("six, a path-shaped remainder (1-2, 2-3, 3-4, 4-5, 5-6 not met): pairs 1-2, 3-4, 5-6, not 2-3", () => {
    const all = ids(6);
    const open = new Set(["p1|p2", "p2|p3", "p3|p4", "p4|p5", "p5|p6"]);
    const met: [string, string][] = [];
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) if (!open.has(`${all[i]}|${all[j]}`)) met.push([all[i], all[j]]);
    expect(pairNotYetMet({ entrants: plain(6), met })).toEqual({
      pairs: [{ white: "p1", black: "p2" }, { white: "p3", black: "p4" }, { white: "p5", black: "p6" }],
      byes: [],
    });
  });

  it("five, one Swiss bye to p5 already: the bye now goes to p4", () => {
    const entrants: NotYetMetEntrant[] = [...plain(4), { id: "p5", byes: 1 }];
    const r = pairNotYetMet({ entrants, met: [] });
    expect(r.byes).toEqual(["p4"]);
    checkRound(entrants, [], r);
  });

  it("five, everybody but p1 already had a bye: p1 has it now", () => {
    const entrants: NotYetMetEntrant[] = [{ id: "p1" }, ...ids(5).slice(1).map((id) => ({ id, byes: 1 }))];
    const r = pairNotYetMet({ entrants, met: [] });
    expect(r.byes).toEqual(["p1"]);
    expect(r.pairs).toHaveLength(2);
  });

  it("five, p5 has no bye but the others can only be paired with p5 in: p5 plays, the next candidate sits out", () => {
    // p1-p2, p1-p3, p1-p4 met: p1 can only play p5, so p5 cannot have the bye.
    const met: [string, string][] = [["p1", "p2"], ["p1", "p3"], ["p1", "p4"]];
    const r = pairNotYetMet({ entrants: plain(5), met });
    expect(r.byes).toEqual(["p4"]);
    expect(r.pairs).toContainEqual({ white: "p1", black: "p5" });
    checkRound(plain(5), met, r);
  });

  it("seven: a bye count of 2 loses to 1 loses to 0 even for the top seed", () => {
    const entrants: NotYetMetEntrant[] = ids(7).map((id, i) => ({ id, byes: i === 0 ? 0 : i < 4 ? 1 : 2 }));
    const r = pairNotYetMet({ entrants, met: [] });
    expect(r.byes).toEqual(["p1"]);
  });

  it("an odd field where no single bye lets the rest pair: more byes, still no rematch", () => {
    // p1, p2, p3 all met each other and met p4, p5; only p4-p5 is open.
    const met: [string, string][] = [
      ["p1", "p2"], ["p1", "p3"], ["p2", "p3"],
      ["p1", "p4"], ["p1", "p5"], ["p2", "p4"], ["p2", "p5"], ["p3", "p4"], ["p3", "p5"],
    ];
    expect(pairNotYetMet({ entrants: plain(5), met })).toEqual({
      pairs: [{ white: "p4", black: "p5" }],
      byes: ["p1", "p2", "p3"],
    });
  });
});

describe("pairNotYetMet: colours", () => {
  const two = (a: Partial<NotYetMetEntrant>, b: Partial<NotYetMetEntrant>) =>
    pairNotYetMet({ entrants: [{ id: "a", ...a }, { id: "b", ...b }], met: [] }).pairs[0];

  it.each([
    ["no history: the higher-placed White", {}, {}, "a"],
    ["a had more whites: b White", { whites: 2, blacks: 1 }, { whites: 1, blacks: 2 }, "b"],
    ["b had more whites: a White", { whites: 1, blacks: 1 }, { whites: 2, blacks: 0 }, "a"],
    ["equal balance, a Black last: a White", { whites: 1, blacks: 1, lastColor: "B" }, { whites: 1, blacks: 1, lastColor: "W" }, "a"],
    ["equal balance, a White last: b White", { whites: 1, blacks: 1, lastColor: "W" }, { whites: 1, blacks: 1, lastColor: "B" }, "b"],
    ["equal balance, only b has a last colour (Black): b White", { whites: 0, blacks: 0 }, { whites: 1, blacks: 1, lastColor: "B" }, "b"],
    ["equal balance, only b has a last colour (White): a White", { whites: 0, blacks: 0 }, { whites: 1, blacks: 1, lastColor: "W" }, "a"],
    ["equal balance, only a has a last colour (White): b White", { whites: 1, blacks: 1, lastColor: "W" }, {}, "b"],
    ["equal balance, only a has a last colour (Black): a White", { whites: 1, blacks: 1, lastColor: "B" }, {}, "a"],
    ["same balance and same last colour: the higher-placed gets its preference (Black) → b White", { whites: 2, blacks: 1, lastColor: "W" }, { whites: 2, blacks: 1, lastColor: "W" }, "b"],
    ["both mild for White, same history: the higher-placed White", { whites: 1, blacks: 1, lastColor: "B" }, { whites: 1, blacks: 1, lastColor: "B" }, "a"],
    ["both mild for Black, same history: the higher-placed Black → b White", { whites: 1, blacks: 1, lastColor: "W" }, { whites: 1, blacks: 1, lastColor: "W" }, "b"],
    ["strong beats mild: a mild White (B last, 0), b strong White (-1) → b White", { whites: 1, blacks: 1, lastColor: "B" }, { whites: 0, blacks: 1, lastColor: "B" }, "b"],
    ["strong beats mild: a strong Black (+1), b mild Black (W last) → a Black", { whites: 1, blacks: 0, lastColor: "W" }, { whites: 1, blacks: 1, lastColor: "W" }, "b"],
    ["absolute (two blacks in a row) beats strong: a B,B at 0 vs b -1 → a White", { whites: 2, blacks: 2, colours: ["W", "W", "B", "B"] }, { whites: 0, blacks: 1, colours: ["B"] }, "a"],
    ["absolute (two whites in a row) beats mild: a W,W at 0 → a Black", { whites: 2, blacks: 2, colours: ["B", "B", "W", "W"] }, { whites: 1, blacks: 1, colours: ["W", "B"] }, "b"],
    ["both absolute White: the wider difference wins (-3 over -2)", { whites: 0, blacks: 2 }, { whites: 0, blacks: 3 }, "b"],
    ["both absolute White, same difference: alternate from the last differing game (a W, b B there → b White)", { whites: 1, blacks: 3, colours: ["B", "W", "B", "B"] }, { whites: 1, blacks: 3, colours: ["W", "B", "B", "B"] }, "b"],
    ["both absolute White, same difference, the same history: the higher-placed White", { whites: 0, blacks: 2, colours: ["B", "B"] }, { whites: 0, blacks: 2, colours: ["B", "B"] }, "a"],
    ["E.3: same preference and strength, at the last differing game a had Black, b White → a White", { whites: 2, blacks: 2, colours: ["W", "B", "W", "B"] }, { whites: 2, blacks: 2, colours: ["B", "W", "W", "B"] }, "a"],
    ["E.3 mirrored: at the last differing game a had White, b Black → b White", { whites: 2, blacks: 2, colours: ["B", "W", "W", "B"] }, { whites: 2, blacks: 2, colours: ["W", "B", "W", "B"] }, "b"],
    ["E.3 aligns the histories from the newest game (unplayed rounds skipped, C.04.2 3.4)", { whites: 1, blacks: 2, colours: ["B", "W", "B"] }, { whites: 2, blacks: 3, colours: ["B", "B", "W", "W", "B"] }, "a"],
    ["null and undefined last colour are the same: higher-placed White", { lastColor: null }, {}, "a"],
    ["balance beats last colour: a Black last but +1, b White last but -1 → b White", { whites: 2, blacks: 1, lastColor: "B" }, { whites: 1, blacks: 2, lastColor: "W" }, "b"],
    ["a bye does not count as a colour", { byes: 3 }, { whites: 1, blacks: 0 }, "a"],
  ] as [string, Partial<NotYetMetEntrant>, Partial<NotYetMetEntrant>, "a" | "b"][])("%s", (_n, a, b, white) => {
    const pair = two(a, b);
    expect(pair.white).toBe(white);
    expect(pair.black).toBe(white === "a" ? "b" : "a");
  });
});

describe("pairNotYetMet: input an arbiter's history can contain", () => {
  it("games of withdrawn players (not among the entrants) are ignored", () => {
    const r = pairNotYetMet({ entrants: plain(2), met: [["p1", "gone"], ["gone", "p2"], ["x", "y"]] });
    expect(r.pairs).toEqual([{ white: "p1", black: "p2" }]);
  });

  it("the same game listed twice, in both directions, is still just one meeting", () => {
    const met: [string, string][] = [["p1", "p2"], ["p2", "p1"], ["p1", "p2"]];
    const r = pairNotYetMet({ entrants: plain(4), met });
    expect(r.pairs).toHaveLength(2);
    checkRound(plain(4), met, r);
  });

  it("a self-pair in the history (a data glitch) blocks nobody", () => {
    expect(pairNotYetMet({ entrants: plain(2), met: [["p1", "p1"]] }).pairs).toEqual([{ white: "p1", black: "p2" }]);
  });

  it("ids are compared exactly: umlauts and very long ids pair like any other", () => {
    const long = "x".repeat(500);
    const entrants: NotYetMetEntrant[] = [{ id: "Müller" }, { id: "Ölçer" }, { id: long }, { id: "مرحبا" }];
    const met: [string, string][] = [["Müller", "Ölçer"], [long, "مرحبا"]];
    const r = pairNotYetMet({ entrants, met });
    checkRound(entrants, met, r);
    expect(r.pairs).toHaveLength(2);
  });

  it("the starting order given wins over id order for boards and the bye", () => {
    const entrants: NotYetMetEntrant[] = [{ id: "z" }, { id: "y" }, { id: "x" }];
    expect(pairNotYetMet({ entrants, met: [] })).toEqual({ pairs: [{ white: "z", black: "y" }], byes: ["x"] });
  });

  it("does not modify its input", () => {
    const entrants: NotYetMetEntrant[] = [{ id: "p1", whites: 1 }, { id: "p2" }, { id: "p3" }];
    const met: [string, string][] = [["p1", "p2"]];
    const copy = JSON.parse(JSON.stringify({ entrants, met }));
    pairNotYetMet({ entrants, met });
    expect({ entrants, met }).toEqual(copy);
  });
});

describe("pairNotYetMet: playing a converted round robin to its end", () => {
  /** Runs rounds until nobody has an opponent left; returns rounds and bye counts. */
  function playOut(entrants: NotYetMetEntrant[], met: [string, string][]) {
    const field = entrants.map((e) => ({ ...e, byes: e.byes ?? 0 }));
    const history = [...met];
    const total = (field.length * (field.length - 1)) / 2;
    let rounds = 0;
    for (; rounds < 3 * field.length; rounds++) {
      const metSet = new Set(history.map(([a, b]) => key(a, b)));
      if (metSet.size === total) break;
      const r = pairNotYetMet({ entrants: field, met: history });
      checkRound(field, history, r);
      expect(r.pairs.length).toBeGreaterThan(0);
      for (const p of r.pairs) history.push([p.white, p.black]);
      for (const b of r.byes) field.find((e) => e.id === b)!.byes += 1;
    }
    return { rounds, history, field };
  }

  it.each([4, 6, 8, 10])("%i players after one Swiss round (1-n/2+1, …): everybody meets everybody once, no rematch", (n) => {
    const all = ids(n);
    const swiss: [string, string][] = all.slice(0, n / 2).map((id, i) => [id, all[n / 2 + i]]);
    const { history } = playOut(plain(n), swiss);
    const counts = new Map<string, number>();
    for (const [a, b] of history) counts.set(key(a, b), (counts.get(key(a, b)) ?? 0) + 1);
    expect(counts.size).toBe((n * (n - 1)) / 2);
    expect([...counts.values()].every((c) => c === 1)).toBe(true);
  });

  it.each([5, 7, 9])("%i players after one Swiss round with a bye: the bye rotates, nobody a second bye before all had one", (n) => {
    const all = ids(n);
    const half = (n - 1) / 2;
    const swiss: [string, string][] = all.slice(0, half).map((id, i) => [id, all[half + i]]);
    const entrants = plain(n).map((e) => (e.id === all[n - 1] ? { ...e, byes: 1 } : e));
    const field = entrants.map((e) => ({ ...e, byes: e.byes ?? 0 }));
    const history = [...swiss];
    for (let r = 0; r < n - 1; r++) {
      const round = pairNotYetMet({ entrants: field, met: history });
      checkRound(field, history, round);
      if (round.byes.length === 1) {
        const minByes = Math.min(...field.map((e) => e.byes));
        expect(field.find((e) => e.id === round.byes[0])!.byes).toBe(minByes);
      }
      for (const p of round.pairs) history.push([p.white, p.black]);
      for (const b of round.byes) field.find((e) => e.id === b)!.byes += 1;
    }
  });

  it.each([6, 7, 8, 9])("%i players: every round is as large as the brute-force maximum of the open games", (n) => {
    const rnd = mulberry32(n * 31);
    const all = ids(n);
    const met: [string, string][] = [];
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (rnd() < 0.4) met.push([all[i], all[j]]);
    const r = pairNotYetMet({ entrants: plain(n), met });
    checkRound(plain(n), met, r);
    const metSet = new Set(met.map(([a, b]) => key(a, b)));
    const adj = all.map((a, i) => all.flatMap((b, j) => (i !== j && !metSet.has(key(a, b)) ? [j] : [])));
    expect(r.pairs).toHaveLength(bruteMax(adj));
  });

  it("colour balance after a full converted round robin of 6: nobody ends more than two colours apart", () => {
    const all = ids(6);
    const swiss: [string, string][] = [["p1", "p4"], ["p2", "p5"], ["p3", "p6"]];
    const field = all.map((id, i) => ({ id, whites: i < 3 ? 1 : 0, blacks: i < 3 ? 0 : 1, lastColor: (i < 3 ? "W" : "B") as "W" | "B" | null, byes: 0 }));
    const history = [...swiss];
    for (let r = 0; r < 4; r++) {
      const round = pairNotYetMet({ entrants: field, met: history });
      for (const p of round.pairs) {
        history.push([p.white, p.black]);
        const w = field.find((e) => e.id === p.white)!;
        const b = field.find((e) => e.id === p.black)!;
        w.whites++;
        w.lastColor = "W";
        b.blacks++;
        b.lastColor = "B";
      }
    }
    for (const e of field) expect(Math.abs(e.whites - e.blacks)).toBeLessThanOrEqual(2);
    expect(new Set(history.map(([a, b]) => key(a, b))).size).toBe(15);
  });

  // Known limit (decision D8, point 4): the pre-fill is decided round by
  // round (a maximum matching of the pairs still open), without look-ahead.
  // It never repeats a game and never stops before everybody has met, but
  // some field sizes started from nothing need one round more than a Berger
  // table (11 players: 12 rounds, some players with two byes). The pre-fill
  // is only used after a conversion mid-event; a round robin from the start
  // uses the Berger tables, and every pre-filled round stays editable.
  it.each([
    [3, 3], [4, 3], [5, 5], [6, 5], [7, 7], [8, 7], [9, 9], [10, 9], [12, 11], [15, 15], [16, 15],
  ])("%i players from scratch: everybody meets everybody once in %i rounds (as a Berger table)", (n, rounds) => {
    const r = playOut(plain(n), []);
    expect(r.rounds).toBe(rounds);
    expect(new Set(r.history.map(([a, b]) => key(a, b))).size).toBe((n * (n - 1)) / 2);
    expect(r.history).toHaveLength((n * (n - 1)) / 2);
  });

  it.each([[11, 11], [13, 13], [14, 13]])(
    "known limit, %i players from scratch: complete without a rematch, at most one round more than %i",
    (n, optimal) => {
      const r = playOut(plain(n), []);
      expect(r.history).toHaveLength((n * (n - 1)) / 2);
      expect(new Set(r.history.map(([a, b]) => key(a, b))).size).toBe((n * (n - 1)) / 2);
      expect(r.rounds).toBeGreaterThanOrEqual(optimal);
      expect(r.rounds).toBeLessThanOrEqual(optimal + 1);
      expect(Math.max(...r.field.map((e) => e.byes))).toBeLessThanOrEqual(2);
    },
  );
});
