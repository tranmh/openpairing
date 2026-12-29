import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { loadWamGroupSizes } from "@/lib/wam/group-sizes";
import { loadWamCutGroups } from "@/lib/wam/cut-groups";
import { planTypeConversion } from "@/lib/tournament-conversion";
import type { ConversionRoundRow } from "@/lib/tournament-conversion-apply";
import {
  applyConversionPlan,
  conversionContextFor,
  conversionPlanChanged,
  conversionRoundsUnchanged,
  conversionSource,
  conversionSummary,
  runningOnlineGamesBlock,
  type ConversionOptions,
  type ConversionTournament,
} from "@/lib/tournament-settings/convert-after-rounds";
import type { TournamentType } from "@/generated/prisma/client";
import { ackSearchParams, acknowledgedBlocks, parseAcknowledgements, pickBlockToAnswer } from "@/lib/blocks/acks";
import { getStageNameTranslator } from "@/lib/api/stage-name-translator";
import { stageSystemForTournamentType } from "@/lib/stages/mapping";
import { isGuardFailure, loadTransitionTarget } from "@/lib/stages/transition-target";
import { effectiveTransitionRule, executeTransition, rankStageFromContext } from "@/lib/stages/transition";
import { planStageClose } from "@/lib/stages/close-plan";
import { slotEntrantId } from "@/lib/stages/slot-entrant";
import { createAutoBackup } from "@/lib/backup";
import { logAudit, userActor } from "@/lib/audit";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { entrantKind, isSystem } from "@/lib/tournament-types";
import { revokeFideMode } from "@/lib/fide-mode";
import { lockTournamentRounds } from "@/lib/rounds/lock";
import { blocked, exit } from "@/lib/api/route";
import { ROUND_WRITE_TX, TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import type { Translator } from "./context";
import { CONVERSION_REFUSAL_I18N_KEY, resetTiebreaksAudited } from "./shared";

/**
 * `convertType` once rounds were paired (docs/plans/arbiter-flexibility.md,
 * Phase 3). The planner (`planTypeConversion`) decides what is kept, what is
 * deleted and how the next round is paired; a refusal it cannot accept is an
 * explained block, everything it can accept must be acknowledged first
 * (`acknowledge[]` / `?ack=`). Then: auto-backup, one transaction — every
 * round locked (global lock order), the plan re-made from the rounds as they
 * are under the lock (a result or a round entered meanwhile → 409, nothing
 * written), the writes (tournament-conversion-apply.ts), the round state
 * checked once more after them (a round generated while the Tournament write
 * waited → 409, rolled back), TOURNAMENT_TYPE_CONVERTED and BLOCK_OVERRIDDEN.
 * An appended knockout stage is closed right after when its cut is decided
 * (the stage close machinery); otherwise the arbiter closes it in the stage
 * dialog.
 */
export async function convertAfterRounds(args: {
  request: Request;
  body: unknown;
  id: string;
  tournament: ConversionTournament;
  newType: TournamentType;
  options: ConversionOptions;
  session: Parameters<typeof userActor>[0] & { user: { id: string } };
  tApi: Translator;
}): Promise<Response> {
  const { request, body, id, tournament, newType, options, session, tApi } = args;
  // Paired as the single implicit stage's system when it disagrees with the type.
  const source = conversionSource(tournament);
  const { pairedAs, from } = source;
  // Players who are active or played (altbach-day FINDING-31: a withdrawal
  // after the group phase does not make a group smaller).
  const wamGroupSizes = isSystem(from, "WAM") ? await loadWamGroupSizes(db, id) : [];
  const wamCutGroups = isSystem(from, "WAM") ? await loadWamCutGroups(db, id) : undefined;
  const contextFor = conversionContextFor(tournament, source, options, wamGroupSizes, wamCutGroups);

  const plan = planTypeConversion(tournament.type, newType, contextFor(tournament.roundsList));
  const acks = parseAcknowledgements({
    searchParams: ackSearchParams(request),
    body,
  });
  if (!plan.ok) {
    if (plan.reason === "BLOCKED") blocked(pickBlockToAnswer(plan.blocks, acks) ?? plan.blocks[0], id);
    // A WAM cut per group names the group count (`wamKnockoutCut`).
    const key =
      plan.reason === "CUT_SIZE_INVALID" && plan.params?.groups !== undefined
        ? "convertWamToKnockout"
        : CONVERSION_REFUSAL_I18N_KEY[plan.reason];
    return NextResponse.json(
      { error: tApi(key, plan.params ?? {}), code: plan.reason },
      { status: 400 },
    );
  }
  // Online play: a running or paused game would vanish with its round.
  const running = await runningOnlineGamesBlock(db, id);
  if (running) blocked(running, id);
  // What the arbiter is asked to accept: kept, deleted, the new length.
  const summary = conversionSummary(plan, newType);
  const open = pickBlockToAnswer(plan.blocks, acks);
  if (open) blocked({ ...open, extra: { ...(open.extra ?? {}), conversion: summary } }, id);
  const accepted = acknowledgedBlocks(plan.blocks, acks);

  await createAutoBackup(id, "TYPE_CONVERSION");

  const stageName =
    plan.mode === "append-stage"
      ? (await getStageNameTranslator(request.headers))("presetStageName.knockout")
      : "";
  const stateChanged = () =>
    exit(
      NextResponse.json(
        { error: tApi("convertStateChanged"), code: "CONVERSION_STATE_CHANGED" },
        { status: 409 },
      ),
    );
  const applyRecommendedTiebreaks = options.applyRecommendedTiebreaks === true && plan.mode !== "append-stage";

  const result = await db.$transaction(async (tx) => {
    // Every round, ascending, before the Tournament row (src/lib/rounds/lock.ts).
    await lockTournamentRounds(tx, id);
    // Re-made from the rounds under the lock: a result entered or a round
    // generated while this request waited changes what would be kept or
    // deleted — answer 409 before anything is written.
    const replan = (rows: readonly ConversionRoundRow[]) =>
      planTypeConversion(tournament.type, newType, contextFor(rows));
    if (await conversionPlanChanged(tx, { tournamentId: id, plan, replan })) {
      stateChanged();
    }
    // A game started while this request waited (start-round locks the round).
    const runningNow = await runningOnlineGamesBlock(tx, id);
    if (runningNow) blocked(runningNow, id);

    const applied = await applyConversionPlan(tx, { tournamentId: id, from, plan, stageName });
    const { stages } = applied;
    let t = applied.t;

    // Once more after the writes: a round generated while the Tournament
    // write waited → 409, everything rolled back.
    if (!(await conversionRoundsUnchanged(tx, { tournamentId: id, plan }))) stateChanged();

    // Leaving Swiss in FIDE mode: the accepted break-glass revokes it for
    // good, committed with the conversion (and answered revoked).
    if (accepted.some((b) => b.code === "CONVERT_FIDE_MODE")) {
      t = { ...t, ...(await revokeFideMode(tx, id, userActor(session), "TYPE_CONVERSION")) };
    }

    await logAudit(
      {
        tournamentId: id,
        actor: userActor(session),
        type: "TOURNAMENT_TYPE_CONVERTED",
        entity: { type: "tournament", id },
        before: {
          type: tournament.type,
          rounds: tournament.rounds,
          pairingSystem: stageSystemForTournamentType(from),
        },
        after: { type: t.type, rounds: t.rounds, pairingSystem: stageSystemForTournamentType(newType) },
        meta: {
          action: "convertType",
          mode: plan.mode,
          ...(pairedAs ? { pairedAs } : {}),
          keptRounds: plan.keptRounds,
          deletedRounds: plan.deletedRounds,
          handMadeKept: plan.handMadeKept,
          ...(plan.stage ? { cutSize: plan.stage.cutSize, stageRounds: plan.stage.rounds } : {}),
          applyRecommendedTiebreaks,
          acknowledged: accepted.map((b) => b.code),
        },
      },
      tx,
    );
    for (const block of accepted) {
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "BLOCK_OVERRIDDEN",
          entity: { type: "tournament", id },
          meta: { block: block.code, action: "convertType", ...(block.params ?? {}) },
        },
        tx,
      );
    }
    if (applyRecommendedTiebreaks) {
      await resetTiebreaksAudited(tx, { id, userId: session.user.id, from, to: newType });
    }
    return { t, stages };
  }, TOURNAMENT_WRITE_TX);

  await syncTournamentStatus(id, undefined, { scheduleChanged: true });

  // An appended knockout stage: close stage 0 now when its cut is decided.
  let transitionPending = false;
  if (result.stages) {
    transitionPending = !(await closeAppendedStage(id, result.stages.stageId, session));
  }

  return NextResponse.json({
    ...result.t,
    conversion: { ...summary, ...(plan.mode === "append-stage" ? { transitionPending } : {}) },
  });
}

