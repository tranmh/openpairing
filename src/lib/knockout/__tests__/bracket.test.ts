import { describe, it, expect } from "vitest";
import {
  nearestPowerOf2,
  nextPowerOf2,
  standardBracketSeeding,
  buildBracketOrder,
  generateBracketFromPlayerIds,
  generateKoRoundPairings,
  resolveByes,
  buildNextRoundSlots,
} from "../bracket";

// ─── Math Helpers ───────────────────────────────────────

describe("nearestPowerOf2", () => {
  it("returns 0 for 0 or negative", () => {
    expect(nearestPowerOf2(0)).toBe(0);
    expect(nearestPowerOf2(-5)).toBe(0);
  });

  it("returns exact powers of 2", () => {
    expect(nearestPowerOf2(1)).toBe(1);
    expect(nearestPowerOf2(2)).toBe(2);
    expect(nearestPowerOf2(4)).toBe(4);
    expect(nearestPowerOf2(8)).toBe(8);
    expect(nearestPowerOf2(16)).toBe(16);
  });

  it("returns nearest lower power of 2 for non-powers", () => {
    expect(nearestPowerOf2(3)).toBe(2);
    expect(nearestPowerOf2(5)).toBe(4);
    expect(nearestPowerOf2(6)).toBe(4);
    expect(nearestPowerOf2(7)).toBe(4);
    expect(nearestPowerOf2(9)).toBe(8);
    expect(nearestPowerOf2(15)).toBe(8);
  });
});

describe("nextPowerOf2", () => {
  it("returns 1 for 0 or negative", () => {
    expect(nextPowerOf2(0)).toBe(1);
    expect(nextPowerOf2(-3)).toBe(1);
  });

  it("returns exact powers of 2", () => {
    expect(nextPowerOf2(1)).toBe(1);
    expect(nextPowerOf2(2)).toBe(2);
    expect(nextPowerOf2(4)).toBe(4);
    expect(nextPowerOf2(8)).toBe(8);
  });

  it("returns next higher power of 2 for non-powers", () => {
    expect(nextPowerOf2(3)).toBe(4);
    expect(nextPowerOf2(5)).toBe(8);
    expect(nextPowerOf2(6)).toBe(8);
    expect(nextPowerOf2(7)).toBe(8);
    expect(nextPowerOf2(9)).toBe(16);
  });
});

// ─── Bracket Seeding ────────────────────────────────────

describe("standardBracketSeeding", () => {
  it("returns empty for 0 players", () => {
    expect(standardBracketSeeding(0)).toEqual([]);
  });

  it("returns single bye for 1 player", () => {
    expect(standardBracketSeeding(1)).toEqual([[0, null]]);
  });

  it("returns single match for 2 players", () => {
    expect(standardBracketSeeding(2)).toEqual([[0, 1]]);
  });

  it("generates correct bracket for 4 players", () => {
    const pairs = standardBracketSeeding(4);
    expect(pairs).toHaveLength(2);
    // Seed 0 vs 3 (1st vs 4th), Seed 1 vs 2 (2nd vs 3rd)
    expect(pairs).toEqual([
      [0, 3],
      [1, 2],
    ]);
  });

  it("generates correct bracket for 8 players", () => {
    const pairs = standardBracketSeeding(8);
    expect(pairs).toHaveLength(4);
    // Standard 8-player bracket: 0v7, 3v4, 1v6, 2v5
    expect(pairs).toEqual([
      [0, 7],
      [3, 4],
      [1, 6],
      [2, 5],
    ]);
  });

  it("handles 6 players with byes for top seeds", () => {
    const pairs = standardBracketSeeding(6);
    expect(pairs).toHaveLength(4);
    // 8-slot bracket with 2 byes: seeds 0 and 1 get byes
    expect(pairs).toEqual([
      [0, null], // seed 0 bye
      [3, 4],
      [1, null], // seed 1 bye
      [2, 5],
    ]);
  });

  it("handles 3 players with bye", () => {
    const pairs = standardBracketSeeding(3);
    expect(pairs).toHaveLength(2);
    expect(pairs).toEqual([
      [0, null], // seed 0 bye
      [1, 2],
    ]);
  });

  it("handles 5 players with 3 byes", () => {
    const pairs = standardBracketSeeding(5);
    expect(pairs).toHaveLength(4);
    // 8-slot bracket, seeds 0,1,2 get byes
    expect(pairs).toEqual([
      [0, null],
      [3, 4],
      [1, null],
      [2, null],
    ]);
  });
});

