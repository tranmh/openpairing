import { NextResponse } from "next/server";
import type { StageSlot } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { RoundGenerationContext } from "./context";
import { persistBracketDecided } from "./bracket-decided";
import { persistDoubleElimRound } from "./knockout-double-elim";
import { persistIndividualKnockoutRound, planIndividualKnockoutRound } from "./knockout-individual";
import { persistTeamKnockoutRound, planTeamKnockoutRound } from "./knockout-team";
import { refused, type GenerationPlan, type PlanResult } from "./plan";
import { blockAnswer } from "./block-answer";
import { unsupportedTeamOptionBlock } from "@/lib/blocks/generation";
import { isSystem } from "@/lib/tournament-types";

/**
 * The knockout-specific facts both the team and the individual generator derive
 * from the stage before they branch on "first bracket round vs advance".
 */
export type KnockoutContext = {
  isTeamKo: boolean;
  isDoubleElim: boolean;
  /**
   * StageSlots carrying `entryRank` — i.e. this bracket's roster was
   * materialized by a stage transition and their `seed` order IS the bracket
   * seeding. Empty for a stage-0 (classic) KO tournament.
   */
  stageSeededSlots: StageSlot[];
  isFirstKoRound: boolean;
};

/**
 * ─── Knockout Tournament Flow ─────────────────────────
 *
 * Entry point for KNOCKOUT and KNOCKOUT_TEAM. Establishes the bracket-level
 * facts (format, stage seeding, whether this is the bracket's opening round)
 * and hands off to the team or individual generator.
 */
export async function generateKnockoutRound(
  ctx: RoundGenerationContext,
): Promise<NextResponse> {
  const planned = await planKnockoutRound(ctx);
  if (!planned.ok) return planned.response;
  return persistKnockoutRound(ctx, planned.plan);
}

/** Write a knockout plan with the persist of the generator that made it. */
export function persistKnockoutRound(ctx: RoundGenerationContext, plan: GenerationPlan): Promise<NextResponse> {
  switch (plan.generator) {
    case "complete-bracket":
      return persistBracketDecided(ctx);
    case "knockout-team":
      return persistTeamKnockoutRound(ctx, plan);
    case "knockout-double-elim":
      return persistDoubleElimRound(ctx, plan);
    default:
      return persistIndividualKnockoutRound(ctx, plan);
  }
}

/** The knockout plan: the bracket facts, then the team or individual plan. Reads only. */
export async function planKnockoutRound(ctx: RoundGenerationContext): Promise<PlanResult> {
  const { id, tournament, activeStage, stageSystem, isMultiStage, nextRoundNumber } = ctx;

  const isTeamKo = isSystem(stageSystem, "KNOCKOUT_TEAM");
  // A group plays single elimination.
  const isDoubleElim = !ctx.groupKnockout && tournament.koBracketFormat === "DOUBLE_ELIMINATION";

  if (isTeamKo && isDoubleElim) {
    // The prelude answers it first (explainGenerationBlockers); kept for a
    // caller that plans without the prelude.
    return refused(blockAnswer(unsupportedTeamOptionBlock({ option: "DOUBLE_ELIMINATION" }), id, ctx.t));
  }

  // ─── Stage-seeded bracket (Phase 4) ─────────────────
  // When this KO stage's roster was materialized by a stage transition, its
  // StageSlots carry `entryRank` (the qualifier's rank in the previous
  // stage) and their `seed` order IS the bracket seeding: the qualification
  // already ordered the field, so `tournament.koSeedingMethod` must not
  // re-sort it. A stage-0 KO tournament has no such slots (the implicit
  // stage's slots carry `entryRank = NULL`) and keeps today's behavior
  // exactly — hence the `isMultiStage` gate, which also spares single-stage
  // generation an extra query.
  const stageSeededSlots = isMultiStage
    ? await db.stageSlot.findMany({
        where: { stageId: activeStage.id, entryRank: { not: null } },
        orderBy: { seed: "asc" },
      })
    : [];

  // "The bracket's first round" is not "round number 1" once a
  // qualification precedes it: with continuous global round numbering
  // (plan §Architecture decisions 3) a Swiss→KO tournament opens its
  // bracket at round 4, 6, ... Single-stage KO keeps the literal check so
  // its behavior — including odd states like a restored backup with PENDING
  // rounds — cannot shift.
  const isFirstKoRound = isMultiStage
    ? (await db.round.count({
        where: {
          tournamentId: id,
          stageId: activeStage.id,
          status: { not: "PENDING" },
        },
      })) === 0
    : nextRoundNumber === 1;

  const koCtx: KnockoutContext = {
    isTeamKo,
    isDoubleElim,
    stageSeededSlots,
    isFirstKoRound,
  };

  if (isTeamKo) {
    return planTeamKnockoutRound(ctx, koCtx);
  }
  return planIndividualKnockoutRound(ctx, koCtx);
}
