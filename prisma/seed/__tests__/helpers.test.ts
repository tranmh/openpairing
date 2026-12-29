import { describe, it, expect } from "vitest";
import {
  pickResult,
  rotatePlayers,
  bergerSchedule,
  resultToScore,
  spForSeed,
} from "../helpers";
import { PLAYER_POOL, TEAM_NAMES } from "../players";

// ─── pickResult ─────────────────────────────────────────────

describe("pickResult", () => {
  it("is deterministic — same seed always returns same result", () => {
    const r1 = pickResult(42);
    const r2 = pickResult(42);
    expect(r1).toBe(r2);
  });

  it("different seeds can produce different results", () => {
    const results = new Set<string>();
    for (let i = 0; i < 200; i++) {
      results.add(pickResult(i));
    }
    expect(results.size).toBeGreaterThan(1);
  });

  it("returns only valid GameResult values", () => {
    const validResults = new Set([
      "WHITE_WIN",
      "BLACK_WIN",
      "DRAW",
      "WHITE_WIN_FORFEIT",
      "BLACK_WIN_FORFEIT",
      "DOUBLE_FORFEIT",
      "BYE",
      "HALF_POINT_BYE",
      "ZERO_POINT_BYE",
      "NOT_PLAYED",
    ]);
    for (let i = 0; i < 1000; i++) {
      expect(validResults).toContain(pickResult(i));
    }
  });

  it("produces a reasonable distribution across 10000 samples", () => {
    const counts: Record<string, number> = {};
    for (let i = 0; i < 10000; i++) {
      const r = pickResult(i);
      counts[r] = (counts[r] || 0) + 1;
    }
    // WHITE_WIN should be the most common (~40%)
    expect(counts["WHITE_WIN"]).toBeGreaterThan(2000);
    // DRAW should be significant (~30%)
    expect(counts["DRAW"]).toBeGreaterThan(1500);
    // BLACK_WIN should be present (~25%)
    expect(counts["BLACK_WIN"]).toBeGreaterThan(1000);
    // At least some forfeits
    expect(
      (counts["WHITE_WIN_FORFEIT"] || 0) + (counts["BLACK_WIN_FORFEIT"] || 0)
    ).toBeGreaterThan(0);
  });

  it("handles seed 0", () => {
    const result = pickResult(0);
    expect(typeof result).toBe("string");
  });

  it("handles large seeds", () => {
    const result = pickResult(Number.MAX_SAFE_INTEGER);
    expect(typeof result).toBe("string");
  });

  it("handles negative seeds", () => {
    const result = pickResult(-1);
    expect(typeof result).toBe("string");
  });
});

// ─── rotatePlayers ──────────────────────────────────────────

describe("rotatePlayers", () => {
  it("returns empty array for empty input", () => {
    expect(rotatePlayers([], 0)).toEqual([]);
    expect(rotatePlayers([], 5)).toEqual([]);
  });

  it("returns same single element regardless of rotation", () => {
    expect(rotatePlayers(["A"], 0)).toEqual(["A"]);
    expect(rotatePlayers(["A"], 3)).toEqual(["A"]);
  });

  it("keeps first element fixed", () => {
    const result = rotatePlayers(["A", "B", "C", "D"], 1);
    expect(result[0]).toBe("A");
  });

  it("rotation 0 returns a copy in original order", () => {
    const input = ["A", "B", "C", "D"];
    const result = rotatePlayers(input, 0);
    expect(result).toEqual(["A", "B", "C", "D"]);
    // Should be a copy, not same reference
    expect(result).not.toBe(input);
  });

  it("rotates the non-fixed elements", () => {
    // [A, B, C, D] with rotation 1: rest=[B,C,D], shift=1 → [C,D,B]
    expect(rotatePlayers(["A", "B", "C", "D"], 1)).toEqual([
      "A",
      "C",
      "D",
      "B",
    ]);
  });

  it("wraps rotation when exceeding array length", () => {
    const r1 = rotatePlayers(["A", "B", "C", "D"], 0);
    const r4 = rotatePlayers(["A", "B", "C", "D"], 3); // 3 % 3 = 0
    expect(r4).toEqual(r1);
  });

  it("with 2 elements, rotation has no visible effect", () => {
    // rest=[B], len=1, any shift % 1 = 0
    expect(rotatePlayers(["A", "B"], 0)).toEqual(["A", "B"]);
    expect(rotatePlayers(["A", "B"], 1)).toEqual(["A", "B"]);
    expect(rotatePlayers(["A", "B"], 99)).toEqual(["A", "B"]);
  });

  it("preserves all elements (no duplicates, no losses)", () => {
    const input = ["A", "B", "C", "D", "E"];
    for (let r = 0; r < 10; r++) {
      const result = rotatePlayers(input, r);
      expect(result.sort()).toEqual(["A", "B", "C", "D", "E"]);
    }
  });

  it("generates unique arrangements for 0..n-2 rotations", () => {
    const input = ["A", "B", "C", "D", "E"]; // rest has 4 elements
    const arrangements = new Set<string>();
    for (let r = 0; r < 4; r++) {
      arrangements.add(JSON.stringify(rotatePlayers(input, r)));
    }
    expect(arrangements.size).toBe(4);
  });
});

