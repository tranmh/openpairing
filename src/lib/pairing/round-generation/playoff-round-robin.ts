import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  generateRoundRobinSchedule,
  getRoundRobinRoundCount,
} from "@/lib/pairing/round-robin";
import { blockAnswer } from "./block-answer";
import type { RoundGenerationContext } from "./context";
import { persistGeneratedRound } from "./persist-round";
import {
  makePlan,
  plannedRound,
  refused,
  type GenerationPlan,
  type PlanResult,
} from "./plan";

/**
 * ─── Playoff (Stichkampf) round-robin mini-stage ────────────────────
 *
 * A `tieAtCut: "PLAYOFF"` close inserts this stage with EXACTLY the tied
 * entrants on it (src/lib/stages/playoff.ts), so generation is
 * roster-scoped: the field comes from `StageSlot`, never from the
 * tournament's active players — everybody else has already qualified or is
 * out, and pairing them again would be the very bug the
 * STAGE_SYSTEM_NOT_WIRED guard in the prelude exists to prevent.
 *
 * Kept as its own generator rather than as a flag inside the classic
 * ROUND_ROBIN one: that generator is whole-tournament
 * (rrMode scheveningen/simultaneous/manual, `Player.group`, `rrSortOrder`,
 * round numbers straight from the Berger schedule) and threading a roster
 * through it would put a behavior risk on every classic round-robin for the
 * sake of a 3-player tiebreak. Here the semantics are fixed: one Berger
 * cycle, seed order = the closing stage's ranking order, round numbers
 * offset onto the pipeline's continuous numbering.
 */
export async function generatePlayoffRoundRobinRounds(
  ctx: RoundGenerationContext,
): Promise<NextResponse> {
  const planned = await planPlayoffRoundRobinRounds(ctx);
  if (!planned.ok) return planned.response;
  return persistPlayoffRoundRobinRounds(ctx, planned.plan);
}

/** The playoff plan: one Berger cycle over the stage roster, offset onto the pipeline's numbering. Reads only. */
export async function planPlayoffRoundRobinRounds(ctx: RoundGenerationContext): Promise<PlanResult> {
  const { id, activeStage, nextRoundNumber, byeResult } = ctx;

  const playoffSlots = await db.stageSlot.findMany({
    where: { stageId: activeStage.id },
    orderBy: { seed: "asc" },
  });
  const playoffEntrantIds = playoffSlots
    .map((slot) => slot.playerId)
    .filter((id): id is string => id !== null);

  if (playoffEntrantIds.length < 3) {
    // A 2-entrant playoff is a KNOCKOUT stage by construction, so this can
    // only mean the roster was never materialized (or was tampered with).
    return refused(blockAnswer(
      {
        code: "STAGE_ROSTER_UNUSABLE",
        legacyCode: "STAGE_EMPTY_ROSTER",
        error: { ns: "stagesApi", key: "stageEmptyRoster" },
      },
      id,
      ctx.t,
    ));
  }

  const stageRoundsSoFar = await db.round.count({
    where: {
      tournamentId: id,
      stageId: activeStage.id,
      status: { not: "PENDING" },
    },
  });
  if (stageRoundsSoFar > 0) {
    // The whole cycle is materialized in one go, exactly as for a classic
    // round-robin.
    return refused(blockAnswer(
      {
        code: "SCHEDULE_ALREADY_GENERATED",
        error: { ns: "tournamentApi", key: "roundRobinAlreadyGenerated" },
      },
      id,
      ctx.t,
    ));
  }

  const schedule = generateRoundRobinSchedule(playoffEntrantIds.length, 1);
  const totalRounds = getRoundRobinRoundCount(playoffEntrantIds.length, 1);
  // Position (1-based) → entrant, in StageSlot.seed order.
  const positionToEntrant = new Map<number, string>(
    playoffEntrantIds.map((entrantId, i) => [i + 1, entrantId]),
  );

  // Continuous GLOBAL round numbering (plan §Architecture decisions 3):
  // the Berger schedule counts from 1, the pipeline does not.
  const rounds = schedule.map((rrRound) => {
    let boardNumber = 1;
    return plannedRound(
      nextRoundNumber + rrRound.roundNumber - 1,
      {},
      rrRound.pairings.map((pairing) => {
        if (pairing.home === 0 || pairing.away === 0) {
          const realPosition = pairing.home === 0 ? pairing.away : pairing.home;
          return {
            boardNumber: boardNumber++,
            whitePlayerId: positionToEntrant.get(realPosition)!,
            blackPlayerId: null,
            result: byeResult,
          };
        }
        return {
          boardNumber: boardNumber++,
          whitePlayerId: positionToEntrant.get(pairing.home)!,
          blackPlayerId: positionToEntrant.get(pairing.away)!,
          result: "NOT_PLAYED" as const,
        };
      }),
    );
  });
  return makePlan("playoff-round-robin", "cycle", nextRoundNumber, rounds, {
    totalRounds,
    entrants: playoffEntrantIds.length,
  });
}

/** Write a playoff plan: the cycle, the stage's round count, the start. */
export async function persistPlayoffRoundRobinRounds(
  ctx: RoundGenerationContext,
  plan: GenerationPlan,
): Promise<NextResponse> {
  const { activeStage, tournamentRoundsSync } = ctx;
  const totalRounds = plan.data.totalRounds as number;

  const persisted = await persistGeneratedRound(ctx, plan.rounds, {
    placeholder: { kind: "discardLeftover" },
    // `Tournament.rounds` is the WHOLE pipeline's planned length and must not
    // be rewritten from a mini-stage's schedule (see `tournamentRoundsSync`);
    // a playoff only ever exists in a multi-stage pipeline, so this is always
    // a status-only update.
    tournamentStep: { kind: "schedule", set: tournamentRoundsSync(totalRounds) },
    stageRounds: totalRounds,
    // Difference to verify (entropy round 2): no withdrawn re-check — accepted: round 1 is covered by markStageActive's roundOneSeatsAny, a later round has only a millisecond window.
    recheckWithdrawn: "none",
    publish: "schedule",
    audit: {
      meta: {
        mode: "stage-playoff-round-robin",
        entrants: plan.data.entrants as number,
        stageId: activeStage.id,
      },
      // Difference to verify (entropy round 2): no startingOrder — kept: this generator creates round 1 only when every round of the qualifying stage was deleted after its transition; the rounds POST's fallback (auditStartingOrderOverride) records a forced start then (invariants.test.ts).
      startingOrder: false,
    },
  });
  return NextResponse.json(
    persisted.rounds.map((r) => ({
      id: r.id,
      roundNumber: r.roundNumber,
      status: r.status,
    })),
    { status: 201 },
  );
}
