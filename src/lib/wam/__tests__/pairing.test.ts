import { describe, it, expect } from "vitest";
import {
  generateWamPairings,
  getRoundCount,
  type WamGroupForPairing,
} from "../pairing";

function makeGroup(
  name: string,
  playerIds: string[]
): WamGroupForPairing {
  return {
    id: `group-${name}`,
    name,
    members: playerIds.map((id, i) => ({
      playerId: id,
      positionInGroup: i + 1, // 1-based
    })),
  };
}

describe("getRoundCount", () => {
  it("4 players → 3 rounds", () => {
    expect(getRoundCount(4)).toBe(3);
  });

  it("6 players → 5 rounds", () => {
    expect(getRoundCount(6)).toBe(5);
  });

  it("5 players (odd) → 5 rounds", () => {
    expect(getRoundCount(5)).toBe(5);
  });

  it("3 players (odd) → 3 rounds", () => {
    expect(getRoundCount(3)).toBe(3);
  });
});

describe("generateWamPairings", () => {
  describe("single group of 4", () => {
    it("generates 3 rounds", () => {
      const groups = [makeGroup("A", ["p1", "p2", "p3", "p4"])];
      const result = generateWamPairings(groups);

      expect(result.rounds).toHaveLength(3);
    });

    it("each round has 2 pairings", () => {
      const groups = [makeGroup("A", ["p1", "p2", "p3", "p4"])];
      const result = generateWamPairings(groups);

      for (const round of result.rounds) {
        expect(round.pairings).toHaveLength(2);
      }
    });

    it("every pair meets exactly once", () => {
      const groups = [makeGroup("A", ["p1", "p2", "p3", "p4"])];
      const result = generateWamPairings(groups);

      const matchups = new Set<string>();
      for (const round of result.rounds) {
        for (const p of round.pairings) {
          const key = [p.whitePlayerId, p.blackPlayerId].sort().join("-");
          expect(matchups.has(key)).toBe(false);
          matchups.add(key);
        }
      }
      // 4 choose 2 = 6 matchups
      expect(matchups.size).toBe(6);
    });

    it("no player plays themselves", () => {
      const groups = [makeGroup("A", ["p1", "p2", "p3", "p4"])];
      const result = generateWamPairings(groups);

      for (const round of result.rounds) {
        for (const p of round.pairings) {
          expect(p.whitePlayerId).not.toBe(p.blackPlayerId);
        }
      }
    });

    it("each player plays 3 games", () => {
      const groups = [makeGroup("A", ["p1", "p2", "p3", "p4"])];
      const result = generateWamPairings(groups);

      const gameCounts = new Map<string, number>();
      for (const round of result.rounds) {
        for (const p of round.pairings) {
          gameCounts.set(p.whitePlayerId, (gameCounts.get(p.whitePlayerId) ?? 0) + 1);
          if (p.blackPlayerId) {
            gameCounts.set(p.blackPlayerId, (gameCounts.get(p.blackPlayerId) ?? 0) + 1);
          }
        }
      }

      for (const id of ["p1", "p2", "p3", "p4"]) {
        expect(gameCounts.get(id)).toBe(3);
      }
    });
  });

  describe("single group of 6", () => {
    it("generates 5 rounds", () => {
      const groups = [makeGroup("A", ["p1", "p2", "p3", "p4", "p5", "p6"])];
      const result = generateWamPairings(groups);

      expect(result.rounds).toHaveLength(5);
    });

    it("every pair meets exactly once (15 matchups)", () => {
      const groups = [makeGroup("A", ["p1", "p2", "p3", "p4", "p5", "p6"])];
      const result = generateWamPairings(groups);

      const matchups = new Set<string>();
      for (const round of result.rounds) {
        for (const p of round.pairings) {
          const key = [p.whitePlayerId, p.blackPlayerId].sort().join("-");
          matchups.add(key);
        }
      }
      expect(matchups.size).toBe(15);
    });
  });

  describe("mixed groups (4 + 6)", () => {
    it("generates max(3, 5) = 5 rounds total", () => {
      const groups = [
        makeGroup("A", ["a1", "a2", "a3", "a4", "a5", "a6"]),
        makeGroup("B", ["b1", "b2", "b3", "b4"]),
      ];
      const result = generateWamPairings(groups);

      expect(result.rounds).toHaveLength(5);
      expect(result.maxRounds).toBe(5);
    });

    it("rounds 1-3 have pairings from both groups", () => {
      const groups = [
        makeGroup("A", ["a1", "a2", "a3", "a4", "a5", "a6"]),
        makeGroup("B", ["b1", "b2", "b3", "b4"]),
      ];
      const result = generateWamPairings(groups);

      const groupAIds = new Set(["a1", "a2", "a3", "a4", "a5", "a6"]);
      const groupBIds = new Set(["b1", "b2", "b3", "b4"]);

      for (let i = 0; i < 3; i++) {
        const round = result.rounds[i];
        const hasGroupA = round.pairings.some(
          (p) => groupAIds.has(p.whitePlayerId)
        );
        const hasGroupB = round.pairings.some(
          (p) => groupBIds.has(p.whitePlayerId) || (p.blackPlayerId && groupBIds.has(p.blackPlayerId))
        );
        expect(hasGroupA).toBe(true);
        expect(hasGroupB).toBe(true);
      }
    });

    it("rounds 4-5 only have pairings from group A (6 players)", () => {
      const groups = [
        makeGroup("A", ["a1", "a2", "a3", "a4", "a5", "a6"]),
        makeGroup("B", ["b1", "b2", "b3", "b4"]),
      ];
      const result = generateWamPairings(groups);

      const groupBIds = new Set(["b1", "b2", "b3", "b4"]);

      for (let i = 3; i < 5; i++) {
        const round = result.rounds[i];
        for (const p of round.pairings) {
          expect(groupBIds.has(p.whitePlayerId)).toBe(false);
          expect(p.blackPlayerId ? groupBIds.has(p.blackPlayerId) : false).toBe(false);
        }
      }
    });

    it("each group's matchups are complete", () => {
      const groups = [
        makeGroup("A", ["a1", "a2", "a3", "a4", "a5", "a6"]),
        makeGroup("B", ["b1", "b2", "b3", "b4"]),
      ];
      const result = generateWamPairings(groups);

      // Group A: 6 choose 2 = 15 matchups
      const matchupsA = new Set<string>();
      // Group B: 4 choose 2 = 6 matchups
      const matchupsB = new Set<string>();

      const groupAIds = new Set(["a1", "a2", "a3", "a4", "a5", "a6"]);

      for (const round of result.rounds) {
        for (const p of round.pairings) {
          if (p.blackPlayerId) {
            const key = [p.whitePlayerId, p.blackPlayerId].sort().join("-");
            if (groupAIds.has(p.whitePlayerId)) {
              matchupsA.add(key);
            } else {
              matchupsB.add(key);
            }
          }
        }
      }

      expect(matchupsA.size).toBe(15);
      expect(matchupsB.size).toBe(6);
    });
  });

  describe("odd-sized group (bye handling)", () => {
    it("group of 5 players → 5 rounds with 1 bye per round", () => {
      const groups = [makeGroup("A", ["p1", "p2", "p3", "p4", "p5"])];
      const result = generateWamPairings(groups);

      expect(result.rounds).toHaveLength(5);

      for (const round of result.rounds) {
        const byes = round.pairings.filter((p) => p.blackPlayerId === null);
        expect(byes).toHaveLength(1);
      }
    });

    it("each player gets exactly one bye", () => {
      const groups = [makeGroup("A", ["p1", "p2", "p3", "p4", "p5"])];
      const result = generateWamPairings(groups);

      const byeCounts = new Map<string, number>();
      for (const round of result.rounds) {
        for (const p of round.pairings) {
          if (p.blackPlayerId === null) {
            byeCounts.set(p.whitePlayerId, (byeCounts.get(p.whitePlayerId) ?? 0) + 1);
          }
        }
      }

      for (const id of ["p1", "p2", "p3", "p4", "p5"]) {
        expect(byeCounts.get(id)).toBe(1);
      }
    });

    it("each pair of players meets exactly once (excluding byes)", () => {
      const groups = [makeGroup("A", ["p1", "p2", "p3", "p4", "p5"])];
      const result = generateWamPairings(groups);

      const matchups = new Set<string>();
      for (const round of result.rounds) {
        for (const p of round.pairings) {
          if (p.blackPlayerId) {
            const key = [p.whitePlayerId, p.blackPlayerId].sort().join("-");
            matchups.add(key);
          }
        }
      }
      // 5 choose 2 = 10
      expect(matchups.size).toBe(10);
    });
  });

  describe("group of 3 players", () => {
    it("generates 3 rounds with 1 bye each", () => {
      const groups = [makeGroup("A", ["p1", "p2", "p3"])];
      const result = generateWamPairings(groups);

      expect(result.rounds).toHaveLength(3);
      for (const round of result.rounds) {
        const byes = round.pairings.filter((p) => p.blackPlayerId === null);
        expect(byes).toHaveLength(1);
      }
    });

    it("every pair meets exactly once (3 matchups)", () => {
      const groups = [makeGroup("A", ["p1", "p2", "p3"])];
      const result = generateWamPairings(groups);

      const matchups = new Set<string>();
      for (const round of result.rounds) {
        for (const p of round.pairings) {
          if (p.blackPlayerId) {
            const key = [p.whitePlayerId, p.blackPlayerId].sort().join("-");
            matchups.add(key);
          }
        }
      }
      expect(matchups.size).toBe(3);
    });
  });

  describe("multiple groups of same size", () => {
    it("3 groups of 4: all rounds have 6 pairings (2 per group)", () => {
      const groups = [
        makeGroup("A", ["a1", "a2", "a3", "a4"]),
        makeGroup("B", ["b1", "b2", "b3", "b4"]),
        makeGroup("C", ["c1", "c2", "c3", "c4"]),
      ];
      const result = generateWamPairings(groups);

      expect(result.rounds).toHaveLength(3);
      for (const round of result.rounds) {
        expect(round.pairings).toHaveLength(6);
      }
    });

    it("no cross-group pairings", () => {
      const groups = [
        makeGroup("A", ["a1", "a2", "a3", "a4"]),
        makeGroup("B", ["b1", "b2", "b3", "b4"]),
      ];
      const result = generateWamPairings(groups);

      const groupAIds = new Set(["a1", "a2", "a3", "a4"]);
      const groupBIds = new Set(["b1", "b2", "b3", "b4"]);

      for (const round of result.rounds) {
        for (const p of round.pairings) {
          if (p.blackPlayerId) {
            // Both players must be in the same group
            const whiteInA = groupAIds.has(p.whitePlayerId);
            const blackInA = groupAIds.has(p.blackPlayerId);
            const whiteInB = groupBIds.has(p.whitePlayerId);
            const blackInB = groupBIds.has(p.blackPlayerId);
            expect(whiteInA === blackInA || whiteInB === blackInB).toBe(true);
          }
        }
      }
    });
  });

  describe("round numbering", () => {
    it("rounds are numbered 1..N", () => {
      const groups = [makeGroup("A", ["p1", "p2", "p3", "p4"])];
      const result = generateWamPairings(groups);

      expect(result.rounds.map((r) => r.roundNumber)).toEqual([1, 2, 3]);
    });

    it("mixed groups: rounds numbered 1..maxRounds", () => {
      const groups = [
        makeGroup("A", ["a1", "a2", "a3", "a4", "a5", "a6"]),
        makeGroup("B", ["b1", "b2", "b3", "b4"]),
      ];
      const result = generateWamPairings(groups);

      expect(result.rounds.map((r) => r.roundNumber)).toEqual([1, 2, 3, 4, 5]);
    });
  });

  describe("group of 2 players", () => {
    it("generates 1 round with 1 pairing", () => {
      const groups = [makeGroup("A", ["p1", "p2"])];
      const result = generateWamPairings(groups);

      expect(result.rounds).toHaveLength(1);
      expect(result.rounds[0].pairings).toHaveLength(1);
      expect(result.maxRounds).toBe(1);
    });

    it("pairs the two players against each other", () => {
      const groups = [makeGroup("A", ["p1", "p2"])];
      const result = generateWamPairings(groups);

      const pairing = result.rounds[0].pairings[0];
      const players = [pairing.whitePlayerId, pairing.blackPlayerId].sort();
      expect(players).toEqual(["p1", "p2"]);
    });

    it("2-player group mixed with 4-player group", () => {
      const groups = [
        makeGroup("A", ["a1", "a2", "a3", "a4"]),
        makeGroup("B", ["b1", "b2"]),
      ];
      const result = generateWamPairings(groups);

      // A has 3 rounds, B has 1 round → max = 3
      expect(result.rounds).toHaveLength(3);
      expect(result.maxRounds).toBe(3);

      // Round 1 has pairings from both groups
      expect(result.rounds[0].pairings.length).toBeGreaterThanOrEqual(3);

      // Rounds 2-3 have pairings only from group A
      for (let i = 1; i < 3; i++) {
        const bIds = result.rounds[i].pairings.filter(
          (p) => p.whitePlayerId === "b1" || p.whitePlayerId === "b2" ||
                 p.blackPlayerId === "b1" || p.blackPlayerId === "b2"
        );
        expect(bIds).toHaveLength(0);
      }
    });
  });

  describe("empty groups", () => {
    it("returns empty result for empty groups array", () => {
      const result = generateWamPairings([]);

      expect(result.rounds).toEqual([]);
      expect(result.maxRounds).toBe(0);
    });
  });

  describe("groupId tracking", () => {
    it("sets correct groupId on all pairings", () => {
      const groups = [
        makeGroup("A", ["a1", "a2", "a3", "a4"]),
        makeGroup("B", ["b1", "b2", "b3", "b4"]),
      ];
      const result = generateWamPairings(groups);

      for (const round of result.rounds) {
        for (const p of round.pairings) {
          if (p.whitePlayerId.startsWith("a")) {
            expect(p.groupId).toBe("group-A");
          } else {
            expect(p.groupId).toBe("group-B");
          }
        }
      }
    });
  });

  describe("board numbers", () => {
    it("pairings have sequential board numbers per round", () => {
      const groups = [
        makeGroup("A", ["a1", "a2", "a3", "a4"]),
        makeGroup("B", ["b1", "b2", "b3", "b4"]),
      ];
      const result = generateWamPairings(groups);

      for (const round of result.rounds) {
        const boards = round.pairings.map((p) => p.boardNumber);
        expect(boards).toEqual(boards.map((_, i) => i + 1));
      }
    });
  });
});
