import { describe, expect, it } from "vitest";
import { generateWamPairings, getRoundCount, type WamGroupForPairing } from "@/lib/wam/pairing";

/**
 * The WAM group schedule as the arbiter prints it: one round robin per group
 * after the FIDE Berger tables (Handbook C.05, Annex 1), all groups merged
 * into shared rounds with continuous board numbers.
 */

function group(id: string, size: number): WamGroupForPairing {
  return {
    id,
    name: id,
    members: Array.from({ length: size }, (_, i) => ({ playerId: `${id}${i + 1}`, positionInGroup: i + 1 })),
  };
}

/** Round r of group id as "white-black" / "x-bye" strings by position number. */
function roundOf(groups: WamGroupForPairing[], r: number, id: string): string[] {
  const { rounds } = generateWamPairings(groups);
  return rounds[r - 1].pairings
    .filter((p) => p.groupId === id)
    .map((p) => `${p.whitePlayerId.slice(id.length)}-${p.blackPlayerId === null ? "bye" : p.blackPlayerId.slice(id.length)}`);
}

describe("getRoundCount — rounds a group needs", () => {
  it.each([
    [2, 1],
    [3, 3],
    [4, 3],
    [5, 5],
    [6, 5],
    [7, 7],
    [8, 7],
    [12, 11],
  ])("a group of %i plays %i rounds", (size, rounds) => {
    expect(getRoundCount(size)).toBe(rounds);
  });
});

describe("Berger tables (FIDE C.05) inside a WAM group", () => {
  it("group of 4 follows the table: 1-4 2-3 | 4-3 1-2 | 2-4 3-1", () => {
    const g = [group("A", 4)];
    expect([1, 2, 3].map((r) => roundOf(g, r, "A"))).toEqual([
      ["1-4", "2-3"],
      ["4-3", "1-2"],
      ["2-4", "3-1"],
    ]);
  });

  it("group of 6 follows the table (5 rounds)", () => {
    const g = [group("A", 6)];
    expect([1, 2, 3, 4, 5].map((r) => roundOf(g, r, "A"))).toEqual([
      ["1-6", "2-5", "3-4"],
      ["6-4", "5-3", "1-2"],
      ["2-6", "3-1", "4-5"],
      ["6-5", "1-4", "2-3"],
      ["3-6", "4-2", "5-1"],
    ]);
  });

  it("group of 3: the player due to meet number 4 has the bye (byes 1, 3, 2)", () => {
    const g = [group("A", 3)];
    expect([1, 2, 3].map((r) => roundOf(g, r, "A"))).toEqual([
      ["1-bye", "2-3"],
      ["3-bye", "1-2"],
      ["2-bye", "3-1"],
    ]);
  });

  it("group of 5: byes in the order 1, 4, 2, 5, 3", () => {
    const { rounds } = generateWamPairings([group("A", 5)]);
    expect(rounds.map((r) => r.pairings.find((p) => p.blackPlayerId === null)!.whitePlayerId)).toEqual([
      "A1",
      "A4",
      "A2",
      "A5",
      "A3",
    ]);
  });

  it("group of 2: one game, position 1 has White", () => {
    const { rounds, maxRounds } = generateWamPairings([group("A", 2)]);
    expect(maxRounds).toBe(1);
    expect(rounds[0].pairings).toEqual([{ whitePlayerId: "A1", blackPlayerId: "A2", boardNumber: 1, groupId: "A" }]);
  });
});

