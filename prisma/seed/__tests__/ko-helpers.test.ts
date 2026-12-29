import { describe, it, expect } from "vitest";
import {
  pickKoMatchResults,
  aggregateKoScore,
} from "../helpers";
import {
  generateBracketFromPlayerIds,
  generateKoRoundPairings,
  resolveByes,
  buildNextRoundSlots,
} from "../../../src/lib/knockout/bracket";
import type { KoBracketSlot, KoMatchResult } from "../../../src/lib/knockout/types";

// ─── pickKoMatchResults ──────────────────────────────────────

describe("pickKoMatchResults", () => {
  it("is deterministic — same seed and gamesPerMatch always returns same results", () => {
    const r1 = pickKoMatchResults(42, 2);
    const r2 = pickKoMatchResults(42, 2);
    expect(r1).toEqual(r2);
  });

  it("returns correct number of results for gamesPerMatch", () => {
    expect(pickKoMatchResults(0, 1)).toHaveLength(1);
    expect(pickKoMatchResults(0, 2)).toHaveLength(2);
    expect(pickKoMatchResults(0, 4)).toHaveLength(4);
    expect(pickKoMatchResults(0, 6)).toHaveLength(6);
  });

  it("returns only valid decisive GameResult values (no forfeits or byes)", () => {
    const validResults = new Set(["WHITE_WIN", "BLACK_WIN", "DRAW"]);
    for (let seed = 0; seed < 500; seed++) {
      for (const gpm of [1, 2, 4]) {
        const results = pickKoMatchResults(seed, gpm);
        for (const r of results) {
          expect(validResults, `Invalid result "${r}" for seed=${seed} gpm=${gpm}`).toContain(r);
        }
      }
    }
  });

  it("different seeds produce different results", () => {
    const resultSets = new Set<string>();
    for (let seed = 0; seed < 100; seed++) {
      resultSets.add(JSON.stringify(pickKoMatchResults(seed, 2)));
    }
    expect(resultSets.size).toBeGreaterThan(1);
  });

  it("handles gamesPerMatch = 0 gracefully", () => {
    expect(pickKoMatchResults(0, 0)).toEqual([]);
  });

  it("produces a reasonable distribution across seeds", () => {
    const counts: Record<string, number> = { WHITE_WIN: 0, BLACK_WIN: 0, DRAW: 0 };
    for (let seed = 0; seed < 1000; seed++) {
      for (const r of pickKoMatchResults(seed, 1)) {
        counts[r]++;
      }
    }
    // All result types should appear
    expect(counts.WHITE_WIN).toBeGreaterThan(100);
    expect(counts.BLACK_WIN).toBeGreaterThan(100);
    expect(counts.DRAW).toBeGreaterThan(100);
  });

  it("does not always produce ties for even gamesPerMatch", () => {
    let decisiveCount = 0;
    for (let seed = 0; seed < 200; seed++) {
      const results = pickKoMatchResults(seed, 2);
      const score = aggregateKoScore(results);
      if (score.white !== score.black) {
        decisiveCount++;
      }
    }
    // Should have a mix of ties and decisive results
    expect(decisiveCount).toBeGreaterThan(50);
  });
});

// ─── aggregateKoScore ────────────────────────────────────────

describe("aggregateKoScore", () => {
  it("WHITE_WIN scores 1-0", () => {
    expect(aggregateKoScore(["WHITE_WIN"])).toEqual({ white: 1, black: 0 });
  });

  it("BLACK_WIN scores 0-1", () => {
    expect(aggregateKoScore(["BLACK_WIN"])).toEqual({ white: 0, black: 1 });
  });

  it("DRAW scores 0.5-0.5", () => {
    expect(aggregateKoScore(["DRAW"])).toEqual({ white: 0.5, black: 0.5 });
  });

  it("aggregates multi-game match correctly", () => {
    expect(aggregateKoScore(["WHITE_WIN", "DRAW"])).toEqual({ white: 1.5, black: 0.5 });
    expect(aggregateKoScore(["BLACK_WIN", "BLACK_WIN"])).toEqual({ white: 0, black: 2 });
    expect(aggregateKoScore(["WHITE_WIN", "BLACK_WIN"])).toEqual({ white: 1, black: 1 });
  });

  it("handles empty results", () => {
    expect(aggregateKoScore([])).toEqual({ white: 0, black: 0 });
  });

  it("handles forfeit results", () => {
    expect(aggregateKoScore(["WHITE_WIN_FORFEIT"])).toEqual({ white: 1, black: 0 });
    expect(aggregateKoScore(["BLACK_WIN_FORFEIT"])).toEqual({ white: 0, black: 1 });
  });

  it("NOT_PLAYED scores 0-0", () => {
    expect(aggregateKoScore(["NOT_PLAYED"])).toEqual({ white: 0, black: 0 });
  });
});

// ─── KO bracket round count ─────────────────────────────────