// ─── bergerSchedule ─────────────────────────────────────────

describe("bergerSchedule", () => {
  it("generates correct number of rounds for even player count", () => {
    expect(bergerSchedule(4)).toHaveLength(3); // n-1
    expect(bergerSchedule(6)).toHaveLength(5);
    expect(bergerSchedule(8)).toHaveLength(7);
  });

  it("generates correct number of rounds for odd player count", () => {
    expect(bergerSchedule(3)).toHaveLength(3); // n rounds (padded to 4, then n-1=3)
    expect(bergerSchedule(5)).toHaveLength(5);
    expect(bergerSchedule(7)).toHaveLength(7);
  });

  it("generates correct number of pairings per round for even count", () => {
    const schedule = bergerSchedule(6);
    for (const round of schedule) {
      expect(round).toHaveLength(3); // n/2
    }
  });

  it("generates correct pairings per round for odd count (includes bye)", () => {
    const schedule = bergerSchedule(5);
    for (const round of schedule) {
      // n/2 = 3 pairings (2 real + 1 bye)
      expect(round).toHaveLength(3);
    }
  });

  // CRITICAL: no player appears twice in a single round
  it("no player appears in multiple pairings within the same round (4 players)", () => {
    const schedule = bergerSchedule(4);
    for (const round of schedule) {
      const players = round.flatMap(([h, a]) =>
        a === -1 ? [h] : [h, a]
      );
      expect(new Set(players).size).toBe(players.length);
    }
  });

  it("no player appears in multiple pairings within the same round (6 players)", () => {
    const schedule = bergerSchedule(6);
    for (const round of schedule) {
      const players = round.flatMap(([h, a]) =>
        a === -1 ? [h] : [h, a]
      );
      expect(new Set(players).size).toBe(players.length);
    }
  });

  it("no player appears in multiple pairings within the same round (5 players)", () => {
    const schedule = bergerSchedule(5);
    for (const round of schedule) {
      const players = round.flatMap(([h, a]) =>
        a === -1 ? [h] : [h, a]
      );
      expect(new Set(players).size).toBe(players.length);
    }
  });

  it("no player appears in multiple pairings within the same round (3 players)", () => {
    const schedule = bergerSchedule(3);
    for (const round of schedule) {
      const players = round.flatMap(([h, a]) =>
        a === -1 ? [h] : [h, a]
      );
      expect(new Set(players).size).toBe(players.length);
    }
  });

  // Every pair of players meets exactly once
  it("every pair meets exactly once (4 players)", () => {
    assertEveryPairMeetsOnce(4);
  });

  it("every pair meets exactly once (6 players)", () => {
    assertEveryPairMeetsOnce(6);
  });

  it("every pair meets exactly once (8 players)", () => {
    assertEveryPairMeetsOnce(8);
  });

  it("every pair meets exactly once (10 players)", () => {
    assertEveryPairMeetsOnce(10);
  });

  it("every pair meets exactly once (3 players, odd)", () => {
    assertEveryPairMeetsOnce(3);
  });

  it("every pair meets exactly once (5 players, odd)", () => {
    assertEveryPairMeetsOnce(5);
  });

  it("every pair meets exactly once (7 players, odd)", () => {
    assertEveryPairMeetsOnce(7);
  });

  it("every pair meets exactly once (9 players, odd)", () => {
    assertEveryPairMeetsOnce(9);
  });

  // Bye handling
  it("each player gets exactly one bye per cycle with odd count", () => {
    for (const count of [3, 5, 7]) {
      const schedule = bergerSchedule(count);
      const byeCounts = new Map<number, number>();
      for (let i = 0; i < count; i++) byeCounts.set(i, 0);

      for (const round of schedule) {
        for (const [home, away] of round) {
          if (away === -1) {
            byeCounts.set(home, (byeCounts.get(home) || 0) + 1);
          }
        }
      }

      for (let i = 0; i < count; i++) {
        expect(byeCounts.get(i)).toBe(1);
      }
    }
  });

  it("no byes with even player count", () => {
    const schedule = bergerSchedule(6);
    for (const round of schedule) {
      for (const [, away] of round) {
        expect(away).not.toBe(-1);
      }
    }
  });

  // Minimum case: 2 players
  it("handles 2 players (1 round, 1 pairing)", () => {
    const schedule = bergerSchedule(2);
    expect(schedule).toHaveLength(1);
    expect(schedule[0]).toHaveLength(1);
    const [home, away] = schedule[0][0];
    expect(new Set([home, away])).toEqual(new Set([0, 1]));
  });

  // All players appear in every round
  it("all players appear in every round (even count)", () => {
    const count = 6;
    const schedule = bergerSchedule(count);
    for (const round of schedule) {
      const players = round.flatMap(([h, a]) =>
        a === -1 ? [h] : [h, a]
      );
      expect(new Set(players).size).toBe(count);
    }
  });

  it("all real players appear in every round (odd count, one has bye)", () => {
    const count = 5;
    const schedule = bergerSchedule(count);
    for (const round of schedule) {
      const players = round.flatMap(([h, a]) =>
        a === -1 ? [h] : [h, a]
      );
      expect(new Set(players).size).toBe(count);
    }
  });

  // Uses valid player indices only
  it("only uses valid player indices", () => {
    for (const count of [3, 4, 5, 6, 7, 8]) {
      const schedule = bergerSchedule(count);
      for (const round of schedule) {
        for (const [home, away] of round) {
          expect(home).toBeGreaterThanOrEqual(0);
          expect(home).toBeLessThan(count);
          if (away !== -1) {
            expect(away).toBeGreaterThanOrEqual(0);
            expect(away).toBeLessThan(count);
          }
        }
      }
    }
  });
});

