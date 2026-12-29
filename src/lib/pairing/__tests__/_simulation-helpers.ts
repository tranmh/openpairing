// Shared helpers for pairing-engine tests. Underscore prefix marks this as a
// non-test module — vitest only collects *.test.ts.
//
// Provides:
//   - mulberry32: seeded PRNG so any failing case is reproducible
//   - random tournament generators (players, results)
//   - validateRoundOutput: per-round invariants every engine must satisfy
//   - simulateTournament: drive one engine round-by-round
//   - simulateRoundsWith: drive *forward* with one engine's output, used as
//     the "ground-truth history" the comparison test feeds to the other engine
//   - FIDE-mode simulation events (late entries, withdrawals, half-point
//     byes, forfeits) used by the FPC verification harness (_fpc-harness.ts
//     + scripts/fpc-verify.ts)
//
// Deliberately vitest-free: scripts/fpc-verify.ts imports this module via tsx
// outside a vitest runtime, where `import { expect } from "vitest"` throws.
// validateRoundOutput signals invariant violations by throwing Error, which
// fails a vitest test just the same.

import type {
  PairingEngine,
  PairingInput,
  PairingPlayer,
  PastGame,
  PairingOutput,
} from "../types";

/** Minimal assert so this module works both under vitest and plain tsx. */
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type RatingStyle = "spread" | "clustered" | "uniform";
export type ResultStyle = "realistic" | "decisive" | "drawish";

export interface TournamentConfig {
  index: number;
  playerCount: number;
  rounds: number;
  ratingStyle: RatingStyle;
  resultStyle: ResultStyle;
  seed: number;
}

export const RATING_STYLES: RatingStyle[] = ["spread", "clustered", "uniform"];
export const RESULT_STYLES: ResultStyle[] = ["realistic", "decisive", "drawish"];

export function roundsForPlayerCount(playerCount: number, rng: () => number): number {
  const minRounds = Math.max(3, Math.ceil(Math.log2(playerCount)) - 1);
  const maxRounds = Math.min(Math.ceil(Math.log2(playerCount)) + 2, playerCount - 1);
  return minRounds + Math.floor(rng() * (maxRounds - minRounds + 1));
}

export function generatePlayers(
  count: number,
  style: RatingStyle,
  rng: () => number
): PairingPlayer[] {
  return Array.from({ length: count }, (_, i) => {
    let rating: number;
    switch (style) {
      case "spread":
        rating = 1200 + Math.floor(rng() * 1200);
        break;
      case "clustered":
        rating = 1800 + Math.floor(rng() * 200);
        break;
      case "uniform":
        rating = 1500;
        break;
    }
    return { id: `p${i + 1}`, rating };
  });
}

export function buildRatingMap(players: PairingPlayer[]): Map<string, number> {
  return new Map(players.map((p) => [p.id, p.rating]));
}

export function simulateResult(
  whiteRating: number,
  blackRating: number,
  style: ResultStyle,
  rng: () => number
): number {
  const diff = whiteRating - blackRating;
  const expectedWhite = 1 / (1 + Math.pow(10, -diff / 400));
  const roll = rng();
  switch (style) {
    case "realistic": {
      if (roll < 0.35) return 0.5;
      return rng() < expectedWhite ? 1 : 0;
    }
    case "decisive": {
      return roll < expectedWhite ? 1 : 0;
    }
    case "drawish": {
      if (roll < 0.6) return 0.5;
      return rng() < expectedWhite ? 1 : 0;
    }
  }
}

