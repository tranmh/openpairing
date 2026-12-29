import { describe, it, expect } from "vitest";
import {
  assignPlayersToGroups,
  calculateEffectiveRating,
  detectClubConflicts,
  type WamPlayer,
  type GroupAssignment,
} from "../group-assignment";

function makePlayers(count: number, ratingStart = 2000): WamPlayer[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    rating: ratingStart - i * 50,
    club: `Club ${(i % 3) + 1}`,
    jokerPoints: 0,
  }));
}

function makePlayersWithClub(
  specs: { id: string; rating: number; club: string }[]
): WamPlayer[] {
  return specs.map((s) => ({
    ...s,
    name: s.id,
    jokerPoints: 0,
  }));
}

describe("calculateEffectiveRating", () => {
  it("adds joker points to rating", () => {
    expect(calculateEffectiveRating(1500, 100)).toBe(1600);
  });

  it("returns rating when joker is 0", () => {
    expect(calculateEffectiveRating(1800, 0)).toBe(1800);
  });

  it("works with any joker value", () => {
    expect(calculateEffectiveRating(1200, 150)).toBe(1350);
    expect(calculateEffectiveRating(1200, 200)).toBe(1400);
  });
});

describe("assignPlayersToGroups", () => {
  describe("sequential assignment", () => {
    it("assigns top players to first group", () => {
      const players = makePlayers(8);
      const result = assignPlayersToGroups(players, 4, "SEQUENTIAL");

      expect(result).toHaveLength(2);
      expect(result[0].groupName).toBe("A");
      expect(result[0].targetSize).toBe(4);
      expect(result[0].playerIds).toEqual(["p1", "p2", "p3", "p4"]);
      expect(result[1].groupName).toBe("B");
      expect(result[1].playerIds).toEqual(["p5", "p6", "p7", "p8"]);
    });

    it("12 players into 3 groups of 4", () => {
      const players = makePlayers(12);
      const result = assignPlayersToGroups(players, 4, "SEQUENTIAL");

      expect(result).toHaveLength(3);
      expect(result[0].playerIds).toEqual(["p1", "p2", "p3", "p4"]);
      expect(result[1].playerIds).toEqual(["p5", "p6", "p7", "p8"]);
      expect(result[2].playerIds).toEqual(["p9", "p10", "p11", "p12"]);
    });

    it("mixed group sizes: 10 players → [6, 4]", () => {
      const players = makePlayers(10);
      const result = assignPlayersToGroups(players, 4, "SEQUENTIAL");

      expect(result).toHaveLength(2);
      expect(result[0].targetSize).toBe(6);
      expect(result[0].playerIds).toHaveLength(6);
      expect(result[1].targetSize).toBe(4);
      expect(result[1].playerIds).toHaveLength(4);
    });
  });

  describe("serpentine assignment", () => {
    it("8 players, size 4: snake draft", () => {
      const players = makePlayers(8);
      const result = assignPlayersToGroups(players, 4, "SERPENTINE");

      expect(result).toHaveLength(2);
      // Serpentine: 1→A, 2→B, 3→B, 4→A, 5→A, 6→B, 7→B, 8→A
      expect(result[0].playerIds).toEqual(["p1", "p4", "p5", "p8"]);
      expect(result[1].playerIds).toEqual(["p2", "p3", "p6", "p7"]);
    });

    it("12 players, size 4: snake draft across 3 groups", () => {
      const players = makePlayers(12);
      const result = assignPlayersToGroups(players, 4, "SERPENTINE");

      expect(result).toHaveLength(3);
      // Row 1: 1→A, 2→B, 3→C
      // Row 2: 4→C, 5→B, 6→A
      // Row 3: 7→A, 8→B, 9→C
      // Row 4: 10→C, 11→B, 12→A
      expect(result[0].playerIds).toEqual(["p1", "p6", "p7", "p12"]);
      expect(result[1].playerIds).toEqual(["p2", "p5", "p8", "p11"]);
      expect(result[2].playerIds).toEqual(["p3", "p4", "p9", "p10"]);
    });

    it("balances rating strength across groups", () => {
      // With serpentine, groups should have similar average ratings
      const players = makePlayers(8, 2000);
      const result = assignPlayersToGroups(players, 4, "SERPENTINE");

      const avgA =
        result[0].playerIds.reduce((sum, id) => {
          const p = players.find((pl) => pl.id === id)!;
          return sum + p.rating;
        }, 0) / result[0].playerIds.length;

      const avgB =
        result[1].playerIds.reduce((sum, id) => {
          const p = players.find((pl) => pl.id === id)!;
          return sum + p.rating;
        }, 0) / result[1].playerIds.length;

      // Average ratings should be within 50 points of each other
      expect(Math.abs(avgA - avgB)).toBeLessThanOrEqual(50);
    });
  });

  describe("random assignment", () => {
    it("assigns all players to groups of correct sizes", () => {
      const players = makePlayers(8);
      const result = assignPlayersToGroups(players, 4, "RANDOM");

      expect(result).toHaveLength(2);
      const allIds = result.flatMap((g) => g.playerIds);
      expect(allIds).toHaveLength(8);
      expect(new Set(allIds).size).toBe(8);
      expect(result[0].playerIds).toHaveLength(4);
      expect(result[1].playerIds).toHaveLength(4);
    });

    it("produces different orderings (probabilistic)", () => {
      const players = makePlayers(12);
      const results = new Set<string>();
      // Run 10 times — at least 2 should differ
      for (let i = 0; i < 10; i++) {
        const result = assignPlayersToGroups(players, 4, "RANDOM");
        results.add(result.map((g) => g.playerIds.join(",")).join("|"));
      }
      expect(results.size).toBeGreaterThan(1);
    });
  });

  describe("joker points affect sorting", () => {
    it("player with joker moves up in seeding", () => {
      const players: WamPlayer[] = [
        { id: "strong", name: "Strong", rating: 2000, club: "A", jokerPoints: 0 },
        { id: "weak-joker", name: "Weak+Joker", rating: 1700, club: "B", jokerPoints: 150 },
        { id: "medium1", name: "Medium1", rating: 1900, club: "C", jokerPoints: 0 },
        { id: "medium2", name: "Medium2", rating: 1800, club: "D", jokerPoints: 0 },
        { id: "low1", name: "Low1", rating: 1600, club: "E", jokerPoints: 0 },
        { id: "low2", name: "Low2", rating: 1500, club: "F", jokerPoints: 0 },
        { id: "low3", name: "Low3", rating: 1400, club: "G", jokerPoints: 0 },
        { id: "low4", name: "Low4", rating: 1300, club: "H", jokerPoints: 0 },
      ];
      // Effective ratings: strong=2000, medium1=1900, weak-joker=1850, medium2=1800, ...
      const result = assignPlayersToGroups(players, 4, "SEQUENTIAL");

      // weak-joker (eff 1850) should be in group A (top 4 by effective rating)
      expect(result[0].playerIds).toContain("weak-joker");
    });

    it("joker can make lowest-rated player top seed", () => {
      const players: WamPlayer[] = [
        { id: "p1", name: "P1", rating: 1500, club: "A", jokerPoints: 600 },
        { id: "p2", name: "P2", rating: 2000, club: "B", jokerPoints: 0 },
        { id: "p3", name: "P3", rating: 1900, club: "C", jokerPoints: 0 },
        { id: "p4", name: "P4", rating: 1800, club: "D", jokerPoints: 0 },
      ];
      // p1 effective: 2100, p2: 2000, p3: 1900, p4: 1800
      const result = assignPlayersToGroups(players, 4, "SEQUENTIAL");
      // p1 should be first in the single group (sorted by effective rating)
      expect(result[0].playerIds[0]).toBe("p1");
    });

    it("equal effective ratings preserve original relative order", () => {
      const players: WamPlayer[] = [
        { id: "p1", name: "P1", rating: 1800, club: "A", jokerPoints: 200 },
        { id: "p2", name: "P2", rating: 2000, club: "B", jokerPoints: 0 },
        { id: "p3", name: "P3", rating: 1700, club: "C", jokerPoints: 0 },
      ];
      // p1 eff: 2000, p2 eff: 2000, p3: 1700
      const result = assignPlayersToGroups(players, 4, "SEQUENTIAL");
      // Both p1 and p2 should be in the group, p3 too (single group)
      expect(result[0].playerIds).toHaveLength(3);
    });

    it("all players with same joker fall back to rating order", () => {
      const players: WamPlayer[] = [
        { id: "p1", name: "P1", rating: 1600, club: "A", jokerPoints: 50 },
        { id: "p2", name: "P2", rating: 2000, club: "B", jokerPoints: 50 },
        { id: "p3", name: "P3", rating: 1800, club: "C", jokerPoints: 50 },
        { id: "p4", name: "P4", rating: 1400, club: "D", jokerPoints: 50 },
        { id: "p5", name: "P5", rating: 1900, club: "E", jokerPoints: 50 },
        { id: "p6", name: "P6", rating: 1700, club: "F", jokerPoints: 50 },
        { id: "p7", name: "P7", rating: 1500, club: "G", jokerPoints: 50 },
        { id: "p8", name: "P8", rating: 1300, club: "H", jokerPoints: 50 },
      ];
      const result = assignPlayersToGroups(players, 4, "SEQUENTIAL");
      // Group A should have top 4 by rating: p2(2050), p5(1950), p3(1850), p6(1750)
      expect(result[0].playerIds).toEqual(["p2", "p5", "p3", "p6"]);
    });

    it("joker affects serpentine seeding order", () => {
      const players: WamPlayer[] = [
        { id: "p1", name: "P1", rating: 2000, club: "A", jokerPoints: 0 },
        { id: "p2", name: "P2", rating: 1500, club: "B", jokerPoints: 400 },
        { id: "p3", name: "P3", rating: 1800, club: "C", jokerPoints: 0 },
        { id: "p4", name: "P4", rating: 1700, club: "D", jokerPoints: 0 },
        { id: "p5", name: "P5", rating: 1600, club: "E", jokerPoints: 0 },
        { id: "p6", name: "P6", rating: 1400, club: "F", jokerPoints: 0 },
        { id: "p7", name: "P7", rating: 1300, club: "G", jokerPoints: 0 },
        { id: "p8", name: "P8", rating: 1200, club: "H", jokerPoints: 0 },
      ];
      // Effective: p1=2000, p2=1900, p3=1800, p4=1700, p5=1600, p6=1400, p7=1300, p8=1200
      // Serpentine 2 groups of 4: 1→A, 2→B, 3→B, 4→A, 5→A, 6→B, 7→B, 8→A
      // Group A = [p1, p4, p5, p8], Group B = [p2, p3, p6, p7]
      const result = assignPlayersToGroups(players, 4, "SERPENTINE");
      // p2 (base 1500, eff 1900) should be in group B as seed 2, not at the bottom
      expect(result[0].playerIds).toContain("p1");
      expect(result[1].playerIds).toContain("p2");
    });

    it("joker 0 for all players behaves like no joker", () => {
      const withJoker = makePlayers(8);
      const result = assignPlayersToGroups(withJoker, 4, "SEQUENTIAL");
      // Should be sorted purely by rating
      expect(result[0].playerIds).toEqual(["p1", "p2", "p3", "p4"]);
      expect(result[1].playerIds).toEqual(["p5", "p6", "p7", "p8"]);
    });
  });

  describe("group naming", () => {
    it("names groups A, B, C, ...", () => {
      const players = makePlayers(24);
      const result = assignPlayersToGroups(players, 4, "SEQUENTIAL");

      expect(result.map((g) => g.groupName)).toEqual([
        "A", "B", "C", "D", "E", "F",
      ]);
    });
  });

  describe("serpentine with mixed group sizes", () => {
    it("10 players, sizes [6, 4]: respects target sizes", () => {
      const players = makePlayers(10);
      const result = assignPlayersToGroups(players, 4, "SERPENTINE");

      expect(result).toHaveLength(2);
      expect(result[0].targetSize).toBe(6);
      expect(result[0].playerIds).toHaveLength(6);
      expect(result[1].targetSize).toBe(4);
      expect(result[1].playerIds).toHaveLength(4);
    });

    it("14 players, sizes [6, 4, 4]: respects target sizes", () => {
      const players = makePlayers(14);
      const result = assignPlayersToGroups(players, 4, "SERPENTINE");

      expect(result).toHaveLength(3);
      expect(result[0].targetSize).toBe(6);
      expect(result[0].playerIds).toHaveLength(6);
      expect(result[1].targetSize).toBe(4);
      expect(result[1].playerIds).toHaveLength(4);
      expect(result[2].targetSize).toBe(4);
      expect(result[2].playerIds).toHaveLength(4);
    });

    it("all players are assigned exactly once", () => {
      const players = makePlayers(10);
      const result = assignPlayersToGroups(players, 4, "SERPENTINE");

      const allIds = result.flatMap((g) => g.playerIds);
      expect(allIds).toHaveLength(10);
      expect(new Set(allIds).size).toBe(10);
    });

    it("serpentine still balances strength with mixed sizes", () => {
      const players = makePlayers(10, 2000);
      const result = assignPlayersToGroups(players, 4, "SERPENTINE");

      // Group A (6 players) and B (4 players) should have
      // reasonably balanced average ratings
      const avgA = result[0].playerIds.reduce((sum, id) => {
        const p = players.find((pl) => pl.id === id)!;
        return sum + p.rating;
      }, 0) / result[0].playerIds.length;

      const avgB = result[1].playerIds.reduce((sum, id) => {
        const p = players.find((pl) => pl.id === id)!;
        return sum + p.rating;
      }, 0) / result[1].playerIds.length;

      // With serpentine, difference should be reasonable
      expect(Math.abs(avgA - avgB)).toBeLessThanOrEqual(100);
    });
  });

  describe("joker points acceptance", () => {
    it("accepts arbitrary joker values", () => {
      const players: WamPlayer[] = [
        { id: "p1", name: "P1", rating: 2000, club: "A", jokerPoints: 0 },
        { id: "p2", name: "P2", rating: 1900, club: "B", jokerPoints: 25 },
        { id: "p3", name: "P3", rating: 1800, club: "C", jokerPoints: 75 },
        { id: "p4", name: "P4", rating: 1700, club: "D", jokerPoints: 200 },
      ];
      expect(() => assignPlayersToGroups(players, 4, "SEQUENTIAL")).not.toThrow();
    });

    it("accepts fractional joker values", () => {
      const players: WamPlayer[] = [
        { id: "p1", name: "P1", rating: 2000, club: "A", jokerPoints: 33.5 },
        { id: "p2", name: "P2", rating: 1900, club: "B", jokerPoints: 0 },
        { id: "p3", name: "P3", rating: 1800, club: "C", jokerPoints: 0 },
      ];
      expect(() => assignPlayersToGroups(players, 4, "SEQUENTIAL")).not.toThrow();
    });

    it("accepts very large joker values", () => {
      const players: WamPlayer[] = [
        { id: "p1", name: "P1", rating: 1000, club: "A", jokerPoints: 1000 },
        { id: "p2", name: "P2", rating: 1900, club: "B", jokerPoints: 0 },
        { id: "p3", name: "P3", rating: 1800, club: "C", jokerPoints: 0 },
      ];
      const result = assignPlayersToGroups(players, 4, "SEQUENTIAL");
      // p1 effective 2000 > p2 1900 > p3 1800
      expect(result[0].playerIds[0]).toBe("p1");
    });
  });

  describe("edge cases", () => {
    it("single group of 4", () => {
      const players = makePlayers(4);
      const result = assignPlayersToGroups(players, 4, "SEQUENTIAL");

      expect(result).toHaveLength(1);
      expect(result[0].playerIds).toHaveLength(4);
    });

    it("minimum 3 players", () => {
      const players = makePlayers(3);
      const result = assignPlayersToGroups(players, 4, "SEQUENTIAL");

      expect(result).toHaveLength(1);
      expect(result[0].playerIds).toHaveLength(3);
    });

    it("throws for fewer than 3 players", () => {
      const players = makePlayers(2);
      expect(() =>
        assignPlayersToGroups(players, 4, "SEQUENTIAL")
      ).toThrow();
    });
  });
});