describe("buildBracketOrder", () => {
  it("returns [0] for size 1", () => {
    expect(buildBracketOrder(1)).toEqual([0]);
  });

  it("returns [0,1] for size 2", () => {
    expect(buildBracketOrder(2)).toEqual([0, 1]);
  });

  it("returns correct order for size 4", () => {
    expect(buildBracketOrder(4)).toEqual([0, 3, 1, 2]);
  });

  it("returns correct order for size 8", () => {
    expect(buildBracketOrder(8)).toEqual([0, 7, 3, 4, 1, 6, 2, 5]);
  });
});

// ─── Bracket Generation ─────────────────────────────────

describe("generateBracketFromPlayerIds", () => {
  it("generates bracket for 4 players", () => {
    const ids = ["p1", "p2", "p3", "p4"];
    const slots = generateBracketFromPlayerIds(ids);
    expect(slots).toHaveLength(4);
    // Seed 0 (p1) vs Seed 3 (p4)
    expect(slots[0]).toEqual({ slotNumber: 1, playerId: "p1", seed: 1 });
    expect(slots[1]).toEqual({ slotNumber: 2, playerId: "p4", seed: 4 });
    // Seed 1 (p2) vs Seed 2 (p3)
    expect(slots[2]).toEqual({ slotNumber: 3, playerId: "p2", seed: 2 });
    expect(slots[3]).toEqual({ slotNumber: 4, playerId: "p3", seed: 3 });
  });

  it("generates bracket with byes for 3 players", () => {
    const ids = ["p1", "p2", "p3"];
    const slots = generateBracketFromPlayerIds(ids);
    expect(slots).toHaveLength(4);
    // p1 gets bye
    expect(slots[0]).toEqual({ slotNumber: 1, playerId: "p1", seed: 1 });
    expect(slots[1]).toEqual({ slotNumber: 2, playerId: null, seed: 0 });
    // p2 vs p3
    expect(slots[2]).toEqual({ slotNumber: 3, playerId: "p2", seed: 2 });
    expect(slots[3]).toEqual({ slotNumber: 4, playerId: "p3", seed: 3 });
  });

  it("generates bracket for 8 players", () => {
    const ids = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"];
    const slots = generateBracketFromPlayerIds(ids);
    expect(slots).toHaveLength(8);
    // p1 vs p8
    expect(slots[0].playerId).toBe("p1");
    expect(slots[1].playerId).toBe("p8");
    // p4 vs p5
    expect(slots[2].playerId).toBe("p4");
    expect(slots[3].playerId).toBe("p5");
  });
});

// ─── Round Pairing Generation ───────────────────────────