// ─── resultToScore ──────────────────────────────────────────

describe("resultToScore", () => {
  it("WHITE_WIN scores 1", () => {
    expect(resultToScore("WHITE_WIN")).toBe(1);
  });

  it("WHITE_WIN_FORFEIT scores 1", () => {
    expect(resultToScore("WHITE_WIN_FORFEIT")).toBe(1);
  });

  it("BYE scores 1", () => {
    expect(resultToScore("BYE")).toBe(1);
  });

  it("DRAW scores 0.5", () => {
    expect(resultToScore("DRAW")).toBe(0.5);
  });

  it("HALF_POINT_BYE scores 0.5", () => {
    expect(resultToScore("HALF_POINT_BYE")).toBe(0.5);
  });

  it("BLACK_WIN scores 0", () => {
    expect(resultToScore("BLACK_WIN")).toBe(0);
  });

  it("BLACK_WIN_FORFEIT scores 0", () => {
    expect(resultToScore("BLACK_WIN_FORFEIT")).toBe(0);
  });

  it("NOT_PLAYED scores 0", () => {
    expect(resultToScore("NOT_PLAYED")).toBe(0);
  });

  it("DOUBLE_FORFEIT scores 0", () => {
    expect(resultToScore("DOUBLE_FORFEIT")).toBe(0);
  });

  it("ZERO_POINT_BYE scores 0", () => {
    expect(resultToScore("ZERO_POINT_BYE")).toBe(0);
  });
});

// ─── Swiss pairing via rotatePlayers ────────────────────────

