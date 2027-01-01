import type { StageContext } from "../types";

/**
 * Round bookkeeping shared by the round-count-based stage systems (Swiss, RR,
 * WAM). Knockout stages derive their length from the bracket instead — see
 * `knockout-stage.ts`.
 */

/**
 * Planned round count of the stage. `Stage.rounds` is authoritative; 0 means
 * "derived" (knockout / placement), and only then do we fall back to
 * `Tournament.rounds` — which for the single backfilled stage is the same
 * number anyway.
 */
export function plannedStageRounds(ctx: StageContext): number {
  return ctx.stage.rounds > 0 ? ctx.stage.rounds : ctx.tournament.rounds;
}

export async function countCompletedStageRounds(
  ctx: StageContext,
): Promise<number> {
  return ctx.db.round.count({
    where: {
      tournamentId: ctx.tournament.id,
      stageId: ctx.stage.id,
      status: "COMPLETED",
    },
  });
}

/** Highest COMPLETED round number inside this stage, or undefined if none. */
export async function lastCompletedStageRoundNumber(
  ctx: StageContext,
): Promise<number | undefined> {
  if (ctx.live) return undefined;
  const last = await ctx.db.round.findFirst({
    where: {
      tournamentId: ctx.tournament.id,
      stageId: ctx.stage.id,
      status: "COMPLETED",
    },
    orderBy: { roundNumber: "desc" },
    select: { roundNumber: true },
  });
  return last?.roundNumber;
}

/** All planned rounds of the stage played. False when nothing is planned yet. */
export async function allPlannedRoundsComplete(
  ctx: StageContext,
): Promise<boolean> {
  const planned = plannedStageRounds(ctx);
  if (planned <= 0) return false;
  return (await countCompletedStageRounds(ctx)) >= planned;
}
