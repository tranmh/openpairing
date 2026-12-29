import { describe, it, expect } from "vitest";
import {
  generateBracketFromPlayerIds,
  generateKoRoundPairings,
  resolveByes,
  buildNextRoundSlots,
  standardBracketSeeding,
  nearestPowerOf2,
  nextPowerOf2,
} from "../bracket";
import { advancePlayers, createThirdPlaceSlots } from "../advancement";
import { seedPlayers } from "../seeding";
import { calculateKoRanking, getKoRoundLabel } from "../ranking";
import type { KoMatchResult, KoRoundResultInput, KoStandalonePlayer } from "../types";

// ─── Full Tournament Flows ──────────────────────────────

describe("full 4-player single elimination flow", () => {
  const playerIds = ["p1", "p2", "p3", "p4"];

  it("completes a full tournament: bracket → round 1 → final → ranking", () => {
    // Round 1: generate bracket
    const slots = generateBracketFromPlayerIds(playerIds);
    expect(slots).toHaveLength(4);

    const { playableSlots, byeAdvancers } = resolveByes(slots);
    expect(byeAdvancers).toHaveLength(0);
    expect(playableSlots).toHaveLength(4);

    const round1 = generateKoRoundPairings(playableSlots, 1);
    expect(round1.matches).toHaveLength(2);

    // Round 1 results: p1 beats p4, p3 beats p2
    const round1Results: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p1", playerBId: "p4", playerAScore: 1, playerBScore: 0 },
      { slotNumber: 2, playerAId: "p2", playerBId: "p3", playerAScore: 0, playerBScore: 1 },
    ];
    const { winners, losers, nextSlots } = advancePlayers(round1Results);
    expect(winners).toEqual(["p1", "p3"]);
    expect(losers).toEqual(["p4", "p2"]);
    expect(nextSlots).toHaveLength(2);

    // Final: p1 vs p3
    const finalRound = generateKoRoundPairings(nextSlots, 1);
    expect(finalRound.matches).toHaveLength(1);
    expect(finalRound.matches[0].whitePlayerId).toBe("p1");
    expect(finalRound.matches[0].blackPlayerId).toBe("p3");

    // Final result: p1 wins
    const finalResults: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p1", playerBId: "p3", playerAScore: 1, playerBScore: 0 },
    ];
    const finalAdvance = advancePlayers(finalResults);
    expect(finalAdvance.winners).toEqual(["p1"]);

    // Ranking
    const roundResults: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["p4", "p2"] },
      { roundIndex: 1, losers: ["p3"] },
    ];
    const ranking = calculateKoRanking(roundResults, "p1");
    expect(ranking).toEqual([
      { playerId: "p1", rank: 1 },
      { playerId: "p3", rank: 2 },
      { playerId: "p4", rank: 3 },
      { playerId: "p2", rank: 3 },
    ]);
  });
});

describe("full 6-player tournament with byes", () => {
  const playerIds = ["p1", "p2", "p3", "p4", "p5", "p6"];

  it("correctly handles byes and advances through all rounds", () => {
    // Generate bracket: 8-slot bracket with 2 byes
    const slots = generateBracketFromPlayerIds(playerIds);
    expect(slots).toHaveLength(8);

    const { playableSlots, byeAdvancers, nextRoundTemplate } = resolveByes(slots);
    expect(byeAdvancers).toHaveLength(2); // p1 and p2 get byes
    expect(playableSlots).toHaveLength(4); // 2 actual matches
    expect(nextRoundTemplate).toHaveLength(4);

    // Round 1: only 2 matches (p4 vs p5, p3 vs p6)
    const round1 = generateKoRoundPairings(playableSlots, 1);
    expect(round1.matches).toHaveLength(2);

    // Round 1 results
    const round1Results: KoMatchResult[] = [
      { slotNumber: 1, playerAId: round1.matches[0].whitePlayerId, playerBId: round1.matches[0].blackPlayerId!, playerAScore: 1, playerBScore: 0 },
      { slotNumber: 2, playerAId: round1.matches[1].whitePlayerId, playerBId: round1.matches[1].blackPlayerId!, playerAScore: 0, playerBScore: 1 },
    ];
    const { winners: matchWinners } = advancePlayers(round1Results);

    // Build next round merging bye advancers with match winners
    const round2Slots = buildNextRoundSlots(nextRoundTemplate, matchWinners);
    expect(round2Slots).toHaveLength(4); // 2 bye advancers + 2 match winners

    // All 4 slots should have players (no nulls)
    for (const slot of round2Slots) {
      expect(slot.playerId).not.toBeNull();
    }

    // Round 2: 2 semi-final matches
    const round2 = generateKoRoundPairings(round2Slots, 1);
    expect(round2.matches).toHaveLength(2);
  });
});