describe("Swiss pairing generation (rotatePlayers-based)", () => {
  /**
   * Simulate the pairing logic from createSwissRounds to test it
   * without needing a database.
   */
  function simulateSwissPairings(
    playerIds: string[],
    numRounds: number
  ): { round: number; white: string; black: string | null }[] {
    const pairings: { round: number; white: string; black: string | null }[] =
      [];
    for (let r = 1; r <= numRounds; r++) {
      const rotated = rotatePlayers(playerIds, r - 1);
      const half = Math.floor(rotated.length / 2);
      const hasBye = rotated.length % 2 === 1;

      for (let i = 0; i < half; i++) {
        pairings.push({
          round: r,
          white: rotated[i],
          black: rotated[rotated.length - 1 - i],
        });
      }
      if (hasBye) {
        pairings.push({ round: r, white: rotated[half], black: null });
      }
    }
    return pairings;
  }

  it("no player plays themselves", () => {
    const ids = ["A", "B", "C", "D", "E", "F"];
    const pairings = simulateSwissPairings(ids, 5);
    for (const p of pairings) {
      if (p.black !== null) {
        expect(p.white).not.toBe(p.black);
      }
    }
  });

  it("no player appears twice in the same round (even count)", () => {
    const ids = ["A", "B", "C", "D", "E", "F"];
    const pairings = simulateSwissPairings(ids, 5);
    for (let r = 1; r <= 5; r++) {
      const roundPairings = pairings.filter((p) => p.round === r);
      const players = roundPairings.flatMap((p) =>
        p.black === null ? [p.white] : [p.white, p.black]
      );
      expect(new Set(players).size).toBe(players.length);
    }
  });

  it("no player appears twice in the same round (odd count)", () => {
    const ids = ["A", "B", "C", "D", "E"];
    const pairings = simulateSwissPairings(ids, 5);
    for (let r = 1; r <= 5; r++) {
      const roundPairings = pairings.filter((p) => p.round === r);
      const players = roundPairings.flatMap((p) =>
        p.black === null ? [p.white] : [p.white, p.black]
      );
      expect(new Set(players).size).toBe(players.length);
    }
  });

  it("no duplicate matchups within n-1 rounds (even count)", () => {
    const ids = ["A", "B", "C", "D", "E", "F"]; // 5 unique rounds possible
    const pairings = simulateSwissPairings(ids, 5);
    const matchups = new Set<string>();
    for (const p of pairings) {
      if (p.black === null) continue;
      const key = [p.white, p.black].sort().join("-");
      expect(matchups.has(key)).toBe(false);
      matchups.add(key);
    }
  });

  it("all players appear in every round (even count)", () => {
    const ids = ["A", "B", "C", "D", "E", "F"];
    const pairings = simulateSwissPairings(ids, 3);
    for (let r = 1; r <= 3; r++) {
      const roundPairings = pairings.filter((p) => p.round === r);
      const players = roundPairings.flatMap((p) =>
        p.black === null ? [p.white] : [p.white, p.black]
      );
      expect(new Set(players).size).toBe(ids.length);
    }
  });

  it("all players appear in every round (odd count, one gets bye)", () => {
    const ids = ["A", "B", "C", "D", "E"];
    const pairings = simulateSwissPairings(ids, 4);
    for (let r = 1; r <= 4; r++) {
      const roundPairings = pairings.filter((p) => p.round === r);
      const players = roundPairings.flatMap((p) =>
        p.black === null ? [p.white] : [p.white, p.black]
      );
      expect(new Set(players).size).toBe(ids.length);
    }
  });

  it("exactly one bye per round with odd player count", () => {
    const ids = ["A", "B", "C", "D", "E"];
    const pairings = simulateSwissPairings(ids, 4);
    for (let r = 1; r <= 4; r++) {
      const byes = pairings.filter(
        (p) => p.round === r && p.black === null
      );
      expect(byes).toHaveLength(1);
    }
  });

  it("no byes with even player count", () => {
    const ids = ["A", "B", "C", "D"];
    const pairings = simulateSwissPairings(ids, 3);
    const byes = pairings.filter((p) => p.black === null);
    expect(byes).toHaveLength(0);
  });

  it("handles 2 players", () => {
    const ids = ["A", "B"];
    const pairings = simulateSwissPairings(ids, 1);
    expect(pairings).toHaveLength(1);
    expect(new Set([pairings[0].white, pairings[0].black])).toEqual(
      new Set(["A", "B"])
    );
  });

  it("handles 1 player (bye only)", () => {
    const ids = ["A"];
    const pairings = simulateSwissPairings(ids, 1);
    expect(pairings).toHaveLength(1);
    expect(pairings[0].white).toBe("A");
    expect(pairings[0].black).toBeNull();
  });

  it("handles large tournament (40 players, 9 rounds) without duplicate matchups", () => {
    const ids = Array.from({ length: 40 }, (_, i) => `P${i}`);
    const pairings = simulateSwissPairings(ids, 9);
    const matchups = new Set<string>();
    for (const p of pairings) {
      if (p.black === null) continue;
      const key = [p.white, p.black].sort().join("-");
      expect(matchups.has(key)).toBe(false);
      matchups.add(key);
    }
  });
});

// ─── PLAYER_POOL validation ────────────────────────────────

