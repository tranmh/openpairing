import { encounterGameDifference } from "@/lib/encounter/points";
import { creditsUnplayed } from "./withdrawal";
import type { TournamentContext } from "./types";

/**
 * Game difference: games won minus games lost over the encounters of the
 * table (docs/plans/swiss-encounters.md). A bye counts as the shortest win,
 * rounds of ordinary games add nothing, and what a withdrawn player is not
 * credited for in the score is not in the difference either.
 */
export function calculateEncounterGameDifference(
  ctx: TournamentContext,
  playerId: string,
  _params?: Record<string, unknown>,
): number {
  const config = ctx.tournament.encounter;
  if (!config) return 0;
  let difference = 0;
  for (const round of ctx.rounds) {
    if (!round.encounter) continue;
    for (const p of round.pairings) {
      const isWhite = p.whitePlayerId === playerId;
      if (!isWhite && p.blackPlayerId !== playerId) continue;
      if (!creditsUnplayed(p.result, round.roundNumber, ctx.creditCutoffs?.get(playerId))) continue;
      difference += encounterGameDifference(p, isWhite, config);
    }
  }
  return difference;
}
