import { describe, it, expect } from "vitest";
import {
  advancePlayers,
  createThirdPlaceSlots,
  advanceDoubleElimination,
  createGrandFinalSlots,
} from "../advancement";
import type { KoMatchResult } from "../types";

// ─── Single Elimination Advancement ─────────────────────

describe("advancePlayers", () => {
  it("advances player with higher score", () => {
    const results: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p1", playerBId: "p2", playerAScore: 1, playerBScore: 0 },
    ];
    const { winners, losers, nextSlots } = advancePlayers(results);
    expect(winners).toEqual(["p1"]);
    expect(losers).toEqual(["p2"]);
    expect(nextSlots).toHaveLength(1);
    expect(nextSlots[0].playerId).toBe("p1");
  });

  it("advances black on higher score", () => {
    const results: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p1", playerBId: "p2", playerAScore: 0.5, playerBScore: 1.5 },
    ];
    const { winners, losers } = advancePlayers(results);
    expect(winners).toEqual(["p2"]);
    expect(losers).toEqual(["p1"]);
  });

  it("does NOT auto-advance on a tie — surfaces the tied match instead", () => {
    // Pre-fix behaviour was "tie → black wins by color", which loses a player
    // their KO match on white-or-black assignment, not on play. The new
    // contract: tied matches go into `tiedMatches` and the caller is
    // responsible for generating a tiebreak round (or blocking on MANUAL).
    const results: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p1", playerBId: "p2", playerAScore: 1, playerBScore: 1 },
    ];
    const { winners, losers, nextSlots, tiedMatches } = advancePlayers(results);
    expect(winners).toEqual([]);
    expect(losers).toEqual([]);
    expect(nextSlots).toEqual([]);
    expect(tiedMatches).toHaveLength(1);
    expect(tiedMatches[0].playerAId).toBe("p1");
    expect(tiedMatches[0].playerBId).toBe("p2");
  });

  it("alternating-colors tie surfaces correctly: 2.5-2.5 anchored on game-1 identities is tied, not decided", () => {
    // Upstream aggregation (rounds POST / aggregateAcrossTiebreakChain)
    // produces a single KoMatchResult per slot anchored on game 1's
    // white/black. advancePlayers operates on that already-anchored shape;
    // an equal score surfaces as tied regardless of who was white in any
    // given game. This test exists to prevent a regression to per-color
    // semantics: 2.5-2.5 must surface as tied, not be silently advanced.
    const results: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "pA", playerBId: "pB", playerAScore: 2.5, playerBScore: 2.5 },
    ];
    const { winners, losers, nextSlots, tiedMatches } = advancePlayers(results);
    expect(winners).toEqual([]);
    expect(losers).toEqual([]);
    expect(nextSlots).toEqual([]);
    expect(tiedMatches).toHaveLength(1);
    expect(tiedMatches[0]).toEqual({
      slotNumber: 1,
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 2.5,
      playerBScore: 2.5,
    });
  });

  it("Armageddon mode: drawn game counts as a black win (draw odds)", () => {
    // Caller passes `{ armageddon: true }` when the round being aggregated
    // has Round.koTiebreakStage === "ARMAGEDDON". Black has draw odds, so a
    // 0.5-0.5 result becomes a decisive black win — match is NOT tied.
    const results: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p1", playerBId: "p2", playerAScore: 0.5, playerBScore: 0.5 },
    ];
    const { winners, losers, tiedMatches } = advancePlayers(results, { armageddon: true });
    expect(winners).toEqual(["p2"]);
    expect(losers).toEqual(["p1"]);
    expect(tiedMatches).toEqual([]);
  });

  it("decisive matches still advance even when other matches are tied", () => {
    const results: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p1", playerBId: "p4", playerAScore: 1, playerBScore: 0 },
      { slotNumber: 2, playerAId: "p2", playerBId: "p3", playerAScore: 0.5, playerBScore: 0.5 },
    ];
    const { winners, losers, nextSlots, tiedMatches } = advancePlayers(results);
    expect(winners).toEqual(["p1"]);
    expect(losers).toEqual(["p4"]);
    expect(nextSlots).toHaveLength(1);
    expect(tiedMatches).toHaveLength(1);
    expect(tiedMatches[0].slotNumber).toBe(2);
  });

  it("handles multiple matches", () => {
    const results: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p1", playerBId: "p4", playerAScore: 1, playerBScore: 0 },
      { slotNumber: 2, playerAId: "p2", playerBId: "p3", playerAScore: 0, playerBScore: 1 },
    ];
    const { winners, losers, nextSlots } = advancePlayers(results);
    expect(winners).toEqual(["p1", "p3"]);
    expect(losers).toEqual(["p4", "p2"]);
    expect(nextSlots).toHaveLength(2);
    expect(nextSlots[0].slotNumber).toBe(1);
    expect(nextSlots[1].slotNumber).toBe(2);
  });

  it("assigns sequential slot numbers to next round", () => {
    const results: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "a", playerBId: "b", playerAScore: 1, playerBScore: 0 },
      { slotNumber: 2, playerAId: "c", playerBId: "d", playerAScore: 1, playerBScore: 0 },
      { slotNumber: 3, playerAId: "e", playerBId: "f", playerAScore: 1, playerBScore: 0 },
      { slotNumber: 4, playerAId: "g", playerBId: "h", playerAScore: 1, playerBScore: 0 },
    ];
    const { nextSlots } = advancePlayers(results);
    expect(nextSlots.map((s) => s.slotNumber)).toEqual([1, 2, 3, 4]);
  });
});

