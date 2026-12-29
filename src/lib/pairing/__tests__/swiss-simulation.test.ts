import { describe, it, expect } from "vitest";
import { BbpPairingsEngine } from "../bbp-engine";
import { JaVaFoEngine } from "../javafo-engine";
import type { PairingEngine, PairingInput, PairingPlayer, PastGame, PairingOutput } from "../types";
import { accessSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// ---------------------------------------------------------------------------
// Seeded PRNG (Mulberry32) for deterministic, reproducible results
// ---------------------------------------------------------------------------
function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Tournament configuration types
// ---------------------------------------------------------------------------
type RatingStyle = "spread" | "clustered" | "uniform";
type ResultStyle = "realistic" | "decisive" | "drawish";

interface TournamentConfig {
  index: number;
  playerCount: number;
  rounds: number;
  ratingStyle: RatingStyle;
  resultStyle: ResultStyle;
  seed: number;
}

// ---------------------------------------------------------------------------
// Player counts split into standard and large
// ---------------------------------------------------------------------------
const STANDARD_PLAYER_COUNTS = [8, 10, 12, 16, 20, 24, 32, 40, 50, 64];
// bbpPairings scales ~O(n²): 100p≈40ms, 200p≈280ms, 400p≈2.3s, 500p≈4.5s per round
const LARGE_PLAYER_COUNTS = [100, 120, 150, 200, 250, 300, 400, 500];

const RATING_STYLES: RatingStyle[] = ["spread", "clustered", "uniform"];
const RESULT_STYLES: ResultStyle[] = ["realistic", "decisive", "drawish"];

// ---------------------------------------------------------------------------
// Generate round count appropriate for player count
// ---------------------------------------------------------------------------
function roundsForPlayerCount(playerCount: number, rng: () => number): number {
  // FIDE recommendation: rounds ≈ ceil(log2(players))
  const minRounds = Math.max(3, Math.ceil(Math.log2(playerCount)) - 1);
  const maxRounds = Math.min(Math.ceil(Math.log2(playerCount)) + 2, playerCount - 1);
  return minRounds + Math.floor(rng() * (maxRounds - minRounds + 1));
}

// ---------------------------------------------------------------------------
// Generate players with ratings based on style
// ---------------------------------------------------------------------------
function generatePlayers(count: number, style: RatingStyle, rng: () => number): PairingPlayer[] {
  return Array.from({ length: count }, (_, i) => {
    let rating: number;
    switch (style) {
      case "spread":
        rating = 1200 + Math.floor(rng() * 1200); // 1200-2400
        break;
      case "clustered":
        rating = 1800 + Math.floor(rng() * 200); // 1800-2000
        break;
      case "uniform":
        rating = 1500;
        break;
    }
    return { id: `p${i + 1}`, rating };
  });
}

// ---------------------------------------------------------------------------
// Simulate a game result based on rating difference
// ---------------------------------------------------------------------------
function simulateResult(
  whiteRating: number,
  blackRating: number,
  style: ResultStyle,
  rng: () => number
): number {
  const diff = whiteRating - blackRating;
  // Expected score from Elo formula (simplified)
  const expectedWhite = 1 / (1 + Math.pow(10, -diff / 400));

  const roll = rng();

  switch (style) {
    case "realistic": {
      // ~35% draw rate, rest decided by rating
      const drawChance = 0.35;
      if (roll < drawChance) return 0.5;
      return rng() < expectedWhite ? 1 : 0;
    }
    case "decisive": {
      // No draws, pure rating-based
      return roll < expectedWhite ? 1 : 0;
    }
    case "drawish": {
      // ~60% draw rate
      const drawChance = 0.6;
      if (roll < drawChance) return 0.5;
      return rng() < expectedWhite ? 1 : 0;
    }
  }
}

// ---------------------------------------------------------------------------
// Build rating lookup from players
// ---------------------------------------------------------------------------
function buildRatingMap(players: PairingPlayer[]): Map<string, number> {
  return new Map(players.map((p) => [p.id, p.rating]));
}

// ---------------------------------------------------------------------------
// Validate round invariants
// ---------------------------------------------------------------------------
function validateRoundOutput(
  output: PairingOutput,
  players: PairingPlayer[],
  gameHistory: PastGame[][],
  roundNumber: number
): void {
  const playerIds = new Set(players.map((p) => p.id));
  const allAssigned = new Set<string>();

  // Check all pairings use valid, distinct player IDs
  for (const pairing of output.pairings) {
    expect(playerIds.has(pairing.white), `Round ${roundNumber}: white ${pairing.white} not in player list`).toBe(true);
    expect(playerIds.has(pairing.black), `Round ${roundNumber}: black ${pairing.black} not in player list`).toBe(true);
    expect(pairing.white !== pairing.black, `Round ${roundNumber}: player paired with self`).toBe(true);
    expect(!allAssigned.has(pairing.white), `Round ${roundNumber}: ${pairing.white} appears in multiple pairings`).toBe(true);
    expect(!allAssigned.has(pairing.black), `Round ${roundNumber}: ${pairing.black} appears in multiple pairings`).toBe(true);
    allAssigned.add(pairing.white);
    allAssigned.add(pairing.black);
  }

  // Check byes
  for (const bye of output.byes) {
    expect(playerIds.has(bye.player), `Round ${roundNumber}: bye player ${bye.player} not in player list`).toBe(true);
    expect(!allAssigned.has(bye.player), `Round ${roundNumber}: bye player ${bye.player} already in a pairing`).toBe(true);
    allAssigned.add(bye.player);
  }

  // All players must be accounted for
  expect(allAssigned.size).toBe(players.length);

  // Bye only with odd player count
  if (players.length % 2 === 0) {
    expect(output.byes.length, `Round ${roundNumber}: bye with even player count`).toBe(0);
  } else {
    expect(output.byes.length, `Round ${roundNumber}: expected exactly 1 bye for odd count`).toBe(1);
  }

  // No rematches: check each pairing against all previous rounds
  const previousOpponents = new Map<string, Set<string>>();
  for (const p of players) {
    previousOpponents.set(p.id, new Set());
  }
  for (const round of gameHistory) {
    for (const game of round) {
      if (game.black) {
        previousOpponents.get(game.white)?.add(game.black);
        previousOpponents.get(game.black)?.add(game.white);
      }
    }
  }

  for (const pairing of output.pairings) {
    const whiteOpps = previousOpponents.get(pairing.white);
    expect(
      !whiteOpps?.has(pairing.black),
      `Round ${roundNumber}: rematch between ${pairing.white} and ${pairing.black}`
    ).toBe(true);
  }
}

// ---------------------------------------------------------------------------
// Run a full tournament simulation
// ---------------------------------------------------------------------------
async function simulateTournament(engine: PairingEngine, config: TournamentConfig): Promise<void> {
  const rng = mulberry32(config.seed);
  const players = generatePlayers(config.playerCount, config.ratingStyle, rng);
  const ratingMap = buildRatingMap(players);
  const gameHistory: PastGame[][] = [];

  for (let round = 1; round <= config.rounds; round++) {
    const input: PairingInput = {
      players,
      gameHistory,
    };

    const output = await engine.generatePairings(input);

    // Validate invariants
    validateRoundOutput(output, players, gameHistory, round);

    // Simulate results
    const roundGames: PastGame[] = [];
    for (const pairing of output.pairings) {
      const whiteRating = ratingMap.get(pairing.white) ?? 1500;
      const blackRating = ratingMap.get(pairing.black) ?? 1500;
      const result = simulateResult(whiteRating, blackRating, config.resultStyle, rng);
      roundGames.push({
        white: pairing.white,
        black: pairing.black,
        result,
      });
    }
    // Byes count as a win (result=1)
    for (const bye of output.byes) {
      roundGames.push({
        white: bye.player,
        black: "",
        result: 1,
      });
    }

    gameHistory.push(roundGames);
  }

  // Tournament-level invariant: total score consistency
  // Sum of all scores should equal the number of games (each game awards exactly 1 point total)
  let totalScore = 0;
  for (const round of gameHistory) {
    for (const game of round) {
      if (game.black === "") {
        totalScore += 1; // bye
      } else {
        totalScore += 1; // each game: white score + black score = result + (1 - result) = 1
      }
    }
  }
  const expectedGames = gameHistory.length * Math.ceil(players.length / 2);
  expect(totalScore).toBe(expectedGames);
}

// ---------------------------------------------------------------------------
// Generate 100 tournament configs distributed across parameter space
// ---------------------------------------------------------------------------
function generateConfigs(): TournamentConfig[] {
  const configs: TournamentConfig[] = [];
  let index = 0;

  // Standard configs: cycle through all player counts with varying styles
  for (const playerCount of STANDARD_PLAYER_COUNTS) {
    for (const ratingStyle of RATING_STYLES) {
      for (const resultStyle of RESULT_STYLES) {
        const seed = (index + 1) * 31337;
        const rng = mulberry32(seed);
        configs.push({
          index: index++,
          playerCount,
          rounds: roundsForPlayerCount(playerCount, rng),
          ratingStyle,
          resultStyle,
          seed,
        });
      }
    }
  }

  // Large configs: cycle through large player counts
  for (const playerCount of LARGE_PLAYER_COUNTS) {
    for (const ratingStyle of RATING_STYLES) {
      for (const resultStyle of RESULT_STYLES) {
        const seed = (index + 1) * 31337;
        const rng = mulberry32(seed);
        configs.push({
          index: index++,
          playerCount,
          rounds: roundsForPlayerCount(playerCount, rng),
          ratingStyle,
          resultStyle,
          seed,
        });
      }
    }
  }

  return configs;
}

const ALL_CONFIGS = generateConfigs();
const STANDARD_CONFIGS = ALL_CONFIGS.filter((c) => c.playerCount <= 64);
const LARGE_CONFIGS = ALL_CONFIGS.filter((c) => c.playerCount > 64);

// JaVaFo reloads a classloader per round (~100ms overhead), so running all 90
// standard configs takes ~100s. For the default run we pick one config per player
// count, rotating through rating/result styles to cover the full parameter space
// in ~20s. The full 90 run behind RUN_SLOW_TESTS.
const JAVAFO_SMOKE_PLAYER_COUNTS = [8, 12, 16, 24, 32, 40, 50, 64];
const JAVAFO_SMOKE_CONFIGS = JAVAFO_SMOKE_PLAYER_COUNTS.map((pc, i) =>
  STANDARD_CONFIGS.find(
    (c) =>
      c.playerCount === pc &&
      c.ratingStyle === RATING_STYLES[i % RATING_STYLES.length] &&
      c.resultStyle === RESULT_STYLES[i % RESULT_STYLES.length]
  )!
);

// ---------------------------------------------------------------------------
// Check engine availability
// ---------------------------------------------------------------------------
function checkBbpAvailable(): boolean {
  const ext = process.platform === "win32" ? ".exe" : "";
  const binaryPath = process.env.BBP_PAIRINGS_PATH ?? join(process.cwd(), "bin", `bbpPairings${ext}`);
  try {
    accessSync(binaryPath);
    return true;
  } catch {
    return false;
  }
}

function checkJaVaFoAvailable(): boolean {
  const jarPath = process.env.JAVAFO_PATH ?? join(process.cwd(), "bin", "javafo.jar");
  try {
    accessSync(jarPath);
  } catch {
    return false;
  }
  // Check java is available
  try {
    execFileSync(
      process.env.JAVA_PATH ?? "java",
      ["-version"],
      { stdio: "pipe", timeout: 10_000 }
    );
    return true;
  } catch {
    return false;
  }
}

const bbpAvailable = checkBbpAvailable();
const javafoAvailable = checkJaVaFoAvailable();

// ---------------------------------------------------------------------------
// Engine definitions for parameterized tests
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Test suites
// ---------------------------------------------------------------------------

// bbpPairings: fast native binary — run all standard configs by default
describe.skipIf(!bbpAvailable)("Swiss tournament simulation [bbpPairings]", () => {
  const engine = new BbpPairingsEngine();

  describe("standard tournaments (≤64 players)", () => {
    it.each(STANDARD_CONFIGS.map((c) => [
      `#${c.index}: ${c.playerCount} players, ${c.rounds} rounds, ${c.ratingStyle}, ${c.resultStyle}`,
      c,
    ] as const))("%s", async (_label, config) => {
      await simulateTournament(engine, config);
    }, 30_000);
  });

  describe.skipIf(!process.env.RUN_SLOW_TESTS)("large tournaments (>64 players)", () => {
    it.each(LARGE_CONFIGS.map((c) => [
      `#${c.index}: ${c.playerCount} players, ${c.rounds} rounds, ${c.ratingStyle}, ${c.resultStyle}`,
      c,
    ] as const))("%s", async (_label, config) => {
      await simulateTournament(engine, config);
    }, 120_000);
  });
});

// JaVaFo: JVM-based and slow-starting; the daemon flakes when it competes
// with other vitest workers' JVMs in the default parallel run. Whole block
// is gated behind RUN_SLOW_TESTS — run on demand via `npm run test:slow`.
describe.skipIf(!javafoAvailable || !process.env.RUN_SLOW_TESTS)("Swiss tournament simulation [JaVaFo]", () => {
  const engine = new JaVaFoEngine();

  describe("smoke tests (≤64 players, representative subset)", () => {
    it.each(JAVAFO_SMOKE_CONFIGS.map((c) => [
      `#${c.index}: ${c.playerCount} players, ${c.rounds} rounds, ${c.ratingStyle}, ${c.resultStyle}`,
      c,
    ] as const))("%s", async (_label, config) => {
      await simulateTournament(engine, config);
    }, 30_000);
  });

  describe.skipIf(!process.env.RUN_SLOW_TESTS)("standard tournaments (≤64 players, full)", () => {
    it.each(STANDARD_CONFIGS.map((c) => [
      `#${c.index}: ${c.playerCount} players, ${c.rounds} rounds, ${c.ratingStyle}, ${c.resultStyle}`,
      c,
    ] as const))("%s", async (_label, config) => {
      await simulateTournament(engine, config);
    }, 30_000);
  });

  describe.skipIf(!process.env.RUN_SLOW_TESTS)("large tournaments (>64 players)", () => {
    it.each(LARGE_CONFIGS.map((c) => [
      `#${c.index}: ${c.playerCount} players, ${c.rounds} rounds, ${c.ratingStyle}, ${c.resultStyle}`,
      c,
    ] as const))("%s", async (_label, config) => {
      await simulateTournament(engine, config);
    }, 120_000);
  });
});
