import { maxRoundPoints } from "./round-points";
import type { TournamentContext } from "./types";

/**
 * Koya system: sum of points scored against opponents who have 50%+ score.
 * Per FIDE regulations (C.02.13.4.4). 50 % is half the maximum score —
 * rounds × the win value of the tournament's points system / 2 — so the
 * threshold is the same share on 1/½/0, 2/1/0 and 3/1/0.
 */
export function calculateKoya(
  ctx: TournamentContext,
  playerId: string,
  _params?: Record<string, unknown>,
): number {
  const opponents = ctx.playerOpponents.get(playerId) ?? [];
  if (opponents.length === 0) return 0;

  const totalRounds = ctx.rounds.length;
  if (totalRounds === 0) return 0;

  const threshold = ctx.rounds.reduce((sum, round) => sum + maxRoundPoints(ctx.tournament, round), 0) / 2;
  let sum = 0;

  for (const opp of opponents) {
    const oppScore = ctx.playerScores.get(opp.opponentId) ?? 0;
    if (oppScore >= threshold) {
      sum += opp.score;
    }
  }

  return sum;
}
