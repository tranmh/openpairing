import type { NextResponse } from "next/server";
import type { BlockInstance } from "@/lib/blocks/response";
import { stampPlan } from "@/lib/match-format/stamp";
import { isSystem } from "@/lib/tournament-types";
import { answeredBlock } from "./block-answer";
import type { RoundGenerationContext } from "./context";
import { persistKnockoutRound, planKnockoutRound } from "./knockout";
import { persistManualRound, planManualRound } from "./manual";
import type { GenerationPlan, PlanResult } from "./plan";
import { isRoundAlreadyCreated, roundAlreadyCreatedAnswer } from "./round-already-created";
import { persistPlacementRound, planPlacementRound } from "./placement";
import { persistPlayoffRoundRobinRounds, planPlayoffRoundRobinRounds } from "./playoff-round-robin";
import { persistRoundRobinRounds, planRoundRobinRounds } from "./round-robin";
import { persistRoundRobinTeamRounds, planRoundRobinTeamRounds } from "./rr-team";
import { seatPlanned } from "./seat-plan";
import { persistSwissRound, planSwissRound } from "./swiss";
import { persistSwissTeamRound, planSwissTeamRound } from "./swiss-team";
import { persistWamRounds, planWamRounds } from "./wam";

/**
 * Plan the next round(s) with the generator for the active stage's pairing
 * system (docs/plans/arbiter-flexibility.md, Phase 5): reads, the engine run,
 * the pairing computation — no write.
 *
 * Dispatch is on `activeStage.pairingSystem`, not `tournament.type`: a classic
 * tournament's single stage mirrors its type 1:1 — kept in sync on
 * `convertType` and healed in the prelude for not-yet-started tournaments —
 * so this is behavior-identical for classic tournaments and already correct
 * for a multi-stage pipeline. SWISS is the fallthrough — the prelude's type
 * guard makes it the only remaining system. A hand-made round (`?manual=1`)
 * is one generator for every system (manual.ts).
 *
 * Every game of a match of several formats gets its section (match-format/stamp.ts).
 *
 * The finished plan gets its boards last (seat-plan.ts): one per knockout
 * match, the players' fixed boards respected, the match for third place beside
 * the final. The prelude always loads `fixedBoards`; a context without them keeps
 * the generator's own numbers.
 */
export async function planRoundGeneration(ctx: RoundGenerationContext): Promise<PlanResult> {
  const planned = stampPlan(await planByStageSystem(ctx), ctx.tournament, ctx.activeStage.pairingSystem);
  return ctx.checkOnly || !ctx.fixedBoards ? planned : seatPlanned(planned, ctx.fixedBoards, { tournamentId: ctx.id, stageId: ctx.activeStage?.id, tournament: ctx.tournament });
}

function planByStageSystem(ctx: RoundGenerationContext): Promise<PlanResult> {
  if (ctx.manual) return planManualRound(ctx);
  if (ctx.isPlayoffRoundRobin) return planPlayoffRoundRobinRounds(ctx);
  if (isSystem(ctx.stageSystem, "ROUND_ROBIN")) return planRoundRobinRounds(ctx);
  if (isSystem(ctx.stageSystem, "SWISS_TEAM")) return planSwissTeamRound(ctx);
  if (isSystem(ctx.stageSystem, "RR_TEAM")) return planRoundRobinTeamRounds(ctx);
  if (isSystem(ctx.stageSystem, "WAM")) return planWamRounds(ctx);
  if (ctx.isKnockout) return planKnockoutRound(ctx);
  if (ctx.isPlacement) return planPlacementRound(ctx);
  return planSwissRound(ctx);
}

/**
 * What the generator for the next round would refuse, as its explained block
 * (the readiness GET, altbach-day FINDING-03 / 09 / 24 / 29): the planner in
 * check mode (`checkOnly`: a Swiss system stops before its engine), nothing
 * written. Null when the plan goes through, or when the refusal is not an
 * explained block. Only an engine that finds no pairing (ENGINE_FAILED) is
 * left to the preview and the POST.
 */
export async function checkRoundGeneration(ctx: RoundGenerationContext): Promise<BlockInstance | null> {
  const planned = await planRoundGeneration({ ...ctx, checkOnly: true });
  if (planned.ok) return null;
  return answeredBlock(planned.response) ?? null;
}

/** Write a plan with the persist of the generator that made it. */
export function persistRoundGeneration(ctx: RoundGenerationContext, plan: GenerationPlan): Promise<NextResponse> {
  switch (plan.generator) {
    case "manual":
      return persistManualRound(ctx, plan);
    case "playoff-round-robin":
      return persistPlayoffRoundRobinRounds(ctx, plan);
    case "round-robin":
      return persistRoundRobinRounds(ctx, plan);
    case "swiss-team":
      return persistSwissTeamRound(ctx, plan);
    case "rr-team":
      return persistRoundRobinTeamRounds(ctx, plan);
    case "wam":
      return persistWamRounds(ctx, plan);
    case "placement":
      return persistPlacementRound(ctx, plan);
    case "knockout-individual":
    case "knockout-double-elim":
    case "knockout-team":
    case "complete-bracket":
      return persistKnockoutRound(ctx, plan);
    case "swiss":
      return persistSwissRound(ctx, plan);
    case "swiss-regenerate":
      // A regenerate plan rewrites an existing round: only the regenerate
      // route persists it (the commit's generator check refuses it here).
      throw new Error("a regenerate plan is persisted by the regenerate route");
  }
}

/**
 * Generation without a preview: plan, then persist (what POST /rounds has
 * always done). A concurrent generation that created the same round first
 * makes the persist roll back: answered as the explained 409
 * ROUND_ALREADY_CREATED (round-already-created.ts), for every generator and
 * the round made by hand.
 */
export async function generateRounds(ctx: RoundGenerationContext): Promise<NextResponse> {
  const planned = await planRoundGeneration(ctx);
  if (!planned.ok) return planned.response;
  try {
    return await persistRoundGeneration(ctx, planned.plan);
  } catch (err) {
    if (isRoundAlreadyCreated(err)) return roundAlreadyCreatedAnswer(ctx.id, ctx.t);
    throw err;
  }
}