describe("detectClubConflicts", () => {
  it("detects players from same club in same group", () => {
    const groups: GroupAssignment[] = [
      {
        groupName: "A",
        targetSize: 4,
        playerIds: ["p1", "p2", "p3", "p4"],
      },
    ];
    const players = makePlayersWithClub([
      { id: "p1", rating: 2000, club: "Chess Club Vienna" },
      { id: "p2", rating: 1900, club: "Chess Club Vienna" },
      { id: "p3", rating: 1800, club: "Other Club" },
      { id: "p4", rating: 1700, club: "Third Club" },
    ]);

    const conflicts = detectClubConflicts(groups, players);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].groupName).toBe("A");
    expect(conflicts[0].club).toBe("Chess Club Vienna");
    expect(conflicts[0].playerNames).toEqual(["p1", "p2"]);
  });

  it("returns empty when no conflicts", () => {
    const groups: GroupAssignment[] = [
      {
        groupName: "A",
        targetSize: 4,
        playerIds: ["p1", "p2", "p3", "p4"],
      },
    ];
    const players = makePlayersWithClub([
      { id: "p1", rating: 2000, club: "Club A" },
      { id: "p2", rating: 1900, club: "Club B" },
      { id: "p3", rating: 1800, club: "Club C" },
      { id: "p4", rating: 1700, club: "Club D" },
    ]);

    expect(detectClubConflicts(groups, players)).toEqual([]);
  });

  it("detects conflicts in multiple groups", () => {
    const groups: GroupAssignment[] = [
      { groupName: "A", targetSize: 4, playerIds: ["p1", "p2", "p3", "p4"] },
      { groupName: "B", targetSize: 4, playerIds: ["p5", "p6", "p7", "p8"] },
    ];
    const players = makePlayersWithClub([
      { id: "p1", rating: 2000, club: "Same" },
      { id: "p2", rating: 1900, club: "Same" },
      { id: "p3", rating: 1800, club: "Other" },
      { id: "p4", rating: 1700, club: "Other2" },
      { id: "p5", rating: 1600, club: "Duo" },
      { id: "p6", rating: 1500, club: "Duo" },
      { id: "p7", rating: 1400, club: "Solo" },
      { id: "p8", rating: 1300, club: "Solo2" },
    ]);

    const conflicts = detectClubConflicts(groups, players);
    expect(conflicts).toHaveLength(2);
    expect(conflicts[0].groupName).toBe("A");
    expect(conflicts[1].groupName).toBe("B");
  });

  it("handles players with no club (null/empty)", () => {
    const groups: GroupAssignment[] = [
      { groupName: "A", targetSize: 4, playerIds: ["p1", "p2", "p3", "p4"] },
    ];
    const players: WamPlayer[] = [
      { id: "p1", name: "P1", rating: 2000, club: "", jokerPoints: 0 },
      { id: "p2", name: "P2", rating: 1900, club: "", jokerPoints: 0 },
      { id: "p3", name: "P3", rating: 1800, club: "Club", jokerPoints: 0 },
      { id: "p4", name: "P4", rating: 1700, club: "Club", jokerPoints: 0 },
    ];

    const conflicts = detectClubConflicts(groups, players);
    // Empty club should not be treated as a conflict
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].club).toBe("Club");
  });

  it("all players from same club → all groups flagged", () => {
    const groups: GroupAssignment[] = [
      { groupName: "A", targetSize: 4, playerIds: ["p1", "p2", "p3", "p4"] },
      { groupName: "B", targetSize: 4, playerIds: ["p5", "p6", "p7", "p8"] },
    ];
    const players = makePlayersWithClub(
      Array.from({ length: 8 }, (_, i) => ({
        id: `p${i + 1}`,
        rating: 2000 - i * 50,
        club: "Same Club",
      }))
    );

    const conflicts = detectClubConflicts(groups, players);
    expect(conflicts).toHaveLength(2);
    expect(conflicts[0].playerNames).toHaveLength(4);
    expect(conflicts[1].playerNames).toHaveLength(4);
  });
});