// ─── Third Place Match ──────────────────────────────────

describe("createThirdPlaceSlots", () => {
  it("creates two slots for the semi-final losers", () => {
    const slots = createThirdPlaceSlots("loser1", "loser2");
    expect(slots).toHaveLength(2);
    expect(slots[0]).toEqual({ slotNumber: 1, playerId: "loser1", seed: 0 });
    expect(slots[1]).toEqual({ slotNumber: 2, playerId: "loser2", seed: 0 });
  });
});

// ─── Double Elimination ─────────────────────────────────

describe("advanceDoubleElimination", () => {
  it("drops winner-bracket losers to loser bracket (first round)", () => {
    const winnerResults: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p1", playerBId: "p4", playerAScore: 1, playerBScore: 0 },
      { slotNumber: 2, playerAId: "p2", playerBId: "p3", playerAScore: 0, playerBScore: 1 },
    ];
    const loserResults: KoMatchResult[] = []; // no loser bracket yet

    const result = advanceDoubleElimination(winnerResults, loserResults);
    expect(result.nextWinnerSlots).toHaveLength(2);
    expect(result.nextWinnerSlots.map((s) => s.playerId)).toEqual(["p1", "p3"]);
    // p4 and p2 dropped to loser bracket
    expect(result.nextLoserSlots).toHaveLength(2);
    expect(result.nextLoserSlots.map((s) => s.playerId)).toContain("p4");
    expect(result.nextLoserSlots.map((s) => s.playerId)).toContain("p2");
    expect(result.eliminated).toHaveLength(0);
    expect(result.grandFinal).toBe(false);
  });

  it("eliminates loser-bracket losers", () => {
    const winnerResults: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p1", playerBId: "p3", playerAScore: 1, playerBScore: 0 },
    ];
    const loserResults: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p4", playerBId: "p2", playerAScore: 1, playerBScore: 0 },
    ];

    const result = advanceDoubleElimination(winnerResults, loserResults);
    expect(result.eliminated).toContain("p2");
  });
});

// ─── Grand Final Slots ──────────────────────────────────

describe("createGrandFinalSlots", () => {
  it("creates slots for winner and loser bracket champions", () => {
    const slots = createGrandFinalSlots("champ1", "champ2");
    expect(slots).toHaveLength(2);
    expect(slots[0].playerId).toBe("champ1");
    expect(slots[1].playerId).toBe("champ2");
  });
});
