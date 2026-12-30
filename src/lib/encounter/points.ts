/**
 * What an encounter is worth in the table (docs/plans/swiss-encounters.md).
 *
 * - GAMES: every single game scores.
 * - MATCH / MATCH_THEN_GAME_DIFFERENCE: only the outcome scores; the second
 *   ranks equal points by games won minus games lost first.
 *
 * A bye is a won encounter; where every game scores it counts as the fewest
 * games won that win one. A requested half-point bye is a drawn encounter, a
 * zero-point bye scores nothing.
 */
import type { GameResult } from "@/generated/prisma/client";
import { isSwissRound, winsNeeded, type EncounterConfig } from "./config";
import { countGames, parseEncounterResults } from "./games";

export interface EncounterRow {
  blackPlayerId: string | null;
  result: GameResult;
  encounterResults?: unknown;
}

const WHITE: ReadonlySet<GameResult> = new Set<GameResult>(["WHITE_WIN", "WHITE_WIN_FORFEIT", "BYE"]);
const BLACK: ReadonlySet<GameResult> = new Set<GameResult>(["BLACK_WIN", "BLACK_WIN_FORFEIT"]);
const LEVEL: ReadonlySet<GameResult> = new Set<GameResult>(["DRAW", "DRAW_FORFEIT", "HALF_POINT_BYE"]);

/** The points of an encounter won, or drawn, without a list of games (byes, the tiebreaks' dummy). */
export function encounterOutcomePoints(outcome: "win" | "draw", config: EncounterConfig): number {
  if (config.scoring !== "GAMES") return config.points[outcome];
  return outcome === "win" ? winsNeeded(config) * config.points.win : config.games * config.points.draw;
}

/** The most points one encounter can give. */
export function maxEncounterPoints(config: EncounterConfig): number {
  if (config.scoring !== "GAMES") return config.points.win;
  return (config.mode === "BEST_OF" ? winsNeeded(config) : config.games) * config.points.win;
}

/** The games of a finished row; a row with an outcome but no games (imported) as its shortest course. */
function gamesOf(row: EncounterRow, config: EncounterConfig): GameResult[] {
  const stored = parseEncounterResults(row.encounterResults);
  if (stored) return stored.filter((g) => g !== "NOT_PLAYED");
  const decided = WHITE.has(row.result) || BLACK.has(row.result);
  return Array.from({ length: decided ? winsNeeded(config) : config.games }, () => row.result);
}

/** One player's table points from a row of an encounter round; 0 while it is open. */
export function encounterPoints(row: EncounterRow, isWhite: boolean, config: EncounterConfig): number {
  const { result } = row;
  if (result === "NOT_PLAYED" || result === "ZERO_POINT_BYE") return 0;
  if (result === "BYE") return encounterOutcomePoints("win", config);
  if (result === "HALF_POINT_BYE") return encounterOutcomePoints("draw", config);
  const { points } = config;
  if (config.scoring !== "GAMES") {
    if (LEVEL.has(result)) return points.draw;
    return (isWhite ? WHITE : BLACK).has(result) ? points.win : points.loss;
  }
  const games = gamesOf(row, config);
  const { won, drawn, lost } = countGames(games);
  // A double forfeit is lost by both.
  const lostByBoth = games.length - won - drawn - lost;
  const [mine, theirs] = isWhite ? [won, lost] : [lost, won];
  return mine * points.win + drawn * points.draw + (theirs + lostByBoth) * points.loss;
}

/** Games won minus games lost of one player; a bye counts as the shortest win. */
export function encounterGameDifference(row: EncounterRow, isWhite: boolean, config: EncounterConfig): number {
  if (row.result === "NOT_PLAYED") return 0;
  if (row.blackPlayerId === null) return row.result === "BYE" ? winsNeeded(config) : 0;
  const { won, lost } = countGames(gamesOf(row, config));
  return isWhite ? won - lost : lost - won;
}

/** A round as the table scores below read it. */
export interface EncounterScoreRound {
  pairingSystem?: string | null;
  pairings: readonly (EncounterRow & { whitePlayerId: string })[];
}

/**
 * The table points before each round of the list and after the last one:
 * entry 0 = everybody on 0, entry n = after n rounds. What the next round is
 * paired by. A round that is no Swiss round keeps the 1 / ½ / 0 of `fallback`.
 */
export function encounterScoreHistory(
  rounds: readonly EncounterScoreRound[],
  tournamentType: string,
  config: EncounterConfig,
  fallback: (result: GameResult, isWhite: boolean) => number,
): Map<string, number>[] {
  const history: Map<string, number>[] = [new Map()];
  for (const round of rounds) {
    const scores = new Map(history[history.length - 1]);
    const swiss = isSwissRound(round, tournamentType);
    const add = (id: string, row: EncounterRow, isWhite: boolean) =>
      scores.set(id, (scores.get(id) ?? 0) + (swiss ? encounterPoints(row, isWhite, config) : fallback(row.result, isWhite)));
    for (const p of round.pairings) {
      add(p.whitePlayerId, p, true);
      if (p.blackPlayerId) add(p.blackPlayerId, p, false);
    }
    history.push(scores);
  }
  return history;
}
