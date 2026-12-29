import { describe, it, expect } from "vitest";
import {
  advanceDoubleElimination,
  createGrandFinalSlots,
} from "../advancement";
import { calculateDoubleElimRanking } from "../ranking";
import type { KoMatchResult, KoRoundResultInput } from "../types";

// ─── 4-Player Double Elimination Full Flow ──────────────

describe("4-player double elimination full flow", () => {
  // Players: p1 (seed 1), p2 (seed 2), p3 (seed 3), p4 (seed 4)
  //
  // Winner Bracket R1:
  //   p1 vs p4 → p1 wins
  //   p2 vs p3 → p2 wins
  //
  // Loser Bracket R1 (dropped from W-R1):
  //   p4 vs p3 → p3 wins (p4 eliminated)
  //
  // Winner Bracket R2 (Final):
  //   p1 vs p2 → p1 wins (p2 drops to loser bracket)
  //
  // Loser Bracket R2:
  //   p3 vs p2 → p2 wins (p3 eliminated)
  //
  // Grand Final: p1 vs p2 → p1 wins

  it("W-R1: drops losers to loser bracket", () => {
    const winnerResults: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p1", playerBId: "p4", playerAScore: 1, playerBScore: 0 },
      { slotNumber: 2, playerAId: "p2", playerBId: "p3", playerAScore: 1, playerBScore: 0 },
    ];

    const result = advanceDoubleElimination(winnerResults, []);
    expect(result.nextWinnerSlots).toHaveLength(2);
    expect(result.nextWinnerSlots.map((s) => s.playerId)).toEqual(["p1", "p2"]);
    expect(result.nextLoserSlots).toHaveLength(2);
    expect(result.eliminated).toHaveLength(0);
    expect(result.grandFinal).toBe(false);
  });

  it("L-R1 + W-R2: eliminates loser bracket losers, drops winner bracket loser", () => {
    // Loser bracket R1: p4 vs p3
    const loserResults: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p4", playerBId: "p3", playerAScore: 0, playerBScore: 1 },
    ];
    // Winner bracket R2: p1 vs p2
    const winnerResults: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p1", playerBId: "p2", playerAScore: 1, playerBScore: 0 },
    ];

    const result = advanceDoubleElimination(winnerResults, loserResults);
    expect(result.eliminated).toContain("p4"); // lost in loser bracket
    expect(result.nextWinnerSlots).toHaveLength(1);
    expect(result.nextWinnerSlots[0].playerId).toBe("p1");
    // p2 dropped to loser bracket, p3 won in loser bracket
    // Next loser bracket should have p3 (loser winner) and p2 (dropped)
  });

  it("grand final slots are correct", () => {
    const slots = createGrandFinalSlots("p1", "p2");
    expect(slots).toHaveLength(2);
    expect(slots[0].playerId).toBe("p1");
    expect(slots[1].playerId).toBe("p2");
  });
});

// ─── Double Elimination Edge Cases ──────────────────────

describe("advanceDoubleElimination edge cases", () => {
  it("first round: no loser bracket exists yet", () => {
    const winnerResults: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "a", playerBId: "b", playerAScore: 1, playerBScore: 0 },
    ];
    const result = advanceDoubleElimination(winnerResults, []);
    expect(result.nextWinnerSlots).toHaveLength(1);
    expect(result.nextLoserSlots).toHaveLength(1);
    expect(result.nextLoserSlots[0].playerId).toBe("b");
    expect(result.eliminated).toHaveLength(0);
    expect(result.grandFinal).toBe(false);
  });

  it("loser bracket losers are eliminated", () => {
    const winnerResults: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "a", playerBId: "c", playerAScore: 1, playerBScore: 0 },
    ];
    const loserResults: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "b", playerBId: "d", playerAScore: 1, playerBScore: 0 },
    ];
    const result = advanceDoubleElimination(winnerResults, loserResults);
    expect(result.eliminated).toContain("d");
    expect(result.eliminated).not.toContain("b");
  });

  it("empty winner results still processes loser results", () => {
    const loserResults: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "x", playerBId: "y", playerAScore: 1, playerBScore: 0 },
    ];
    const result = advanceDoubleElimination([], loserResults);
    expect(result.eliminated).toContain("y");
    expect(result.nextWinnerSlots).toHaveLength(0);
  });
});

// ─── Double Elimination Ranking ─────────────────────────

describe("calculateDoubleElimRanking edge cases", () => {
  it("handles complete 4-player tournament", () => {
    const winnerRounds: KoRoundResultInput[] = [];
    const loserRounds: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["p4"] },
      { roundIndex: 1, losers: ["p3"] },
    ];
    const ranking = calculateDoubleElimRanking(winnerRounds, loserRounds, "p1", "p2");
    expect(ranking[0]).toEqual({ playerId: "p1", rank: 1 });
    expect(ranking[1]).toEqual({ playerId: "p2", rank: 2 });
    // p3 eliminated later than p4, so p3 ranks higher
    const p3 = ranking.find((r) => r.playerId === "p3")!;
    const p4 = ranking.find((r) => r.playerId === "p4")!;
    expect(p3.rank).toBeLessThan(p4.rank);
  });

  it("handles tournament with no eliminations yet", () => {
    const ranking = calculateDoubleElimRanking([], [], null, null);
    expect(ranking).toEqual([]);
  });

  it("players eliminated in same round get same rank", () => {
    const loserRounds: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["a", "b", "c", "d"] },
    ];
    const ranking = calculateDoubleElimRanking([], loserRounds, "w", "l");
    const eliminated = ranking.filter((r) => ["a", "b", "c", "d"].includes(r.playerId));
    // All eliminated in same round should have same rank
    expect(new Set(eliminated.map((r) => r.rank)).size).toBe(1);
  });
});