describe("full 3-player tournament with bye", () => {
  it("handles 3 players: 1 bye + 1 match → final", () => {
    const slots = generateBracketFromPlayerIds(["p1", "p2", "p3"]);
    const { playableSlots, byeAdvancers, nextRoundTemplate } = resolveByes(slots);

    expect(byeAdvancers).toHaveLength(1);
    expect(byeAdvancers[0].playerId).toBe("p1");
    expect(playableSlots).toHaveLength(2);

    const round1 = generateKoRoundPairings(playableSlots, 1);
    expect(round1.matches).toHaveLength(1);

    // p3 wins
    const results: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p2", playerBId: "p3", playerAScore: 0, playerBScore: 1 },
    ];
    const { winners } = advancePlayers(results);
    const finalSlots = buildNextRoundSlots(nextRoundTemplate, winners);

    expect(finalSlots).toHaveLength(2);
    expect(finalSlots[0].playerId).toBe("p1"); // bye advancer
    expect(finalSlots[1].playerId).toBe("p3"); // match winner
  });
});

describe("2-player tournament", () => {
  it("generates single final match", () => {
    const slots = generateBracketFromPlayerIds(["p1", "p2"]);
    expect(slots).toHaveLength(2);

    const { playableSlots, byeAdvancers } = resolveByes(slots);
    expect(byeAdvancers).toHaveLength(0);
    expect(playableSlots).toHaveLength(2);

    const round = generateKoRoundPairings(playableSlots, 1);
    expect(round.matches).toHaveLength(1);
    expect(round.matches[0].whitePlayerId).toBe("p1");
    expect(round.matches[0].blackPlayerId).toBe("p2");
  });
});

describe("1-player tournament", () => {
  it("generates single bye bracket", () => {
    const pairs = standardBracketSeeding(1);
    expect(pairs).toEqual([[0, null]]);

    const slots = generateBracketFromPlayerIds(["p1"]);
    expect(slots).toHaveLength(2);
    expect(slots[0].playerId).toBe("p1");
    expect(slots[1].playerId).toBeNull();

    const { playableSlots, byeAdvancers } = resolveByes(slots);
    expect(byeAdvancers).toHaveLength(1);
    expect(byeAdvancers[0].playerId).toBe("p1");
    expect(playableSlots).toHaveLength(0);
  });
});

// ─── Multi-game Match Edge Cases ────────────────────────

describe("multi-game match scoring", () => {
  it("handles 4-game match with decisive result", () => {
    const slots = generateBracketFromPlayerIds(["p1", "p2"]);
    const round = generateKoRoundPairings(slots, 4);
    expect(round.matches).toHaveLength(4);

    // All 4 games use same slot number
    expect(round.matches.every((m) => m.slotNumber === 1)).toBe(true);
    // Match numbers are 1, 2, 3, 4
    expect(round.matches.map((m) => m.matchNumber)).toEqual([1, 2, 3, 4]);

    // Colors alternate: game 1 p1 white, game 2 p2 white, game 3 p1 white, game 4 p2 white
    expect(round.matches[0].whitePlayerId).toBe("p1");
    expect(round.matches[1].whitePlayerId).toBe("p2");
    expect(round.matches[2].whitePlayerId).toBe("p1");
    expect(round.matches[3].whitePlayerId).toBe("p2");
  });

  it("aggregate scoring: 1.5 vs 0.5 in 2-game match", () => {
    const results: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p1", playerBId: "p2", playerAScore: 1.5, playerBScore: 0.5 },
    ];
    const { winners } = advancePlayers(results);
    expect(winners).toEqual(["p1"]);
  });

  it("tie in multi-game match: surfaced in tiedMatches, no auto-winner", () => {
    const results: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p1", playerBId: "p2", playerAScore: 1, playerBScore: 1 },
    ];
    const { winners, losers, tiedMatches } = advancePlayers(results);
    expect(winners).toEqual([]);
    expect(losers).toEqual([]);
    expect(tiedMatches).toHaveLength(1);
  });
});

// ─── Seeding Edge Cases ─────────────────────────────────