describe("KO round count calculation", () => {
  function calcTotalKoRounds(playerCount: number): number {
    let totalKoRounds = 0;
    let p2 = 1;
    while (p2 < playerCount) { p2 *= 2; totalKoRounds++; }
    return totalKoRounds;
  }

  it("power of 2 player counts", () => {
    expect(calcTotalKoRounds(2)).toBe(1);   // 1 round: final
    expect(calcTotalKoRounds(4)).toBe(2);   // semi + final
    expect(calcTotalKoRounds(8)).toBe(3);   // QF + SF + F
    expect(calcTotalKoRounds(16)).toBe(4);
    expect(calcTotalKoRounds(32)).toBe(5);
  });

  it("non-power of 2 player counts (byes needed)", () => {
    expect(calcTotalKoRounds(3)).toBe(2);   // first round has 1 bye, then final
    expect(calcTotalKoRounds(5)).toBe(3);   // 5 → bracket of 8
    expect(calcTotalKoRounds(6)).toBe(3);   // 6 → bracket of 8
    expect(calcTotalKoRounds(7)).toBe(3);
    expect(calcTotalKoRounds(10)).toBe(4);  // 10 → bracket of 16
  });

  it("1 player = 0 rounds (no matches needed)", () => {
    expect(calcTotalKoRounds(1)).toBe(0);
  });
});

// ─── Full KO bracket simulation (mirrors createKnockoutRounds logic) ──

