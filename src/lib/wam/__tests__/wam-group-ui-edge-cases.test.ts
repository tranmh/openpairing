import { describe, it, expect } from "vitest";
import { solveGroupSizes } from "../group-size-solver";
import { assignPlayersToGroups, detectClubConflicts } from "../group-assignment";
import type { WamPlayer } from "../group-assignment";

function makePlayers(count: number, baseRating = 1500): WamPlayer[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    rating: baseRating - i * 100,
    club: `Club${String.fromCharCode(65 + (i % 10))}`,
    jokerPoints: 0,
  }));
}

// --- Edge cases for the WAM group assignment UI integration ---

describe("solveGroupSizes with non-standard defaultSize", () => {
  it("throws for defaultSize=1 (schema default boardCount)", () => {
    // boardCount defaults to 1 in the schema. The UI must handle this.
    expect(() => solveGroupSizes(10, 1)).toThrow("Default group size must be 4 or 6");
  });

  it("throws for defaultSize=2", () => {
    expect(() => solveGroupSizes(10, 2)).toThrow();
  });

  it("throws for defaultSize=0", () => {
    expect(() => solveGroupSizes(10, 0)).toThrow();
  });
});

describe("assignPlayersToGroups minimum player validation", () => {
  it("throws for exactly 2 active players", () => {
    const players = makePlayers(2);
    expect(() => assignPlayersToGroups(players, 4, "SERPENTINE")).toThrow(
      "WAM requires at least 3 players"
    );
  });

  it("throws for 0 players", () => {
    expect(() => assignPlayersToGroups([], 4, "SERPENTINE")).toThrow();
  });

  it("succeeds for exactly 3 players", () => {
    const players = makePlayers(3);
    const result = assignPlayersToGroups(players, 4, "SERPENTINE");
    expect(result).toHaveLength(1);
    expect(result[0].playerIds).toHaveLength(3);
  });
});

describe("assignPlayersToGroups with empty club fields", () => {
  it("handles players with empty string clubs (no false conflicts)", () => {
    const players: WamPlayer[] = [
      { id: "p1", name: "A", rating: 2000, club: "", jokerPoints: 0 },
      { id: "p2", name: "B", rating: 1900, club: "", jokerPoints: 0 },
      { id: "p3", name: "C", rating: 1800, club: "", jokerPoints: 0 },
      { id: "p4", name: "D", rating: 1700, club: "", jokerPoints: 0 },
    ];
    const groups = assignPlayersToGroups(players, 4, "SEQUENTIAL");
    const conflicts = detectClubConflicts(groups, players);
    // Empty string clubs should NOT trigger conflicts (no club = independent)
    expect(conflicts).toHaveLength(0);
  });
});

describe("detectClubConflicts with real club data", () => {
  it("detects same-club players in same group", () => {
    const players: WamPlayer[] = [
      { id: "p1", name: "Alice", rating: 2000, club: "SC Berlin", jokerPoints: 0 },
      { id: "p2", name: "Bob", rating: 1900, club: "SC Berlin", jokerPoints: 0 },
      { id: "p3", name: "Charlie", rating: 1800, club: "SC Munich", jokerPoints: 0 },
      { id: "p4", name: "Diana", rating: 1700, club: "SC Munich", jokerPoints: 0 },
    ];
    // Sequential: all 4 in one group
    const groups = assignPlayersToGroups(players, 4, "SEQUENTIAL");
    const conflicts = detectClubConflicts(groups, players);
    expect(conflicts.length).toBeGreaterThanOrEqual(1);
    expect(conflicts.some((c) => c.club === "SC Berlin")).toBe(true);
  });

  it("returns no conflicts when all players have different clubs", () => {
    const players = makePlayers(8);
    const groups = assignPlayersToGroups(players, 4, "SERPENTINE");
    const conflicts = detectClubConflicts(groups, players);
    expect(conflicts).toHaveLength(0);
  });
});

describe("group assignment with all same rating", () => {
  it("handles all players having identical rating", () => {
    const players: WamPlayer[] = Array.from({ length: 8 }, (_, i) => ({
      id: `p${i + 1}`,
      name: `Player ${i + 1}`,
      rating: 1500,
      club: `Club${i}`,
      jokerPoints: 0,
    }));
    const groups = assignPlayersToGroups(players, 4, "SERPENTINE");
    expect(groups).toHaveLength(2);
    expect(groups[0].playerIds).toHaveLength(4);
    expect(groups[1].playerIds).toHaveLength(4);
  });
});

describe("group assignment preserves all player IDs", () => {
  it("every player appears in exactly one group (no loss, no duplication)", () => {
    for (const count of [3, 7, 10, 13, 15, 20]) {
      const players = makePlayers(count);
      const groups = assignPlayersToGroups(players, 4, "SERPENTINE");
      const allIds = groups.flatMap((g) => g.playerIds);
      expect(allIds).toHaveLength(count);
      expect(new Set(allIds).size).toBe(count);
    }
  });
});

describe("solveGroupSizes result invariants", () => {
  it("all sizes between 3-6 for various player counts", () => {
    for (let n = 3; n <= 30; n++) {
      const sizes = solveGroupSizes(n, 4);
      expect(sizes.reduce((a, b) => a + b, 0)).toBe(n);
      for (const s of sizes) {
        expect(s).toBeGreaterThanOrEqual(3);
        expect(s).toBeLessThanOrEqual(6);
      }
    }
  });

  it("all sizes between 3-6 for defaultSize=6", () => {
    for (let n = 3; n <= 30; n++) {
      const sizes = solveGroupSizes(n, 6);
      expect(sizes.reduce((a, b) => a + b, 0)).toBe(n);
      for (const s of sizes) {
        expect(s).toBeGreaterThanOrEqual(3);
        expect(s).toBeLessThanOrEqual(6);
      }
    }
  });
});