describe("round-robin invariants per group size", () => {
  it.each([2, 3, 4, 5, 6, 7, 8, 9, 10])("a group of %i: every pair meets exactly once, nobody twice in a round", (size) => {
    const { rounds } = generateWamPairings([group("G", size)]);
    const met = new Map<string, number>();
    for (const round of rounds) {
      const seated = round.pairings.flatMap((p) => [p.whitePlayerId, p.blackPlayerId].filter(Boolean));
      expect(new Set(seated).size).toBe(seated.length);
      expect(seated).toHaveLength(size);
      for (const p of round.pairings) {
        if (p.blackPlayerId === null) continue;
        expect(p.whitePlayerId).not.toBe(p.blackPlayerId);
        const key = [p.whitePlayerId, p.blackPlayerId].sort().join("|");
        met.set(key, (met.get(key) ?? 0) + 1);
      }
    }
    expect(met.size).toBe((size * (size - 1)) / 2);
    for (const count of met.values()) expect(count).toBe(1);
  });

  it.each([3, 5, 7, 9])("a group of %i (odd): every player has exactly one bye", (size) => {
    const { rounds } = generateWamPairings([group("G", size)]);
    const byes = rounds.flatMap((r) => r.pairings.filter((p) => p.blackPlayerId === null).map((p) => p.whitePlayerId));
    expect(byes.sort()).toEqual(group("G", size).members.map((m) => m.playerId).sort());
  });

  it.each([2, 4, 6, 8, 10])("a group of %i (even): no bye at all", (size) => {
    const { rounds } = generateWamPairings([group("G", size)]);
    expect(rounds.flatMap((r) => r.pairings).every((p) => p.blackPlayerId !== null)).toBe(true);
  });

  it.each([4, 6, 8])("a group of %i: colours balanced, everybody has White ⌊(n-1)/2⌋ or ⌈(n-1)/2⌉ times", (size) => {
    const { rounds } = generateWamPairings([group("G", size)]);
    const whites = new Map<string, number>();
    for (const p of rounds.flatMap((r) => r.pairings)) whites.set(p.whitePlayerId, (whites.get(p.whitePlayerId) ?? 0) + 1);
    for (const m of group("G", size).members) {
      const w = whites.get(m.playerId) ?? 0;
      expect(w).toBeGreaterThanOrEqual(Math.floor((size - 1) / 2));
      expect(w).toBeLessThanOrEqual(Math.ceil((size - 1) / 2));
    }
  });

  it.each([3, 5, 7])("a group of %i (odd): every player has White in exactly (n-1)/2 games", (size) => {
    const { rounds } = generateWamPairings([group("G", size)]);
    const whites = new Map<string, number>();
    for (const p of rounds.flatMap((r) => r.pairings)) {
      if (p.blackPlayerId === null) continue;
      whites.set(p.whitePlayerId, (whites.get(p.whitePlayerId) ?? 0) + 1);
    }
    for (const m of group("G", size).members) expect(whites.get(m.playerId) ?? 0).toBe((size - 1) / 2);
  });
});