export function validateRoundOutput(
  output: PairingOutput,
  players: PairingPlayer[],
  gameHistory: PastGame[][],
  roundNumber: number
): void {
  const playerIds = new Set(players.map((p) => p.id));
  const withdrawnIds = new Set(players.filter((p) => p.withdrawn).map((p) => p.id));
  const allAssigned = new Set<string>();

  for (const pairing of output.pairings) {
    assert(playerIds.has(pairing.white), `Round ${roundNumber}: unknown player ${pairing.white}`);
    assert(playerIds.has(pairing.black), `Round ${roundNumber}: unknown player ${pairing.black}`);
    assert(pairing.white !== pairing.black, `Round ${roundNumber}: ${pairing.white} paired against itself`);
    assert(!allAssigned.has(pairing.white), `Round ${roundNumber}: ${pairing.white} assigned twice`);
    assert(!allAssigned.has(pairing.black), `Round ${roundNumber}: ${pairing.black} assigned twice`);
    // Neither engine should pair a withdrawn player against an active opponent.
    assert(!withdrawnIds.has(pairing.white), `Round ${roundNumber}: withdrawn ${pairing.white} paired`);
    assert(!withdrawnIds.has(pairing.black), `Round ${roundNumber}: withdrawn ${pairing.black} paired`);
    allAssigned.add(pairing.white);
    allAssigned.add(pairing.black);
  }

  // Withdrawn players don't appear in pairings or byes — parsePairingOutput
  // skips them in its auto-bye fallback. Pre-count them as accounted-for so
  // the coverage assertion below still totals to players.length.
  for (const id of withdrawnIds) allAssigned.add(id);

  const realByes: typeof output.byes = [];
  for (const bye of output.byes) {
    assert(playerIds.has(bye.player), `Round ${roundNumber}: unknown bye player ${bye.player}`);
    assert(!allAssigned.has(bye.player), `withdrawn ${bye.player} unexpectedly in byes`);
    allAssigned.add(bye.player);
    realByes.push(bye);
  }

  // Every player must be accounted for (paired, given a real bye, or withdrawn).
  assert(
    allAssigned.size === players.length,
    `Round ${roundNumber}: ${allAssigned.size} of ${players.length} players accounted for`
  );

  const activeCount = players.length - withdrawnIds.size;
  if (activeCount % 2 === 0) {
    assert(realByes.length === 0, `Round ${roundNumber}: bye with even active count`);
  } else {
    assert(realByes.length === 1, `Round ${roundNumber}: expected exactly 1 bye for odd active count`);
  }

  const previousOpponents = new Map<string, Set<string>>();
  for (const p of players) previousOpponents.set(p.id, new Set());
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
    assert(
      !whiteOpps?.has(pairing.black),
      `Round ${roundNumber}: rematch between ${pairing.white} and ${pairing.black}`
    );
  }
}

// ---------------------------------------------------------------------------
// FIDE-mode simulation events (additive — used by the FPC harness; the
// cross-engine compare test can adopt them without changing its existing
// behavior).
// ---------------------------------------------------------------------------

/**
 * Stable rating-descending sort — mirrors the production preflight rule that
 * `Player.startingRank` must match a rating sort before round 1 (FIDE C.04.2
 * initial ranking; see preflight-sort-check.ts). Returns a new array.
 */
export function sortPlayersForPairing(players: PairingPlayer[]): PairingPlayer[] {
  return players
    .map((p, i) => ({ p, i }))
    .sort((a, b) => b.p.rating - a.p.rating || a.i - b.i)
    .map((x) => x.p);
}

/**
 * Plan late entries: pick `count` random players (excluding the top seed so
 * the field stays anchored) and assign each an entry round in
 * [2, max(2, ceil(totalRounds / 2))]. Rounds before entry are unplayed —
 * the production path passes them as withdrawn until their entry round,
 * which the TRF encodes as "Z" (absent).
 */
export function planLateEntries(
  players: PairingPlayer[],
  count: number,
  totalRounds: number,
  rng: () => number
): Map<string, number> {
  const entryRounds = new Map<string, number>();
  if (count <= 0 || players.length < 6 || totalRounds < 3) return entryRounds;
  const pool = players.slice(1);
  const maxEntry = Math.max(2, Math.ceil(totalRounds / 2));
  for (let n = 0; n < count && pool.length > 0; n++) {
    const idx = Math.floor(rng() * pool.length);
    const [picked] = pool.splice(idx, 1);
    entryRounds.set(picked.id, 2 + Math.floor(rng() * (maxEntry - 1)));
  }
  return entryRounds;
}