describe("PLAYER_POOL", () => {
  it("has at least 80 players", () => {
    expect(PLAYER_POOL.length).toBeGreaterThanOrEqual(80);
  });

  it("has unique names", () => {
    const names = PLAYER_POOL.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("has unique nationalIds", () => {
    const ids = PLAYER_POOL.map((p) => p.nationalId).filter(Boolean);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("has unique fideIds", () => {
    const ids = PLAYER_POOL.map((p) => p.fideId).filter(Boolean);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("all ratings are positive", () => {
    for (const p of PLAYER_POOL) {
      expect(p.ratingNational).toBeGreaterThan(0);
      expect(p.ratingInternational).toBeGreaterThan(0);
    }
  });

  it("birth years are reasonable (1960-2025)", () => {
    for (const p of PLAYER_POOL) {
      expect(p.birthYear).toBeGreaterThanOrEqual(1960);
      expect(p.birthYear).toBeLessThanOrEqual(2025);
    }
  });

  it("sex is 'm' or 'w'", () => {
    for (const p of PLAYER_POOL) {
      expect(["m", "w"]).toContain(p.sex);
    }
  });

  it("titles are valid FIDE titles or undefined", () => {
    const validTitles = new Set([
      "GM",
      "IM",
      "FM",
      "CM",
      "WGM",
      "WIM",
      "WFM",
      "WCM",
    ]);
    for (const p of PLAYER_POOL) {
      if (p.title) {
        expect(validTitles).toContain(p.title);
      }
    }
  });

  it("has a mix of titled and untitled players", () => {
    const titled = PLAYER_POOL.filter((p) => p.title);
    const untitled = PLAYER_POOL.filter((p) => !p.title);
    expect(titled.length).toBeGreaterThan(5);
    expect(untitled.length).toBeGreaterThan(20);
  });

  it("has players of both sexes", () => {
    const male = PLAYER_POOL.filter((p) => p.sex === "m");
    const female = PLAYER_POOL.filter((p) => p.sex === "w");
    expect(male.length).toBeGreaterThan(0);
    expect(female.length).toBeGreaterThan(0);
  });

  it("federation codes are 3 uppercase letters", () => {
    for (const p of PLAYER_POOL) {
      expect(p.federation).toMatch(/^[A-Z]{3}$/);
    }
  });
});

// ─── TEAM_NAMES validation ─────────────────────────────────

describe("TEAM_NAMES", () => {
  it("has at least 10 teams", () => {
    expect(TEAM_NAMES.length).toBeGreaterThanOrEqual(10);
  });

  it("has unique names", () => {
    const names = TEAM_NAMES.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("has unique shortNames", () => {
    const shorts = TEAM_NAMES.map((t) => t.shortName);
    expect(new Set(shorts).size).toBe(shorts.length);
  });

  it("shortNames are 3 uppercase characters", () => {
    for (const t of TEAM_NAMES) {
      expect(t.shortName).toMatch(/^[A-ZÄÖÜ]{3}$/);
    }
  });
});

// ─── spForSeed ──────────────────────────────────────────────

describe("spForSeed", () => {
  it("is deterministic — same input always returns same SP", () => {
    expect(spForSeed(7)).toBe(spForSeed(7));
    expect(spForSeed(0)).toBe(spForSeed(0));
  });

  it("returns valid Scharnagl numbers (0..959)", () => {
    for (let i = 0; i < 2000; i++) {
      const sp = spForSeed(i);
      expect(Number.isInteger(sp)).toBe(true);
      expect(sp).toBeGreaterThanOrEqual(0);
      expect(sp).toBeLessThanOrEqual(959);
    }
  });

  it("cycles through all 960 positions over 960 consecutive inputs", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 960; i++) {
      seen.add(spForSeed(i));
    }
    expect(seen.size).toBe(960);
  });

  it("handles negative inputs without leaving the 0..959 range", () => {
    for (const n of [-1, -959, -960, -12345]) {
      const sp = spForSeed(n);
      expect(sp).toBeGreaterThanOrEqual(0);
      expect(sp).toBeLessThanOrEqual(959);
    }
  });

  it("adjacent inputs give different positions", () => {
    expect(spForSeed(1)).not.toBe(spForSeed(2));
    expect(spForSeed(2)).not.toBe(spForSeed(3));
  });
});

// ─── Test helpers ───────────────────────────────────────────

function assertEveryPairMeetsOnce(playerCount: number) {
  const schedule = bergerSchedule(playerCount);
  const meetCount = new Map<string, number>();

  for (const round of schedule) {
    for (const [home, away] of round) {
      if (away === -1) continue;
      const key = [Math.min(home, away), Math.max(home, away)].join("-");
      meetCount.set(key, (meetCount.get(key) || 0) + 1);
    }
  }

  // Total unique pairs should be C(n, 2)
  const expectedPairs = (playerCount * (playerCount - 1)) / 2;
  expect(meetCount.size).toBe(expectedPairs);

  // Each pair meets exactly once
  for (const [pair, count] of meetCount) {
    expect(count, `Pair ${pair} met ${count} times`).toBe(1);
  }
}
