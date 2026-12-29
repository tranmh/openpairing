import { describe, it, expect } from "vitest";
import { maximumMatching, pairNotYetMet, type NotYetMetEntrant } from "../not-yet-met";

/**
 * A round of a round robin continued by hand after a conversion
 * (docs/plans/arbiter-flexibility.md, Phase 3): pairs who have not met yet,
 * as many as possible (maximum matching over the not-yet-met graph), the
 * rest get a bye. Never a rematch.
 */

const ids = (...names: string[]): NotYetMetEntrant[] => names.map((id) => ({ id }));
const key = (a: string, b: string) => [a, b].sort().join("-");

function assertNoRematch(pairs: { white: string; black: string }[], met: [string, string][]) {
  const metKeys = new Set(met.map(([a, b]) => key(a, b)));
  for (const p of pairs) expect(metKeys.has(key(p.white, p.black)), key(p.white, p.black)).toBe(false);
}

function everyoneOnce(result: ReturnType<typeof pairNotYetMet>, entrants: NotYetMetEntrant[]) {
  const seen = [...result.pairs.flatMap((p) => [p.white, p.black]), ...result.byes].sort();
  expect(seen).toEqual(entrants.map((e) => e.id).sort());
}

describe("maximumMatching (Edmonds)", () => {
  it("finds a perfect matching through an odd cycle (a blossom)", () => {
    // Triangle 0-1-2 with a tail 2-3-4-5: perfect = 0-1, 2-3, 4-5.
    const adj = [[1, 2], [0, 2], [1, 0, 3], [2, 4], [3, 5], [4]];
    const mate = maximumMatching(adj);
    expect(mate.filter((m) => m === -1)).toHaveLength(0);
    for (let v = 0; v < mate.length; v++) expect(mate[mate[v]]).toBe(v);
  });

  it("matches as many as a brute force on 300 random graphs (n ≤ 9)", () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const brute = (n: number, edges: [number, number][]): number => {
      let best = 0;
      const go = (i: number, used: number, size: number) => {
        best = Math.max(best, size);
        for (let e = i; e < edges.length; e++) {
          const [a, b] = edges[e];
          if (used & (1 << a) || used & (1 << b)) continue;
          go(e + 1, used | (1 << a) | (1 << b), size + 1);
        }
      };
      go(0, 0, 0);
      return best;
    };
    for (let t = 0; t < 300; t++) {
      const n = 2 + Math.floor(rand() * 8);
      const edges: [number, number][] = [];
      const adj: number[][] = Array.from({ length: n }, () => []);
      for (let a = 0; a < n; a++) {
        for (let b = a + 1; b < n; b++) {
          if (rand() < 0.4) {
            edges.push([a, b]);
            adj[a].push(b);
            adj[b].push(a);
          }
        }
      }
      const mate = maximumMatching(adj);
      for (let v = 0; v < n; v++) if (mate[v] !== -1) expect(adj[v]).toContain(mate[v]);
      expect(mate.filter((m) => m !== -1).length / 2).toBe(brute(n, edges));
    }
  });

  it("reports unmatched vertices when no perfect matching exists", () => {
    // A star: only one edge can be used.
    const mate = maximumMatching([[1, 2, 3], [0], [0], [0]]);
    expect(mate.filter((m) => m === -1)).toHaveLength(2);
  });
});