describe("seeding edge cases", () => {
  it("seedByRating with all equal ratings preserves order", () => {
    const players: KoStandalonePlayer[] = [
      { playerId: "a", rating: 1500, seed: 1 },
      { playerId: "b", rating: 1500, seed: 2 },
      { playerId: "c", rating: 1500, seed: 3 },
    ];
    const seeded = seedPlayers(players, "BY_RATING");
    expect(seeded.map((p) => p.playerId)).toEqual(["a", "b", "c"]);
  });

  it("seedByRating with 1 player", () => {
    const players: KoStandalonePlayer[] = [{ playerId: "a", rating: 1500, seed: 1 }];
    const seeded = seedPlayers(players, "BY_RATING");
    expect(seeded).toHaveLength(1);
    expect(seeded[0].playerId).toBe("a");
  });

  it("seedManual preserves exact order", () => {
    const players: KoStandalonePlayer[] = [
      { playerId: "c", rating: 1200, seed: 3 },
      { playerId: "a", rating: 2000, seed: 1 },
      { playerId: "b", rating: 1500, seed: 2 },
    ];
    const seeded = seedPlayers(players, "MANUAL");
    expect(seeded.map((p) => p.playerId)).toEqual(["c", "a", "b"]);
  });
});

// ─── Ranking Edge Cases ─────────────────────────────────

describe("ranking edge cases", () => {
  it("empty round results with no winner", () => {
    const ranking = calculateKoRanking([], null);
    expect(ranking).toEqual([]);
  });

  it("empty round results with winner only", () => {
    const ranking = calculateKoRanking([], "p1");
    expect(ranking).toEqual([{ playerId: "p1", rank: 1 }]);
  });

  it("single round (2-player tournament)", () => {
    const roundResults: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["p2"] },
    ];
    const ranking = calculateKoRanking(roundResults, "p1");
    expect(ranking).toEqual([
      { playerId: "p1", rank: 1 },
      { playerId: "p2", rank: 2 },
    ]);
  });

  it("round with no losers (shouldn't happen but should be safe)", () => {
    const roundResults: KoRoundResultInput[] = [
      { roundIndex: 0, losers: [] },
      { roundIndex: 1, losers: ["p2"] },
    ];
    const ranking = calculateKoRanking(roundResults, "p1");
    expect(ranking).toEqual([
      { playerId: "p1", rank: 1 },
      { playerId: "p2", rank: 2 },
    ]);
  });
});

// ─── Round Labels ───────────────────────────────────────

describe("round label edge cases", () => {
  const idTranslator = (key: string, params?: Record<string, unknown>): string => {
    if (params && Object.keys(params).length > 0) {
      return `${key}:${JSON.stringify(params)}`;
    }
    return key;
  };

  it("single round tournament = Final", () => {
    expect(getKoRoundLabel(0, 1, idTranslator)).toBe("roundLabel.final");
  });

  it("2-round tournament", () => {
    expect(getKoRoundLabel(0, 2, idTranslator)).toBe("roundLabel.semiFinal");
    expect(getKoRoundLabel(1, 2, idTranslator)).toBe("roundLabel.final");
  });

  it("5-round tournament (32 players)", () => {
    expect(getKoRoundLabel(0, 5, idTranslator)).toBe('roundLabel.roundOf:{"n":32}');
    expect(getKoRoundLabel(1, 5, idTranslator)).toBe('roundLabel.roundOf:{"n":16}');
    expect(getKoRoundLabel(2, 5, idTranslator)).toBe("roundLabel.quarterFinal");
    expect(getKoRoundLabel(3, 5, idTranslator)).toBe("roundLabel.semiFinal");
    expect(getKoRoundLabel(4, 5, idTranslator)).toBe("roundLabel.final");
  });
});

// ─── Third Place Match ──────────────────────────────────

describe("third place match integration", () => {
  it("creates valid slots from semi-final losers", () => {
    const slots = createThirdPlaceSlots("sf-loser-1", "sf-loser-2");
    const round = generateKoRoundPairings(slots, 1);
    expect(round.matches).toHaveLength(1);
    expect(round.matches[0].whitePlayerId).toBe("sf-loser-1");
    expect(round.matches[0].blackPlayerId).toBe("sf-loser-2");
  });

  it("works with multi-game matches", () => {
    const slots = createThirdPlaceSlots("a", "b");
    const round = generateKoRoundPairings(slots, 2);
    expect(round.matches).toHaveLength(2);
    // Game 1: a white, game 2: b white
    expect(round.matches[0].whitePlayerId).toBe("a");
    expect(round.matches[1].whitePlayerId).toBe("b");
  });
});

// ─── Large Bracket Tests ────────────────────────────────

