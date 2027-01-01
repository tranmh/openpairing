import { directEncounterValues, type Encounter } from "./direct-encounter-rank";
import { maxRoundPoints, rowPoints } from "./round-points";
import { isGameNotPlayed } from "./score";
import { creditsUnplayed } from "./withdrawal";
import type { TournamentContext } from "./types";

/**
 * Direct Encounter (FIDE C.07 art. 6) among the players tied on score and the
 * tiebreaks before it (the calculator passes the group as `groupPlayerIds`).
 *
 * The value is the number of tied players this player is ranked ahead of by
 * direct encounter (`direct-encounter-rank.ts`): with every pair of the group
 * having met, the points scored against each other decide (6.2); in a Swiss
 * tournament, when not all have met, only a player who stays alone on top
 * whatever the missing games give is ranked (6.3); otherwise nobody is
 * separated (0 for all). Forfeits count only in rounds of a schedule (round
 * robin, art. 15.2); a pair that met more than once adds its average (6.1.2).
 * Points are what the standings credit (a withdrawn player's forfeit after
 * the withdrawal: none).
 */
const cache = new WeakMap<TournamentContext, WeakMap<readonly string[], Map<string, number>>>();

export function calculateDirectEncounter(
  ctx: TournamentContext,
  playerId: string,
  params?: Record<string, unknown>,
): number {
  const groupIds = (params?.groupPlayerIds as string[] | undefined) ?? [];
  if (groupIds.length < 2 || !groupIds.includes(playerId)) return 0;

  let byGroup = cache.get(ctx);
  if (!byGroup) {
    byGroup = new WeakMap();
    cache.set(ctx, byGroup);
  }
  let values = byGroup.get(groupIds);
  if (!values) {
    values = groupValues(ctx, groupIds);
    byGroup.set(groupIds, values);
  }
  return values.get(playerId) ?? 0;
}

function groupValues(ctx: TournamentContext, groupIds: readonly string[]): Map<string, number> {
  const group = new Set(groupIds);
  const encounters: Encounter[] = [];
  for (const round of ctx.rounds) {
    for (const p of round.pairings) {
      if (!p.blackPlayerId || !group.has(p.whitePlayerId) || !group.has(p.blackPlayerId)) continue;
      if (p.result === "NOT_PLAYED") continue;
      if (isGameNotPlayed(p.result) && !round.scheduled) continue;
      const credited = (id: string) => creditsUnplayed(p.result, round.roundNumber, ctx.creditCutoffs?.get(id));
      encounters.push({
        a: p.whitePlayerId,
        b: p.blackPlayerId,
        scoresA: [credited(p.whitePlayerId) ? rowPoints(ctx.tournament, round, p, true) : 0],
        scoresB: [credited(p.blackPlayerId) ? rowPoints(ctx.tournament, round, p, false) : 0],
      });
    }
  }
  if (encounters.length === 0) return new Map();
  return directEncounterValues(groupIds, encounters, {
    winValues: [Math.max(...ctx.rounds.map((round) => maxRoundPoints(ctx.tournament, round)))],
    swiss: !ctx.rounds.every((r) => r.scheduled),
  });
}