describe("KO bracket simulation (no DB)", () => {
  /**
   * Simulates the core logic of createKnockoutRounds without Prisma.
   * Returns round-by-round data for assertion.
   */
  function simulateKoBracket(
    playerCount: number,
    completedRounds: number,
    gamesPerMatch: number = 1
  ) {
    const playerIds = Array.from({ length: playerCount }, (_, i) => `P${i}`);
    let currentSlots: KoBracketSlot[] = generateBracketFromPlayerIds(playerIds);

    let totalKoRounds = 0;
    let p2 = 1;
    while (p2 < playerCount) { p2 *= 2; totalKoRounds++; }

    const rounds: {
      roundIndex: number;
      matchCount: number;
      byeCount: number;
      isCompleted: boolean;
      winners: string[];
      losers: string[];
    }[] = [];

    for (let r = 0; r <= Math.min(totalKoRounds - 1, completedRounds); r++) {
      const isCompleted = r < completedRounds;

      const { playableSlots, byeAdvancers, nextRoundTemplate } = resolveByes(currentSlots);
      const koRound = generateKoRoundPairings(playableSlots, gamesPerMatch);

      // Group matches by slot
      const matchesBySlot = new Map<number, typeof koRound.matches>();
      for (const m of koRound.matches) {
        const existing = matchesBySlot.get(m.slotNumber) ?? [];
        existing.push(m);
        matchesBySlot.set(m.slotNumber, existing);
      }

      const matchResultsForAdvance: KoMatchResult[] = [];
      if (isCompleted) {
        for (const [slotNumber, matches] of matchesBySlot) {
          const gameResults = pickKoMatchResults(r * 100 + slotNumber, gamesPerMatch);
          const score = aggregateKoScore(gameResults);
          if (matches[0].blackPlayerId) {
            matchResultsForAdvance.push({
              slotNumber,
              playerAId: matches[0].whitePlayerId,
              playerBId: matches[0].blackPlayerId,
              playerAScore: score.white,
              playerBScore: score.black,
            });
          }
        }
      }

      const winners: string[] = [];
      const losers: string[] = [];

      if (isCompleted && matchResultsForAdvance.length > 0) {
        // Mirror createKnockoutRounds (commit 0da07ee): pick a decisive
        // winner for every match — playerB on a tie — so the simulator
        // never loses players to tied-match limbo. Without this, a single
        // drawn 1-game match leaves two players unaccounted for in
        // subsequent rounds (the failing 5 tests in the documented baseline).
        for (const r of matchResultsForAdvance) {
          if (r.playerAScore > r.playerBScore) {
            winners.push(r.playerAId);
            losers.push(r.playerBId);
          } else {
            winners.push(r.playerBId);
            losers.push(r.playerAId);
          }
        }
        currentSlots = buildNextRoundSlots(nextRoundTemplate, winners);
      }

      rounds.push({
        roundIndex: r,
        matchCount: matchesBySlot.size,
        byeCount: byeAdvancers.length,
        isCompleted,
        winners,
        losers,
      });
    }

    return { rounds, totalKoRounds };
  }

  it("8 players, all rounds completed: 3 rounds (QF, SF, F)", () => {
    const { rounds, totalKoRounds } = simulateKoBracket(8, 3);
    expect(totalKoRounds).toBe(3);
    expect(rounds).toHaveLength(3);
    // Round 1: 4 matches, 0 byes
    expect(rounds[0].matchCount).toBe(4);
    expect(rounds[0].byeCount).toBe(0);
    expect(rounds[0].winners).toHaveLength(4);
    // Round 2: 2 matches
    expect(rounds[1].matchCount).toBe(2);
    expect(rounds[1].winners).toHaveLength(2);
    // Round 3: 1 match (final)
    expect(rounds[2].matchCount).toBe(1);
    expect(rounds[2].winners).toHaveLength(1);
  });

  it("16 players, all rounds completed: 4 rounds", () => {
    const { rounds, totalKoRounds } = simulateKoBracket(16, 4);
    expect(totalKoRounds).toBe(4);
    expect(rounds).toHaveLength(4);
    expect(rounds[0].matchCount).toBe(8);
    expect(rounds[1].matchCount).toBe(4);
    expect(rounds[2].matchCount).toBe(2);
    expect(rounds[3].matchCount).toBe(1);
  });

  it("6 players with byes: R1 has 2 byes + 2 matches, then normal progression", () => {
    const { rounds, totalKoRounds } = simulateKoBracket(6, 3);
    expect(totalKoRounds).toBe(3);
    // Round 1: 6 players in bracket of 8 → 2 byes, 2 actual matches
    expect(rounds[0].matchCount).toBe(2);
    expect(rounds[0].byeCount).toBe(2);
    expect(rounds[0].winners).toHaveLength(2);
    // Round 2: 4 players (2 bye advancers + 2 match winners) → 2 matches
    expect(rounds[1].matchCount).toBe(2);
    expect(rounds[1].byeCount).toBe(0);
    // Round 3: final
    expect(rounds[2].matchCount).toBe(1);
  });

  it("5 players with byes: bracket of 8, 3 byes in R1", () => {
    const { rounds } = simulateKoBracket(5, 3);
    // Round 1: 5 in bracket of 8 → 3 byes, 1 actual match
    expect(rounds[0].byeCount).toBe(3);
    expect(rounds[0].matchCount).toBe(1);
    // Round 2: 4 players (3 bye + 1 winner) → 2 matches
    expect(rounds[1].matchCount).toBe(2);
  });

  it("3 players: 1 bye, 1 match in R1, then final", () => {
    const { rounds, totalKoRounds } = simulateKoBracket(3, 2);
    expect(totalKoRounds).toBe(2);
    expect(rounds[0].byeCount).toBe(1);
    expect(rounds[0].matchCount).toBe(1);
    expect(rounds[1].matchCount).toBe(1);
  });

  it("2 players: 1 round (final only)", () => {
    const { rounds, totalKoRounds } = simulateKoBracket(2, 1);
    expect(totalKoRounds).toBe(1);
    expect(rounds).toHaveLength(1);
    expect(rounds[0].matchCount).toBe(1);
    expect(rounds[0].winners).toHaveLength(1);
  });

  it("partial completion: only completed rounds advance, current round is not-completed", () => {
    const { rounds } = simulateKoBracket(8, 1); // 1 completed + 1 current
    expect(rounds).toHaveLength(2);
    expect(rounds[0].isCompleted).toBe(true);
    expect(rounds[0].winners).toHaveLength(4);
    expect(rounds[1].isCompleted).toBe(false);
    expect(rounds[1].winners).toHaveLength(0); // not advanced yet
  });

  it("no winners appear in losers", () => {
    const { rounds } = simulateKoBracket(8, 3);
    for (const round of rounds) {
      if (round.isCompleted) {
        const winnerSet = new Set(round.winners);
        for (const loser of round.losers) {
          expect(winnerSet.has(loser)).toBe(false);
        }
      }
    }
  });

  it("all players accounted for across rounds (no player lost or duplicated)", () => {
    const { rounds } = simulateKoBracket(8, 3);
    const allLosers: string[] = [];
    let lastWinners: string[] = [];
    for (const round of rounds) {
      if (round.isCompleted) {
        allLosers.push(...round.losers);
        lastWinners = round.winners;
      }
    }
    // 8 players total: 7 losers + 1 final winner
    expect(allLosers.length + lastWinners.length).toBe(8);
    const allPlayers = [...allLosers, ...lastWinners];
    expect(new Set(allPlayers).size).toBe(8);
  });

  it("multi-game match (2 games): generates correct number of pairings per match", () => {
    const playerIds = Array.from({ length: 4 }, (_, i) => `P${i}`);
    const slots = generateBracketFromPlayerIds(playerIds);
    const { playableSlots } = resolveByes(slots);
    const round = generateKoRoundPairings(playableSlots, 2);
    // 2 matches * 2 games each = 4 pairings
    expect(round.matches).toHaveLength(4);
    // Each match has games 1 and 2
    const slot1Games = round.matches.filter(m => m.slotNumber === 1);
    expect(slot1Games).toHaveLength(2);
    expect(slot1Games[0].matchNumber).toBe(1);
    expect(slot1Games[1].matchNumber).toBe(2);
  });
});