describe("generateKoRoundPairings", () => {
  it("generates single-game pairings", () => {
    const slots = generateBracketFromPlayerIds(["p1", "p2", "p3", "p4"]);
    const round = generateKoRoundPairings(slots, 1);
    expect(round.matches).toHaveLength(2);
    expect(round.matches[0].whitePlayerId).toBe("p1");
    expect(round.matches[0].blackPlayerId).toBe("p4");
    expect(round.matches[0].matchNumber).toBe(1);
    expect(round.matches[0].slotNumber).toBe(1);
    expect(round.matches[1].whitePlayerId).toBe("p2");
    expect(round.matches[1].blackPlayerId).toBe("p3");
    expect(round.matches[1].slotNumber).toBe(2);
  });

  it("generates multi-game pairings with alternating colors", () => {
    const slots = generateBracketFromPlayerIds(["p1", "p2"]);
    const round = generateKoRoundPairings(slots, 2);
    expect(round.matches).toHaveLength(2);
    // Game 1: p1 white, p2 black
    expect(round.matches[0].whitePlayerId).toBe("p1");
    expect(round.matches[0].blackPlayerId).toBe("p2");
    expect(round.matches[0].matchNumber).toBe(1);
    // Game 2: p2 white, p1 black (alternated)
    expect(round.matches[1].whitePlayerId).toBe("p2");
    expect(round.matches[1].blackPlayerId).toBe("p1");
    expect(round.matches[1].matchNumber).toBe(2);
  });

  it("generates correct board numbers across matches", () => {
    const slots = generateBracketFromPlayerIds(["p1", "p2", "p3", "p4"]);
    const round = generateKoRoundPairings(slots, 2);
    expect(round.matches).toHaveLength(4);
    expect(round.matches.map((m) => m.boardNumber)).toEqual([1, 2, 3, 4]);
  });

  it("handles bye slots (null black player)", () => {
    const slots = generateBracketFromPlayerIds(["p1", "p2", "p3"]);
    const round = generateKoRoundPairings(slots, 1);
    // p1 has bye (null opponent), p2 vs p3
    const byeMatch = round.matches.find((m) => m.blackPlayerId === null);
    expect(byeMatch).toBeDefined();
    expect(byeMatch!.whitePlayerId).toBe("p1");
    const playMatch = round.matches.find((m) => m.blackPlayerId !== null);
    expect(playMatch).toBeDefined();
    expect(playMatch!.whitePlayerId).toBe("p2");
    expect(playMatch!.blackPlayerId).toBe("p3");
    // Bye (pair 1) and playable match (pair 2) stay in the shared
    // pair-index slot namespace — no koBracketSlot collision (commit b333bab).
    expect(byeMatch!.slotNumber).toBe(1);
    expect(playMatch!.slotNumber).toBe(2);
  });
});

// ─── Bye Resolution ─────────────────────────────────────

describe("resolveByes", () => {
  it("resolves bracket with no byes", () => {
    const slots = generateBracketFromPlayerIds(["p1", "p2", "p3", "p4"]);
    const { playableSlots, byeAdvancers, nextRoundTemplate } = resolveByes(slots);
    expect(playableSlots).toHaveLength(4);
    expect(byeAdvancers).toHaveLength(0);
    expect(nextRoundTemplate).toHaveLength(2);
    expect(nextRoundTemplate.every((s) => s === null)).toBe(true);
  });

  it("resolves bracket with byes", () => {
    const slots = generateBracketFromPlayerIds(["p1", "p2", "p3"]);
    const { playableSlots, byeAdvancers, nextRoundTemplate } = resolveByes(slots);
    // p1 has bye, p2 vs p3 play
    expect(byeAdvancers).toHaveLength(1);
    expect(byeAdvancers[0].playerId).toBe("p1");
    expect(playableSlots).toHaveLength(2);
    expect(nextRoundTemplate).toHaveLength(2);
    // First slot is bye advancer, second is pending match
    expect(nextRoundTemplate[0]!.playerId).toBe("p1");
    expect(nextRoundTemplate[1]).toBeNull();
  });

  it("resolves 6-player bracket with 2 byes", () => {
    const slots = generateBracketFromPlayerIds(["p1", "p2", "p3", "p4", "p5", "p6"]);
    const { playableSlots, byeAdvancers, nextRoundTemplate } = resolveByes(slots);
    expect(byeAdvancers).toHaveLength(2);
    expect(playableSlots).toHaveLength(4);
    expect(nextRoundTemplate).toHaveLength(4);
  });
});

describe("buildNextRoundSlots", () => {
  it("fills null positions with winners", () => {
    const slots = generateBracketFromPlayerIds(["p1", "p2", "p3"]);
    const { nextRoundTemplate } = resolveByes(slots);
    // p1 is bye advancer at position 0, position 1 is null (pending match)
    const nextSlots = buildNextRoundSlots(nextRoundTemplate, ["p3"]);
    expect(nextSlots).toHaveLength(2);
    expect(nextSlots[0].playerId).toBe("p1"); // bye advancer
    expect(nextSlots[1].playerId).toBe("p3"); // match winner
  });

  it("handles template with all null positions", () => {
    const template = [null, null];
    const nextSlots = buildNextRoundSlots(template, ["w1", "w2"]);
    expect(nextSlots).toHaveLength(2);
    expect(nextSlots[0].playerId).toBe("w1");
    expect(nextSlots[1].playerId).toBe("w2");
  });
});
