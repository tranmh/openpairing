/**
 * Seeded random results for test copies (docs/plans/arbiter-flexibility.md,
 * Phase 6): the arbiter fills a round of a test copy in one click and watches
 * pairing, standings and conversion behave.
 *
 * Pure and reproducible: no database, no `Math.random`. A small seeded PRNG
 * (mulberry32) draws three numbers per filled game, in input order, so the
 * same seed and the same games always give the same results.
 *
 * - Rating-aware: the white player scores the Elo expectation
 *   1 / (1 + 10^((Rb − Ra) / 400)) of the decisive games; unrated (≤ 0) means
 *   even chances. A share `drawRate` of games is drawn, a share `forfeitRate`
 *   (default 0) is won by forfeit.
 * - Only open games are filled (`NOT_PLAYED`); `overwrite` also replaces
 *   entered results. A bye (no black player, or a bye result) is never
 *   touched.
 * - Knockout: games of one match share `match.key`; `aIsWhite` says whether
 *   the match's side A had white in that game (colours alternate per game,
 *   team boards alternate per board). With `avoidTies` no match ends level:
 *   when every game of a match has a result and both sides have the same
 *   score, the last game filled in that match is changed (a draw becomes a
 *   win by Elo chance, a win becomes a draw) — the score difference is then
 *   one point. A match whose games were all played before is left alone.
 */
import type { GameResult } from "@/generated/prisma/client";

export const DEFAULT_DRAW_RATE = 0.3;
export const DEFAULT_FORFEIT_RATE = 0;

export interface RandomGame {
  id: string;
  whiteRating: number;
  blackRating: number;
  result: GameResult;
  /** False for a bye row (no black player): never filled. */
  hasBlack: boolean;
  /** Knockout: the match this game belongs to. */
  match?: { key: string; aIsWhite: boolean };
}

export interface RandomFillOptions {
  seed: number;
  drawRate?: number;
  forfeitRate?: number;
  /** Knockout: no match may end level (default false here; the route defaults it per type). */
  avoidTies?: boolean;
  /** Replace entered results too (never byes). */
  overwrite?: boolean;
}

export interface RandomWrite {
  id: string;
  result: GameResult;
}

/** mulberry32: a 32-bit seeded PRNG; values in [0, 1). */
export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The Elo expectation of white; even chances when either side is unrated. */
export function expectedScore(whiteRating: number, blackRating: number): number {
  if (!(whiteRating > 0) || !(blackRating > 0)) return 0.5;
  return 1 / (1 + 10 ** ((blackRating - whiteRating) / 400));
}

const BYE_RESULTS: ReadonlySet<GameResult> = new Set(["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"]);

/** Whether a game is filled: open (or any non-bye result with `overwrite`), never a bye. */
export function isFillable(game: RandomGame, overwrite = false): boolean {
  if (!game.hasBlack || BYE_RESULTS.has(game.result)) return false;
  return game.result === "NOT_PLAYED" || overwrite;
}

/** White's and black's points for a result (`null`: not played yet). */
export function resultPoints(result: GameResult): { white: number; black: number } | null {
  switch (result) {
    case "NOT_PLAYED":
      return null;
    case "WHITE_WIN":
    case "WHITE_WIN_FORFEIT":
    case "BYE":
      return { white: 1, black: 0 };
    case "BLACK_WIN":
    case "BLACK_WIN_FORFEIT":
      return { white: 0, black: 1 };
    case "DRAW":
    case "DRAW_FORFEIT":
      return { white: 0.5, black: 0.5 };
    case "HALF_POINT_BYE":
      return { white: 0.5, black: 0 };
    default:
      return { white: 0, black: 0 };
  }
}

/** Per match key: side A's and side B's points, and whether a game is still open. */
export function matchScores(
  games: readonly RandomGame[],
): Map<string, { a: number; b: number; open: boolean }> {
  const out = new Map<string, { a: number; b: number; open: boolean }>();
  for (const g of games) {
    if (!g.match) continue;
    const entry = out.get(g.match.key) ?? { a: 0, b: 0, open: false };
    const pts = resultPoints(g.result);
    // A board without a black player (a short team) counts with its stored
    // result, as the team match score does; it is never "open".
    if (!pts) entry.open ||= g.hasBlack;
    else if (g.match.aIsWhite) {
      entry.a += pts.white;
      entry.b += pts.black;
    } else {
      entry.a += pts.black;
      entry.b += pts.white;
    }
    out.set(g.match.key, entry);
  }
  return out;
}

function checkRate(name: string, value: number): number {
  if (!(value >= 0 && value <= 1)) throw new RangeError(`${name} must be within [0, 1], got ${value}`);
  return value;
}

/** One game: three draws, always, so the next game's numbers do not depend on this one's branch. */
function drawResult(
  rng: () => number,
  game: RandomGame,
  drawRate: number,
  forfeitRate: number,
): GameResult {
  const forfeitRoll = rng();
  const drawRoll = rng();
  const winRoll = rng();
  const e = expectedScore(game.whiteRating, game.blackRating);
  if (forfeitRoll < forfeitRate) return winRoll < e ? "WHITE_WIN_FORFEIT" : "BLACK_WIN_FORFEIT";
  if (drawRoll < drawRate) return "DRAW";
  return winRoll < e ? "WHITE_WIN" : "BLACK_WIN";
}

/** The results to write, in input order. */
export function fillRandomResults(
  games: readonly RandomGame[],
  options: RandomFillOptions,
): RandomWrite[] {
  const drawRate = checkRate("drawRate", options.drawRate ?? DEFAULT_DRAW_RATE);
  const forfeitRate = checkRate("forfeitRate", options.forfeitRate ?? DEFAULT_FORFEIT_RATE);
  const rng = createRng(options.seed);

  const after = games.map((g) => ({ ...g }));
  const filled: number[] = [];
  after.forEach((g, i) => {
    if (!isFillable(g, options.overwrite)) return;
    g.result = drawResult(rng, g, drawRate, forfeitRate);
    filled.push(i);
  });

  if (options.avoidTies) {
    for (const [key, score] of matchScores(after)) {
      if (score.open || score.a !== score.b) continue;
      const last = [...filled].reverse().find((i) => after[i].match?.key === key);
      if (last === undefined) continue; // played before: the arbiter's tie stays
      const g = after[last];
      g.result =
        g.result === "DRAW"
          ? rng() < expectedScore(g.whiteRating, g.blackRating)
            ? "WHITE_WIN"
            : "BLACK_WIN"
          : "DRAW";
    }
  }

  return filled.map((i) => ({ id: after[i].id, result: after[i].result }));
}
