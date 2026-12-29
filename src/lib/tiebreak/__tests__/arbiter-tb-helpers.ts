/**
 * Small builders for the `*.arbiter-cases.test.ts` files of src/lib/tiebreak:
 * a tournament written the way an arbiter reads a crosstable — players, then
 * one list of boards per round — turned into a TournamentContext.
 */
import type { GameResult, PairingsAccordingTo } from "@/generated/prisma/client";
import { buildContext } from "../context";
import type {
  PairingData,
  PlayerData,
  RoundData,
  TournamentContext,
  TournamentSettings,
} from "../types";

/** Result shorthand, white first. */
export type Code = "1-0" | "0-1" | "=" | "+-" | "-+" | "--" | "=f" | "np";

const CODES: Record<Code, GameResult> = {
  "1-0": "WHITE_WIN",
  "0-1": "BLACK_WIN",
  "=": "DRAW",
  "+-": "WHITE_WIN_FORFEIT",
  "-+": "BLACK_WIN_FORFEIT",
  "--": "DOUBLE_FORFEIT",
  "=f": "DRAW_FORFEIT",
  np: "NOT_PLAYED",
};

/** A board: white, black, result. */
export function g(white: string, black: string, code: Code): PairingData {
  return { whitePlayerId: white, blackPlayerId: black, result: CODES[code] };
}

/** A bye row (no black player). */
export function bye(
  id: string,
  result: "BYE" | "HALF_POINT_BYE" | "ZERO_POINT_BYE" = "BYE",
): PairingData {
  return { whitePlayerId: id, blackPlayerId: null, result };
}

export function player(id: string, rating = 0, extra: Partial<PlayerData> = {}): PlayerData {
  return {
    id,
    name: id,
    ratingNational: rating,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank: 0,
    rankCorrection: null,
    pointsAdd: null,
    dwzIndex: null,
    birthDate: null,
    ...extra,
  };
}

/** Rounds numbered 1..n in the given order. */
export function roundsOf(rounds: PairingData[][], scheduled?: boolean): RoundData[] {
  return rounds.map((pairings, i) => ({
    roundNumber: i + 1,
    ...(scheduled === undefined ? {} : { scheduled }),
    pairings,
  }));
}

export function settings(
  scale: PairingsAccordingTo = "GAME_POINTS_1_HALF_0",
  extra: Partial<TournamentSettings> = {},
): TournamentSettings {
  return {
    pairingsAccordingTo: scale,
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    ...extra,
  };
}

/**
 * Context of a tournament. Players given as ids get rating 0 and starting
 * rank by position; PlayerData objects are taken as they are.
 */
export function ctxOf(
  players: (string | PlayerData)[],
  rounds: PairingData[][],
  opts: {
    scale?: PairingsAccordingTo;
    settings?: Partial<TournamentSettings>;
    scheduled?: boolean;
  } = {},
): TournamentContext {
  const ps = players.map((p, i) =>
    typeof p === "string" ? player(p, 0, { startingRank: i + 1 }) : p,
  );
  return buildContext(
    ps,
    roundsOf(rounds, opts.scheduled),
    settings(opts.scale, opts.settings),
  );
}

/**
 * T1 — four players, three rounds, everybody met everybody once:
 *   R1: A-B 1-0, C-D ½   R2: A-C ½, B-D 1-0   R3: D-A 0-1, B-C ½
 * Scores A 2.5, B 1.5, C 1.5, D 0.5. Ratings 2000 / 1900 / 1800 / 1700.
 */
export const T1_ROUNDS: PairingData[][] = [
  [g("A", "B", "1-0"), g("C", "D", "=")],
  [g("A", "C", "="), g("B", "D", "1-0")],
  [g("D", "A", "0-1"), g("B", "C", "=")],
];
export const T1_PLAYERS: PlayerData[] = [
  player("A", 2000, { startingRank: 1 }),
  player("B", 1900, { startingRank: 2 }),
  player("C", 1800, { startingRank: 3 }),
  player("D", 1700, { startingRank: 4 }),
];

/**
 * T2 — three players, three rounds, one full-point bye a round:
 *   R1: A-B 1-0, C bye   R2: C-A 0-1, B bye   R3: B-C ½, A bye
 * Scores A 3, B 1.5, C 1.5.
 */
export const T2_ROUNDS: PairingData[][] = [
  [g("A", "B", "1-0"), bye("C")],
  [g("C", "A", "0-1"), bye("B")],
  [g("B", "C", "="), bye("A")],
];

/**
 * T3 — four players, two rounds, one forfeit:
 *   R1: A-B +- (A wins by forfeit), C-D 1-0   R2: A-C 1-0, B-D ½
 * Scores A 2, B 0.5, C 1, D 0.5.
 */
export const T3_ROUNDS: PairingData[][] = [
  [g("A", "B", "+-"), g("C", "D", "1-0")],
  [g("A", "C", "1-0"), g("B", "D", "=")],
];

/** Deterministic PRNG (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A single round robin of `n` players (n even) by the circle method with
 * seeded played results (1-0 / ½ / 0-1 only).
 */
export function randomRoundRobin(n: number, seed: number): { ids: string[]; rounds: PairingData[][] } {
  const rnd = seeded(seed);
  const ids = Array.from({ length: n }, (_, i) => `P${i + 1}`);
  const circle = [...ids];
  const rounds: PairingData[][] = [];
  for (let r = 0; r < n - 1; r++) {
    const boards: PairingData[] = [];
    for (let i = 0; i < n / 2; i++) {
      const x = rnd();
      const code: Code = x < 0.4 ? "1-0" : x < 0.7 ? "=" : "0-1";
      boards.push(g(circle[i], circle[n - 1 - i], code));
    }
    rounds.push(boards);
    circle.splice(1, 0, circle.pop()!);
  }
  return { ids, rounds };
}
