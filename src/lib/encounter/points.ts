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
import { roundPoints } from "@/lib/match-format/sections";
import { gameWeights, winsNeeded, type EncounterConfig } from "./config";
import { parseEncounterResults, weighGames } from "./games";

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
  return outcome === "win" ? roundPoints(winsNeeded(config) * config.points.win) : roundPoints(totalWeight(config) * config.points.draw);
}

/** The most points one encounter can give. */
export function maxEncounterPoints(config: EncounterConfig): number {
  if (config.scoring !== "GAMES") return config.points.win;
  // With sections a lost light game can lead to more points than the shortest win: the whole encounter is the bound.
  return roundPoints((config.mode === "BEST_OF" && !config.sections ? winsNeeded(config) : totalWeight(config)) * config.points.win);
}

const totalWeight = (config: EncounterConfig) => gameWeights(config).reduce((a, b) => a + b, 0);


/** The weighted games of a finished row; a row with an outcome but no games (imported) as its shortest course. */
function gamesOf(row: EncounterRow, config: EncounterConfig) {
  const stored = parseEncounterResults(row.encounterResults);
  if (stored) return weighGames(stored, gameWeights(config));
  const decided = WHITE.has(row.result) || BLACK.has(row.result);
  return weighGames([row.result], [decided ? winsNeeded(config) : totalWeight(config)]);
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
  const { won, drawn, lost, both } = gamesOf(row, config);
  const [mine, theirs] = isWhite ? [won, lost] : [lost, won];
  return roundPoints(mine * points.win + drawn * points.draw + (theirs + both) * points.loss);
}

/** Games won minus games lost of one player; a bye counts as the shortest win. */
export function encounterGameDifference(row: EncounterRow, isWhite: boolean, config: EncounterConfig): number {
  if (row.result === "NOT_PLAYED") return 0;
  if (row.blackPlayerId === null) return row.result === "BYE" ? winsNeeded(config) : 0;
  const { won, lost } = gamesOf(row, config);
  return roundPoints(isWhite ? won - lost : lost - won);
}
