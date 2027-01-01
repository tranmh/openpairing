/**
 * An encounter in words: the running score "2 : 1" and its single games.
 * Needs only the row, so every list that shows results can call it — a row
 * without single games (an ordinary pairing, a bye) answers null and the
 * list shows its result as before.
 */
import type { GameResult } from "@/generated/prisma/client";
import { roundPoints } from "@/lib/match-format/sections";
import { encounterGameFormats, parseEncounterResults, weighGames } from "./games";

/** 2 → "2", 1.5 → "1½", 0.5 → "½"; a weighted score that is no half stays a decimal number (2.25). */
export function formatHalfPoints(points: number): string {
  if (!Number.isInteger(points * 2)) return String(Math.round(points * 1000) / 1000);
  const whole = Math.floor(points);
  const half = points - whole >= 0.5 ? "½" : "";
  return whole === 0 && half ? half : `${whole}${half}`;
}

/** The score of the games entered so far, 1 / ½ / 0 per game times its weight; null without one. */
export function encounterScore(row: { encounterResults?: unknown }): { white: number; black: number } | null {
  const games = parseEncounterResults(row.encounterResults);
  if (!games?.some((g) => g !== "NOT_PLAYED")) return null;
  const weights = encounterGameFormats(row.encounterResults).map((g) => g.gameWeight ?? 1);
  const { won, drawn, lost } = weighGames(games, weights);
  return { white: roundPoints(won + drawn / 2), black: roundPoints(lost + drawn / 2) };
}

/** "2 : 1", from the side of the row's white player; null for a row without single games. */
export function encounterScoreLabel(row: { encounterResults?: unknown }): string | null {
  const score = encounterScore(row);
  return score && `${formatHalfPoints(score.white)} : ${formatHalfPoints(score.black)}`;
}

/** "2:1" from one player's side (crosstable and progress cells); null for a row without single games. */
export function encounterScoreFor(row: { encounterResults?: unknown }, isWhite: boolean): string | null {
  const score = encounterScore(row);
  if (!score) return null;
  const [own, other] = isWhite ? [score.white, score.black] : [score.black, score.white];
  return `${formatHalfPoints(own)}:${formatHalfPoints(other)}`;
}

/** The entered games in order ("1 - 0, ½ - ½"), worded by the caller's result labels. */
export function encounterGamesLabel(
  row: { encounterResults?: unknown },
  label: (result: GameResult) => string,
): string {
  return (parseEncounterResults(row.encounterResults) ?? [])
    .filter((g) => g !== "NOT_PLAYED")
    .map(label)
    .join(", ");
}
