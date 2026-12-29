/**
 * The rules a point deduction (`TeamPenalty`, Phase 2b) is written under —
 * one check for the POST and the PUT of the penalty routes (review finding
 * 17):
 * - a team league table only (`hasLeagueTableZones`: a team round robin or
 *   team Swiss; a cup has no table);
 * - no match points under GAME_POINTS_1_HALF_0: a match is worth its board
 *   points there, the board points are the primary score, so a deduction is
 *   given in board points (and lowers the primary score, `rankTeamStandings`);
 * - `fromRound` within the tournament's rounds (the planned rounds, or the
 *   last round there is when more were paired).
 *
 * Pure: no database access.
 */
import { hasLeagueTableZones } from "@/lib/tournament-types";

export type PenaltyRefusal =
  | { key: "penaltyNotATable" }
  | { key: "penaltyMatchPointsBoardScoring" }
  | { key: "penaltyFromRoundOutOfRange"; params: { max: number } };

export function penaltyRefusal(
  tournament: { type: string; pairingsAccordingTo: string; rounds: number },
  lastRoundNumber: number,
  body: { matchPoints: number; fromRound?: number | null },
): PenaltyRefusal | null {
  if (!hasLeagueTableZones(tournament.type)) return { key: "penaltyNotATable" };
  if (tournament.pairingsAccordingTo === "GAME_POINTS_1_HALF_0" && body.matchPoints > 0) {
    return { key: "penaltyMatchPointsBoardScoring" };
  }
  const max = Math.max(tournament.rounds, lastRoundNumber, 1);
  if (body.fromRound != null && body.fromRound > max) return { key: "penaltyFromRoundOutOfRange", params: { max } };
  return null;
}