describe("uneven groups merged into shared rounds", () => {
  it("groups of 6, 4 and 3: 5 rounds; group of 4 sits out rounds 4-5; group of 3 rounds 4-5", () => {
    const { rounds, maxRounds } = generateWamPairings([group("A", 6), group("B", 4), group("C", 3)]);
    expect(maxRounds).toBe(5);
    const groupsIn = rounds.map((r) => [...new Set(r.pairings.map((p) => p.groupId))]);
    expect(groupsIn).toEqual([["A", "B", "C"], ["A", "B", "C"], ["A", "B", "C"], ["A"], ["A"]]);
  });

  it("groups of 5 and 2: 5 rounds; the pair plays round 1 only", () => {
    const { rounds } = generateWamPairings([group("A", 5), group("B", 2)]);
    expect(rounds).toHaveLength(5);
    expect(rounds.filter((r) => r.pairings.some((p) => p.groupId === "B")).map((r) => r.roundNumber)).toEqual([1]);
  });

  it("boards are numbered 1..k across groups in the order the groups are given", () => {
    const { rounds } = generateWamPairings([group("A", 4), group("B", 4), group("C", 3)]);
    const r1 = rounds[0].pairings;
    expect(r1.map((p) => p.boardNumber)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r1.map((p) => p.groupId)).toEqual(["A", "A", "B", "B", "C", "C"]);
  });

  it("board numbers stay continuous after a group has finished its schedule", () => {
    const { rounds } = generateWamPairings([group("A", 3), group("B", 6)]);
    for (const round of rounds) {
      expect(round.pairings.map((p) => p.boardNumber)).toEqual(round.pairings.map((_, i) => i + 1));
    }
    // rounds 4, 5: only group B, from board 1
    expect(rounds[3].pairings.every((p) => p.groupId === "B")).toBe(true);
    expect(rounds[3].pairings[0].boardNumber).toBe(1);
  });

  it("never pairs players of two groups", () => {
    const groups = [group("A", 5), group("B", 6), group("C", 3), group("D", 2)];
    const { rounds } = generateWamPairings(groups);
    const groupOf = new Map(groups.flatMap((g) => g.members.map((m) => [m.playerId, g.id] as const)));
    for (const p of rounds.flatMap((r) => r.pairings)) {
      expect(groupOf.get(p.whitePlayerId)).toBe(p.groupId);
      if (p.blackPlayerId) expect(groupOf.get(p.blackPlayerId)).toBe(p.groupId);
    }
  });

  it("total games = Σ n(n-1)/2 over the groups, total byes = Σ odd group sizes", () => {
    const sizes = [6, 5, 4, 3, 2];
    const { rounds } = generateWamPairings(sizes.map((s, i) => group(String.fromCharCode(65 + i), s)));
    const all = rounds.flatMap((r) => r.pairings);
    expect(all.filter((p) => p.blackPlayerId !== null)).toHaveLength(sizes.reduce((s, n) => s + (n * (n - 1)) / 2, 0));
    expect(all.filter((p) => p.blackPlayerId === null)).toHaveLength(5 + 3);
  });

  it("no groups: no rounds", () => {
    expect(generateWamPairings([])).toEqual({ rounds: [], maxRounds: 0 });
  });

  it("a group without members is refused loudly, never paired as an empty table", () => {
    const empty: WamGroupForPairing = { id: "E", name: "E", members: [] };
    // 0 members: getRoundCount(0) = -1, the RR engine would refuse; the planner
    // never sends an empty group (groups are derived from player labels).
    expect(() => generateWamPairings([group("A", 4), empty])).toThrow();
  });

  it("a group of one player cannot be scheduled (the planner refuses it first: wamGroupTooSmall)", () => {
    expect(() => generateWamPairings([group("A", 1)])).toThrow(/at least 3/);
  });

  it("members given out of position order still map positions to the right players", () => {
    const g: WamGroupForPairing = {
      id: "A",
      name: "A",
      members: [
        { playerId: "d", positionInGroup: 4 },
        { playerId: "b", positionInGroup: 2 },
        { playerId: "a", positionInGroup: 1 },
        { playerId: "c", positionInGroup: 3 },
      ],
    };
    const r1 = generateWamPairings([g]).rounds[0].pairings;
    expect(r1.map((p) => [p.whitePlayerId, p.blackPlayerId])).toEqual([
      ["a", "d"],
      ["b", "c"],
    ]);
  });

  it("rounds are numbered 1..maxRounds without a gap", () => {
    const { rounds } = generateWamPairings([group("A", 7), group("B", 4)]);
    expect(rounds.map((r) => r.roundNumber)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("every active player of every group is seated (game or bye) in each round their group plays", () => {
    const groups = [group("A", 5), group("B", 4)];
    const { rounds } = generateWamPairings(groups);
    for (const round of rounds) {
      for (const g of groups) {
        if (round.roundNumber > getRoundCount(g.members.length)) continue;
        const seated = round.pairings
          .filter((p) => p.groupId === g.id)
          .flatMap((p) => [p.whitePlayerId, p.blackPlayerId].filter(Boolean));
        expect(seated.sort()).toEqual(g.members.map((m) => m.playerId).sort());
      }
    }
  });
});