/**
 * Close the stage a conversion just ended with a knockout cut, through the
 * stage close machinery (the same guards, ranking, cut planner and
 * transition as POST …/stages/[stageId]/close). `false` when the cut is not
 * decided (ties the tiebreaks cannot split, a playoff) or the stage cannot be
 * closed: the arbiter closes it in the stage dialog, which shows the cut.
 */
async function closeAppendedStage(
  id: string,
  stageId: string,
  session: Parameters<typeof userActor>[0],
): Promise<boolean> {
  try {
    const target = await loadTransitionTarget(id, stageId, { requireActiveAndComplete: true });
    if (isGuardFailure(target)) return false;
    const { stage, nextStage, ctx } = target;
    const ranking = await rankStageFromContext(ctx);
    const rule = effectiveTransitionRule(target.rule, ranking, stage.pairingSystem);
    const closePlan = planStageClose({
      stageId: stage.id,
      nextStageId: nextStage.id,
      kind: entrantKind(stage.pairingSystem),
      rule,
      ranking,
    });
    if (!closePlan.ok || closePlan.playoffPlan) return false;
    await db.$transaction(async (tx) => {
      const outcome = await executeTransition(tx, {
        stage: { id: stage.id, status: stage.status, rounds: stage.rounds },
        nextStage: { id: nextStage.id },
        seeding: closePlan.seeding,
      });
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "STAGE_CLOSED",
          entity: { type: "Stage", id: stage.id },
          meta: {
            stageIndex: stage.index,
            nextStageId: nextStage.id,
            nextStageIndex: nextStage.index,
            rule,
            via: "convertType",
            qualifierIds: closePlan.qualified.map((q) => q.entrantId),
            seeding: closePlan.seeding.map((slot) => ({
              seed: slot.seed,
              entryRank: slot.entryRank,
              entrantId: slotEntrantId(slot) ?? undefined,
            })),
            tiesAtCut: closePlan.tiesAtCut,
            arbiterResolvedTie: false,
            slotsCreated: outcome.slotsCreated,
            alreadyApplied: outcome.alreadyApplied,
          },
        },
        tx,
      );
    }, ROUND_WRITE_TX);
    return true;
  } catch (err) {
    // The conversion itself is committed; the stage dialog closes the stage.
    console.warn(`[convertType] automatic close of stage ${stageId} failed:`, err);
    return false;
  }
}
