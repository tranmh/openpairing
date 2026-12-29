import { NextResponse } from "next/server";
import type { RoundGenerationContext } from "./context";
import { makePlan, type PlanResult } from "./plan";
import { completeDecidedBracketStage } from "./stage-support";

/**
 * A decided bracket (knockout, double elimination, placement) has no next
 * round: generating completes the stage, and the tournament when the stage
 * is the pipeline's last one. As a plan it is a round-less outcome, so the
 * preview can say what "create" would do.
 */
export function planBracketDecided(ctx: RoundGenerationContext): PlanResult {
  return makePlan(
    "complete-bracket",
    "decided",
    ctx.nextRoundNumber,
    [],
    {},
    ctx.nextStageAfterActive !== null ? "completeStage" : "completeTournament",
  );
}

/** Complete the decided bracket's stage (and the tournament when it is the last stage). */
export async function persistBracketDecided(ctx: RoundGenerationContext): Promise<NextResponse> {
  return NextResponse.json(
    await completeDecidedBracketStage(ctx.id, ctx.activeStage, ctx.nextStageAfterActive !== null),
    { status: 200 },
  );
}
