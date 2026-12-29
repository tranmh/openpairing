import { calculateStandings } from "@/lib/tiebreak/calculator";

/**
 * The cumulative score each player carries *into* the given round, i.e. the
 * standings score after round N-1. Round 1 has no prior round, so every
 * player goes in on 0. Reuses calculateStandings rather than re-summing
 * results so byes / forfeits / pointsForBye are handled identically to the
 * standings table.
 *
 * @returns a Map keyed by playerId → score going into `round`.
 */
export async function scoresGoingIntoRound(
  tournamentId: string,
  round: number,
): Promise<Map<string, number>> {
  if (round <= 1) return new Map();
  const standings = await calculateStandings(tournamentId, round - 1);
  return new Map(standings.rows.map((r) => [r.playerId, r.score]));
}

/**
 * Format a score for inline display next to a rating (e.g. "1" or "1.5").
 * Same function as `formatScore` (proven identical by
 * src/lib/__tests__/score-equivalence.test.ts); kept under this name for its
 * importers.
 */
export { formatScore as formatPoints } from "@/lib/reports/format";