describe("pairNotYetMet", () => {
  it("nobody met yet: everyone paired", () => {
    const entrants = ids("A", "B", "C", "D");
    const result = pairNotYetMet({ entrants, met: [] });
    expect(result.pairs).toHaveLength(2);
    expect(result.byes).toEqual([]);
    everyoneOnce(result, entrants);
  });

  it("never pairs two who already met", () => {
    const entrants = ids("A", "B", "C", "D", "E", "F");
    const met: [string, string][] = [
      ["A", "B"], ["C", "D"], ["E", "F"],
      ["A", "C"], ["B", "E"], ["D", "F"],
    ];
    const result = pairNotYetMet({ entrants, met });
    expect(result.pairs).toHaveLength(3);
    assertNoRematch(result.pairs, met);
    everyoneOnce(result, entrants);
  });

  it("finds the most pairs where a greedy choice would strand two players", () => {
    // Not met: B-C, A-B, C-D. Greedy in this order takes B-C and strands A and D.
    const entrants = ids("B", "C", "A", "D");
    const met: [string, string][] = [["A", "C"], ["A", "D"], ["B", "D"]];
    const result = pairNotYetMet({ entrants, met });
    expect(result.pairs).toHaveLength(2);
    expect(result.byes).toEqual([]);
    assertNoRematch(result.pairs, met);
  });

  it("an odd field: one bye, to the lowest-placed player without a bye so far", () => {
    const entrants: NotYetMetEntrant[] = [
      { id: "A" }, { id: "B" }, { id: "C" }, { id: "D" }, { id: "E", byes: 1 },
    ];
    const result = pairNotYetMet({ entrants, met: [] });
    expect(result.pairs).toHaveLength(2);
    expect(result.byes).toEqual(["D"]);
  });

  it("an odd field: the bye goes where the rest can still all be paired", () => {
    // A has met B, C and D: A must play E, so the lowest-placed E cannot
    // take the bye — the next one up (D) does.
    const entrants = ids("A", "B", "C", "D", "E");
    const met: [string, string][] = [["A", "B"], ["A", "C"], ["A", "D"]];
    const result = pairNotYetMet({ entrants, met });
    expect(result.byes).toEqual(["D"]);
    expect(result.pairs.some((p) => key(p.white, p.black) === "A-E")).toBe(true);
    assertNoRematch(result.pairs, met);
  });

  it("nobody left to meet: everyone gets a bye", () => {
    const entrants = ids("A", "B", "C");
    const met: [string, string][] = [["A", "B"], ["A", "C"], ["B", "C"]];
    expect(pairNotYetMet({ entrants, met })).toEqual({ pairs: [], byes: ["A", "B", "C"] });
  });

  it("withdrawn players (not among the entrants) are left out, their games ignored", () => {
    const entrants = ids("A", "B", "C", "D");
    const met: [string, string][] = [["A", "X"], ["X", "B"], ["A", "B"], ["C", "D"]];
    const result = pairNotYetMet({ entrants, met });
    everyoneOnce(result, entrants);
    assertNoRematch(result.pairs, met);
    expect(result.pairs.flatMap((p) => [p.white, p.black])).not.toContain("X");
  });

  it("colours: white for the one who had white less often, then the one who had black last", () => {
    const entrants: NotYetMetEntrant[] = [
      { id: "A", whites: 2, blacks: 0, lastColor: "W" },
      { id: "B", whites: 0, blacks: 2, lastColor: "B" },
      { id: "C", whites: 1, blacks: 1, lastColor: "W" },
      { id: "D", whites: 1, blacks: 1, lastColor: "B" },
    ];
    const met: [string, string][] = [["A", "C"], ["A", "D"], ["B", "C"], ["B", "D"]];
    const { pairs } = pairNotYetMet({ entrants, met });
    expect(pairs).toContainEqual({ white: "B", black: "A" });
    expect(pairs).toContainEqual({ white: "D", black: "C" });
  });

  it("boards follow the entrants' order (top board for the top-placed pair)", () => {
    const { pairs } = pairNotYetMet({ entrants: ids("A", "B", "C", "D"), met: [["A", "B"], ["C", "D"]] });
    expect(pairs.map((p) => [p.white, p.black].sort().join(""))).toEqual(["AC", "BD"]);
  });

  it("is deterministic", () => {
    const entrants = ids("A", "B", "C", "D", "E", "F", "G");
    const met: [string, string][] = [["A", "B"], ["C", "D"], ["E", "F"]];
    expect(pairNotYetMet({ entrants, met })).toEqual(pairNotYetMet({ entrants, met }));
  });

  it("an empty field", () => {
    expect(pairNotYetMet({ entrants: [], met: [] })).toEqual({ pairs: [], byes: [] });
  });
});
