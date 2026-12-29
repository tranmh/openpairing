import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { logAudit, userActor } from "@/lib/audit";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { revertTransition } from "@/lib/stages/transition";
import { StageError, isStageError } from "@/lib/stages/types";
import {
  isGuardFailure,
  loadTransitionTarget,
  resolvePlayoffChain,
} from "@/lib/stages/transition-target";
import { stageErrorMessageKey } from "@/lib/stages/stage-error-keys";
import { authed, route } from "@/lib/api/route";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

/**
 * POST /api/tournaments/[id]/stages/[stageId]/reopen
 *
 * Undo a close (docs/plans/multi-stage-pipeline.md §API surface: "undo close
 * while next stage has no rounds"). Drops the next stage's materialized
 * `StageSlot` roster, puts this stage back to ACTIVE and the next one back to
 * PENDING, so the arbiter can fix a result and close again.
 *
 * Hard precondition: the next stage must have **zero rounds**. Once a bracket
 * round exists, its pairings reference the slot roster and the qualifier set is
 * no longer a decision but a played fact — the answer is to delete the round
 * first (the existing round-deletion flow), never to silently unwind it here.
 *
 * **Playoff mini-stages** (Phase 6): if the close inserted a Stichkampf, reopening
 * also deletes that stage and compacts the pipeline's indexes back — its roster came
 * from the very cut that is about to be recomputed. Same precondition: an
 * already-played playoff is a 409 (`reopenPlayoffBlocked`), not a silent unwind.
 *
 * No request body: there is nothing to configure about an undo.
 */
export const POST = route<{ id: string; stageId: string }>(
  "POST /api/tournaments/[id]/stages/[stageId]/reopen",
  {
    ns: "apiError",
    // Stage errors (including the in-transaction re-check's StageError, which
    // rolls the transaction back) are 409s, never 500s.
    onError: async (err) => {
      if (!isStageError(err)) return undefined;
      const tApi = await getTranslations("stagesApi");
      if (err.code === "REOPEN_BLOCKED" || err.code === "PLAYOFF_HAS_ROUNDS") {
        return NextResponse.json(
          {
            code: "STAGE_REOPEN_BLOCKED",
            error: tApi(
              err.code === "PLAYOFF_HAS_ROUNDS" ? "reopenPlayoffBlocked" : "reopenBlocked",
            ),
            details: err.details,
          },
          { status: 409 },
        );
      }
      return NextResponse.json(
        { code: `STAGE_${err.code}`, error: tApi(stageErrorMessageKey(err.code)) },
        { status: 409 },
      );
    },
  },
  async (_request, { id, stageId }) => {
    const tApi = await getTranslations("stagesApi");
    const { session } = authed(await requireTournamentAccess(id));

    // Not `requireActiveAndComplete`: a reopen addresses a stage that is
    // COMPLETED by definition, and the stage currently being played is the one
    // *behind* it.
    const target = await loadTransitionTarget(id, stageId, {
      requireActiveAndComplete: false,
    });
    if (isGuardFailure(target)) {
      return NextResponse.json(
        { code: target.code, error: tApi(target.messageKey) },
        { status: target.status },
      );
    }

    const { tournament, stages, stage, nextStage } = target;

    if (stage.status !== "COMPLETED") {
      return NextResponse.json(
        { code: "STAGE_REOPEN_BLOCKED", error: tApi("reopenBlocked") },
        { status: 409 },
      );
    }

    // A `tieAtCut: "PLAYOFF"` close inserted a Stichkampf between this stage and
    // the one its qualifiers really enter, so "next" (lowest index above mine) is
    // the playoff. Reopening has to undo BOTH: delete the mini-stage — its roster
    // came from the very cut that is about to be recomputed — and drop the partial
    // roster already materialized on the real next stage.
    const { playoff, realNextStage } = resolvePlayoffChain(stages, stage, nextStage);
    if (!realNextStage) {
      // A playoff whose own next stage is gone: the pipeline is broken, and
      // guessing which roster to drop would make it worse.
      return NextResponse.json(
        { code: "STAGE_NO_NEXT_STAGE", error: tApi("pipelineInvalid") },
        { status: 409 },
      );
    }

    if (playoff) {
      const playoffRounds = await db.round.count({
        where: { tournamentId: id, stageId: playoff.id },
      });
      if (playoffRounds > 0) {
        // The Stichkampf has been played into. Its pairings are a played fact, not
        // a decision to unwind here — delete its rounds first, exactly as for a
        // played next stage.
        return NextResponse.json(
          {
            code: "STAGE_REOPEN_BLOCKED",
            error: tApi("reopenPlayoffBlocked"),
            details: { playoffStageId: playoff.id, playoffRounds },
          },
          { status: 409 },
        );
      }
    }

    const nextStageRounds = await db.round.count({
      where: { tournamentId: id, stageId: realNextStage.id },
    });
    if (nextStageRounds > 0) {
      return NextResponse.json(
        {
          code: "STAGE_REOPEN_BLOCKED",
          error: tApi("reopenBlocked"),
          details: { nextStageRounds },
        },
        { status: 409 },
      );
    }

    const result = await db.$transaction(async (tx) => {
      // Re-check INSIDE the transaction. The counts above ran before it opened,
      // and a first round can be generated in that window — dropping the roster
      // (or the playoff) then would orphan the pairings that reference it.
      const nextStageRoundsNow = await tx.round.count({
        where: {
          tournamentId: id,
          stageId: { in: playoff ? [realNextStage.id, playoff.id] : [realNextStage.id] },
        },
      });
      if (nextStageRoundsNow > 0) {
        throw new StageError(
          playoff ? "PLAYOFF_HAS_ROUNDS" : "REOPEN_BLOCKED",
          `Stage ${realNextStage.id}${playoff ? ` / playoff ${playoff.id}` : ""} gained ${nextStageRoundsNow} round(s) between the reopen check and the write`,
          { tournamentId: id, stageId: stage.id, details: { nextStageRoundsNow } },
        );
      }

      const reverted = await revertTransition(tx, {
        stage: { id: stage.id },
        nextStage: { id: realNextStage.id },
        ...(playoff
          ? {
              playoff: {
                id: playoff.id,
                index: playoff.index,
                tournamentId: id,
              },
            }
          : {}),
      });

      await logAudit(
        {
          tournamentId: tournament.id,
          actor: userActor(session.user.id),
          type: "STAGE_REOPENED",
          entity: { type: "Stage", id: stage.id },
          meta: {
            stageIndex: stage.index,
            nextStageId: realNextStage.id,
            nextStageIndex: realNextStage.index,
            slotsRemoved: reverted.slotsRemoved,
            playoffRemoved: reverted.playoffRemoved,
            ...(playoff
              ? { playoffStageId: playoff.id, playoffIndex: playoff.index }
              : {}),
          },
        },
        tx,
      );

      return reverted;
    }, ROUND_WRITE_TX);

    return NextResponse.json({
      ok: true,
      stage: { id: stage.id, status: "ACTIVE" },
      nextStage: { id: realNextStage.id, status: "PENDING" },
      slotsRemoved: result.slotsRemoved,
      playoffRemoved: result.playoffRemoved,
    });
  },
);