describe("16-player bracket", () => {
  const ids = Array.from({ length: 16 }, (_, i) => `p${i + 1}`);

  it("generates correct bracket size", () => {
    const slots = generateBracketFromPlayerIds(ids);
    expect(slots).toHaveLength(16);
  });

  it("has no byes for power-of-2 count", () => {
    const slots = generateBracketFromPlayerIds(ids);
    const { byeAdvancers, playableSlots } = resolveByes(slots);
    expect(byeAdvancers).toHaveLength(0);
    expect(playableSlots).toHaveLength(16);
  });

  it("generates correct number of matches per round", () => {
    const slots = generateBracketFromPlayerIds(ids);
    const round1 = generateKoRoundPairings(slots, 1);
    expect(round1.matches).toHaveLength(8);
  });

  it("top seed faces bottom seed in first match", () => {
    const slots = generateBracketFromPlayerIds(ids);
    expect(slots[0].playerId).toBe("p1");
    expect(slots[1].playerId).toBe("p16");
  });
});

describe("15-player bracket", () => {
  const ids = Array.from({ length: 15 }, (_, i) => `p${i + 1}`);

  it("top seed gets bye", () => {
    const slots = generateBracketFromPlayerIds(ids);
    const { byeAdvancers } = resolveByes(slots);
    expect(byeAdvancers).toHaveLength(1);
    expect(byeAdvancers[0].playerId).toBe("p1");
  });

  it("generates 7 playable matches", () => {
    const slots = generateBracketFromPlayerIds(ids);
    const { playableSlots } = resolveByes(slots);
    const round1 = generateKoRoundPairings(playableSlots, 1);
    expect(round1.matches).toHaveLength(7);
  });
});

// ─── Bracket Math Helpers ───────────────────────────────

describe("power of 2 helpers", () => {
  it("nearestPowerOf2 for exact powers", () => {
    for (const n of [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024]) {
      expect(nearestPowerOf2(n)).toBe(n);
    }
  });

  it("nextPowerOf2 for exact powers", () => {
    for (const n of [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024]) {
      expect(nextPowerOf2(n)).toBe(n);
    }
  });

  it("nearestPowerOf2 boundary cases", () => {
    expect(nearestPowerOf2(1023)).toBe(512);
    expect(nearestPowerOf2(1025)).toBe(1024);
  });

  it("nextPowerOf2 boundary cases", () => {
    expect(nextPowerOf2(1023)).toBe(1024);
    expect(nextPowerOf2(1025)).toBe(2048);
  });
});

// ─── advancePlayers with 0 results ──────────────────────

describe("advancePlayers edge cases", () => {
  it("handles empty results array", () => {
    const result = advancePlayers([]);
    expect(result.winners).toEqual([]);
    expect(result.losers).toEqual([]);
    expect(result.nextSlots).toEqual([]);
  });

  it("handles score of 0 vs 0 (tie) — surfaces tied match, no auto-winner", () => {
    const results: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p1", playerBId: "p2", playerAScore: 0, playerBScore: 0 },
    ];
    const { winners, losers, tiedMatches } = advancePlayers(results);
    expect(winners).toEqual([]);
    expect(losers).toEqual([]);
    expect(tiedMatches).toHaveLength(1);
    expect(tiedMatches[0].slotNumber).toBe(1);
  });

  it("handles fractional scores", () => {
    const results: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p1", playerBId: "p2", playerAScore: 2.5, playerBScore: 1.5 },
    ];
    const { winners } = advancePlayers(results);
    expect(winners).toEqual(["p1"]);
  });
});

// ─── Ranking with Byes ──────────────────────────────────

describe("ranking for tournament with byes (6 players)", () => {
  // 6 players: p1,p2 get byes. Round 1: p4 vs p5, p3 vs p6.
  // Round 2 (semi): p1 vs p4-winner, p2 vs p3-winner.
  // Round 3 (final): semi-winners.
  // Losers from round 1 should rank lower than losers from round 2.

  it("correctly ranks players across bye and played rounds", () => {
    const roundResults: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["p5", "p6"] },   // lost in QF
      { roundIndex: 1, losers: ["p4", "p3"] },   // lost in SF
      { roundIndex: 2, losers: ["p2"] },          // lost in Final
    ];
    const ranking = calculateKoRanking(roundResults, "p1");

    expect(ranking.find((r) => r.playerId === "p1")?.rank).toBe(1);
    expect(ranking.find((r) => r.playerId === "p2")?.rank).toBe(2);
    // Semi-final losers: rank 3
    expect(ranking.find((r) => r.playerId === "p4")?.rank).toBe(3);
    expect(ranking.find((r) => r.playerId === "p3")?.rank).toBe(3);
    // QF losers: rank 5
    expect(ranking.find((r) => r.playerId === "p5")?.rank).toBe(5);
    expect(ranking.find((r) => r.playerId === "p6")?.rank).toBe(5);
  });
});