/**
 * Pick one player to withdraw permanently, or null when withdrawing would
 * leave fewer than 5 active players (keeps the pairing problem non-trivial —
 * same floor as the compare test's withdrawal stress).
 */
export function pickWithdrawal(
  activePlayers: PairingPlayer[],
  rng: () => number
): PairingPlayer | null {
  if (activePlayers.length <= 5) return null;
  return activePlayers[Math.floor(rng() * activePlayers.length)];
}

/**
 * Pick one player for a requested half-point bye this round. Players who
 * already used their half-point bye are excluded (FIDE-mode tournaments
 * typically cap requested byes at one per player).
 */
export function pickHalfPointBye(
  activePlayers: PairingPlayer[],
  alreadyByed: ReadonlySet<string>,
  rng: () => number
): PairingPlayer | null {
  const eligible = activePlayers.filter((p) => !alreadyByed.has(p.id));
  if (eligible.length <= 2) return null;
  return eligible[Math.floor(rng() * eligible.length)];
}

export interface SimulatedGameResult {
  /** White's points (PastGame.result). */
  result: number;
  /** Explicit black points for non-zero-sum outcomes (double forfeit). */
  blackScore?: number;
  forfeit?: "WHITE_FORFEIT_WIN" | "BLACK_FORFEIT_WIN" | "DOUBLE_FORFEIT";
}

/**
 * Like simulateResult, but with probability `forfeitRate` the game is decided
 * by forfeit instead of play: 40% white forfeit win, 40% black forfeit win,
 * 20% double forfeit (both 0 — exercises PastGame.blackScore).
 *
 * Note (RISK-004, see trf-forfeit-encoding.test.ts): the production engine
 * path encodes forfeits as PLAYED games ('1'/'0'), so only the double-forfeit
 * variant changes the TRF relative to a normal result. The FPC harness
 * verifies the pairing path exactly as production ships it.
 */
export function simulateResultWithForfeits(
  whiteRating: number,
  blackRating: number,
  style: ResultStyle,
  forfeitRate: number,
  rng: () => number
): SimulatedGameResult {
  if (forfeitRate > 0 && rng() < forfeitRate) {
    const kind = rng();
    if (kind < 0.4) return { result: 1, forfeit: "WHITE_FORFEIT_WIN" };
    if (kind < 0.8) return { result: 0, forfeit: "BLACK_FORFEIT_WIN" };
    return { result: 0, blackScore: 0, forfeit: "DOUBLE_FORFEIT" };
  }
  return { result: simulateResult(whiteRating, blackRating, style, rng) };
}

export interface SimulationStep {
  round: number;
  input: PairingInput;
  output: PairingOutput;
  trf: string;
}

export async function simulateTournament(
  engine: PairingEngine,
  config: TournamentConfig
): Promise<void> {
  const rng = mulberry32(config.seed);
  const players = generatePlayers(config.playerCount, config.ratingStyle, rng);
  const ratingMap = buildRatingMap(players);
  const gameHistory: PastGame[][] = [];

  for (let round = 1; round <= config.rounds; round++) {
    const input: PairingInput = { players, gameHistory };
    const output = await engine.generatePairings(input);
    validateRoundOutput(output, players, gameHistory, round);

    const roundGames: PastGame[] = [];
    for (const pairing of output.pairings) {
      const whiteRating = ratingMap.get(pairing.white) ?? 1500;
      const blackRating = ratingMap.get(pairing.black) ?? 1500;
      const result = simulateResult(whiteRating, blackRating, config.resultStyle, rng);
      roundGames.push({ white: pairing.white, black: pairing.black, result });
    }
    for (const bye of output.byes) {
      roundGames.push({ white: bye.player, black: "", result: 1 });
    }
    gameHistory.push(roundGames);
  }
}
