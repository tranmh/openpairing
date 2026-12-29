import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { logAudit, userActor } from "@/lib/audit";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import {
  insertPlayoffStage,
  type InsertPlayoffStageResult,
} from "@/lib/stages/playoff";
import { planStageClose } from "@/lib/stages/close-plan";
import { getStageNameTranslator } from "@/lib/api/stage-name-translator";
import {
  computePreviewHash,
  executeTransition,
  rankStageFromContext,
  effectiveTransitionRule,
} from "@/lib/stages/transition";
import { entrantKind } from "@/lib/tournament-types";
import { StageError, isStageError, type StageRanking } from "@/lib/stages/types";
import { stageCloseSchema } from "@/lib/validations/stage";
import {
  isGuardFailure,
  isUniqueViolation,
  loadTransitionTarget,
  PLAYED_ROUND_STATUSES,
} from "@/lib/stages/transition-target";
import { stageErrorMessageKey } from "@/lib/stages/stage-error-keys";
import { slotEntrantId } from "@/lib/stages/slot-entrant";
import { authed, blocked, readJson, route, validate } from "@/lib/api/route";
import { decideStageFideMode, splitStageRequestAcks } from "@/lib/stages/fide-mode-stage";
import { revokeFideMode } from "@/lib/fide-mode";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

/**
 * POST /api/tournaments/[id]/stages/[stageId]/close
 *
 * Confirm a previewed cut and transition (docs/plans/multi-stage-pipeline.md
 * §Transition). One transaction: materialize the next stage's `StageSlot`
 * roster in seed order and flip this stage to COMPLETED.
 *
 * The next stage stays **PENDING** — it becomes ACTIVE when its first round is
 * generated (the rounds route already does that inside the round's own
 * transaction). See the module doc of src/lib/stages/transition.ts.
 *
 * Body (`stageCloseSchema`):
 *  - `previewHash` — the hash of the preview the arbiter looked at. Anything
 *    that changes the standings (a corrected result, a re-run tiebreak) changes
 *    the hash → 409 STALE_PREVIEW, so a close can never transition a field the
 *    arbiter never saw.
 *  - `confirmedQualifierIds?` — manual override. Required to get past an
 *    ARBITER_MUST_RESOLVE cut; re-validated against this stage's own ranking
 *    (right count, all members, no duplicates). Never trusted as given.
 *  - `manualSeedOverrides?` — explicit seed order for the qualifiers; must be a
 *    full permutation of 1..k.
 *
 * Both override forms are recorded in the STAGE_CLOSED audit event.
 *
 * **`tieAtCut: "PLAYOFF"`** (Phase 6) takes a different shape: when the cut
 * boundary is undecidable the response carries `playoffInserted: true` and a
 * `playoff` block instead of a full qualifier roster. A Stichkampf mini-stage was
 * created between this stage and the next one; the definite qualifiers are already
 * seeded on the real next stage and the playoff's own close appends its winners.
 * Sending `confirmedQualifierIds` with the FULL expected count skips the playoff
 * and closes normally — an arbiter must always be able to decide by hand.
 *
 * Who advances, in which seed order, and which 4xx wins when the overrides do
 * not fit is decided by the pure `planStageClose` (src/lib/stages/close-plan.ts);
 * this handler keeps the guards, the ranking, the staleness check, the
 * transaction with its re-check, the audit entries and the response.
 */
export const POST = route<{ id: string; stageId: string }>(
  "POST /api/tournaments/[id]/stages/[stageId]/close",
  {
    // 500 → apiError.internalServerError; a stray ZodError → common.validationFailed.
    ns: "apiError",
    validation: { ns: "common", key: "validationFailed" },
    // Any StageError that escapes the inner catches (including the
    // in-transaction re-check's, which rolls the transaction back) is a 409.
    onError: async (err) => {
      if (!isStageError(err)) return undefined;
      const tApi = await getTranslations("stagesApi");
      return NextResponse.json(
        { code: `STAGE_${err.code}`, error: tApi(stageErrorMessageKey(err.code)) },
        { status: 409 },
      );
    },
  },
  async (request, { id, stageId }) => {
    const tApi = await getTranslations("stagesApi");
    const { session } = authed(await requireTournamentAccess(id));

    const target = await loadTransitionTarget(id, stageId, {
      requireActiveAndComplete: true,
    });
    if (isGuardFailure(target)) {
      return NextResponse.json(
        { code: target.code, error: tApi(target.messageKey) },
        { status: target.status },
      );
    }

    const { tournament, stage, nextStage, ctx } = target;
    // The FIDE break-glass (`breakGlass` / `acknowledge` / `?ack=`) is not part
    // of the strict close schema.
    const { body: closeBody, acks } = splitStageRequestAcks(request, await readJson(request));
    const parsed = validate(stageCloseSchema, closeBody, { ns: "common", key: "validationFailed" });

    // An inserted playoff stage is named in the closing arbiter's stage-name
    // locale (src/lib/api/stage-name-translator.ts).
    const tStages = await getStageNameTranslator(request.headers);
    const kind = entrantKind(stage.pairingSystem);
    const ranking: StageRanking = await rankStageFromContext(ctx);
    // A WAM of one group cuts a per-group rule as its plain top K — the rule
    // the qualifiers preview hashed too.
    const rule = effectiveTransitionRule(target.rule, ranking, stage.pairingSystem);

    // Basis for the in-transaction re-check below: how much played structure the
    // stage had when we computed the cut. Cheap (an indexed count) and enough to
    // detect the two ways the stage can move under us — a new round appearing, or
    // a round leaving PENDING.
    const basisRoundCount = await db.round.count({
      where: {
        tournamentId: id,
        stageId: stage.id,
        status: { in: [...PLAYED_ROUND_STATUSES] },
      },
    });

    // Staleness is checked BEFORE the rule is applied: an undecidable cut
    // (ARBITER_MUST_RESOLVE) must still reject a stale confirmation rather than
    // accept overrides computed against an outdated table.
    const currentHash = computePreviewHash({
      stageId: stage.id,
      nextStageId: nextStage.id,
      rule,
      ranking,
    });
    if (currentHash !== parsed.previewHash) {
      return NextResponse.json(
        { code: "STAGE_STALE_PREVIEW", error: tApi("stalePreview") },
        { status: 409 },
      );
    }

    const plan = planStageClose({
      stageId: stage.id,
      nextStageId: nextStage.id,
      kind,
      rule,
      ranking,
      confirmedQualifierIds: parsed.confirmedQualifierIds,
      manualSeedOverrides: parsed.manualSeedOverrides,
    });
    if (!plan.ok) {
      return NextResponse.json(
        {
          code: plan.code,
          error: plan.messageParams
            ? tApi(plan.messageKey, plan.messageParams)
            : tApi(plan.messageKey),
          ...("details" in plan ? { details: plan.details } : {}),
        },
        { status: plan.status },
      );
    }
    const { qualified, seeding, tiesAtCut, resolvedByArbiter, playoffPlan } = plan;

    // A Stichkampf pairs KNOCKOUT (two tied) or ROUND_ROBIN (three or more):
    // under ACTIVE FIDE mode (Swiss only) the close that would insert it asks
    // the same block as adding such a stage, STAGE_FIDE_MODE; accepted with
    // the FIDE break-glass it revokes FIDE mode in the close's transaction
    // (final review, finding 4(b)). A cut decided by hand inserts none.
    const fide = playoffPlan
      ? decideStageFideMode(tournament.fideMode, [playoffPlan.pairingSystem], acks)
      : { revoke: false };
    if ("open" in fide) blocked(fide.open, id);

    let result;
    try {
      result = await db.$transaction(async (tx) => {
        // ── Decisive re-checks, INSIDE the write transaction ──
        // Every guard above ran on reads taken before this transaction opened. In
        // that window another request can commit: a corrected result, a freshly
        // generated round, or a second arbiter's close. Re-verify the two facts the
        // cut depends on and abort rather than materialize a roster derived from a
        // table that no longer exists.
        const freshStage = await tx.stage.findUnique({
          where: { id: stage.id },
          select: { status: true },
        });
        const roundsNow = await tx.round.count({
          where: {
            tournamentId: id,
            stageId: stage.id,
            status: { in: [...PLAYED_ROUND_STATUSES] },
          },
        });
        if (
          !freshStage ||
          freshStage.status !== stage.status ||
          roundsNow !== basisRoundCount
        ) {
          throw new StageError(
            "STATE_CHANGED",
            `Stage ${stage.id} changed between the qualifier preview and the close (status ${stage.status} -> ${freshStage?.status ?? "gone"}, played rounds ${basisRoundCount} -> ${roundsNow})`,
            { tournamentId: id, stageId: stage.id },
          );
        }

        // Two shapes of close, one transaction either way:
        //
        //  - PLAYOFF needed → insert the Stichkampf mini-stage, materialize the
        //    definite qualifiers on the real next stage, complete this stage.
        //  - otherwise      → the plain transition. `append` when THIS stage is
        //    itself a playoff: its winners join the definite qualifiers already
        //    sitting on the next stage instead of replacing them.
        if (playoffPlan) {
          const inserted = await insertPlayoffStage(tx, {
            tournamentId: id,
            stage: {
              id: stage.id,
              index: stage.index,
              status: stage.status,
              rounds: stage.rounds,
            },
            nextStage: { id: nextStage.id, index: nextStage.index },
            kind,
            plan: playoffPlan,
            definiteSeeding: seeding,
            stageNames: tStages,
          });
          // Accepted: FIDE mode is revoked for good, with the playoff stage.
          if (fide.revoke) await revokeFideMode(tx, id, userActor(session.user.id), "STAGE_SYSTEM");

          await logAudit(
            {
              tournamentId: tournament.id,
              actor: userActor(session.user.id),
              type: "STAGE_CLOSED",
              entity: { type: "Stage", id: stage.id },
              meta: {
                stageIndex: stage.index,
                nextStageId: nextStage.id,
                nextStageIndex: nextStage.index,
                rule,
                previewHash: parsed.previewHash,
                playoffInserted: true,
                playoffStageId: inserted.playoffStageId,
                playoffIndex: inserted.playoffIndex,
                playoffPairingSystem: playoffPlan.pairingSystem,
                playoffEntrantIds: playoffPlan.tiedEntrantIds,
                disputedSeats: playoffPlan.disputedSeats,
                definiteQualifierIds: playoffPlan.definiteQualifierIds,
                tiesAtCut,
                manualSeedOverrides: parsed.manualSeedOverrides ?? null,
                slotsCreated: inserted.definiteSlotsCreated,
                alreadyApplied: inserted.alreadyApplied,
              },
            },
            tx,
          );

          return {
            slotsCreated: inserted.definiteSlotsCreated,
            alreadyApplied: inserted.alreadyApplied,
            playoff: inserted as InsertPlayoffStageResult | null,
          };
        }

        const outcome = await executeTransition(tx, {
          stage: { id: stage.id, status: stage.status, rounds: stage.rounds },
          nextStage: { id: nextStage.id },
          seeding,
          append: stage.isPlayoff,
        });

        await logAudit(
          {
            tournamentId: tournament.id,
            actor: userActor(session.user.id),
            type: "STAGE_CLOSED",
            entity: { type: "Stage", id: stage.id },
            meta: {
              stageIndex: stage.index,
              nextStageId: nextStage.id,
              nextStageIndex: nextStage.index,
              rule,
              previewHash: parsed.previewHash,
              qualifierIds: qualified.map((q) => q.entrantId),
              seeding: seeding.map((slot) => ({
                seed: slot.seed,
                entryRank: slot.entryRank,
                entrantId: slotEntrantId(slot) ?? undefined,
              })),
              tiesAtCut,
              // The two facts an auditor asks first: did a human override the
              // computed cut, and did they override the seed order?
              arbiterResolvedTie: resolvedByArbiter,
              manualSeedOverrides: parsed.manualSeedOverrides ?? null,
              // A playoff's own close APPENDS onto a partially-seeded stage.
              appendedToExistingRoster: stage.isPlayoff,
              slotsCreated: outcome.slotsCreated,
              alreadyApplied: outcome.alreadyApplied,
            },
          },
          tx,
        );

        return { ...outcome, playoff: null as InsertPlayoffStageResult | null };
      }, ROUND_WRITE_TX);
    } catch (err) {
      if (isStageError(err) && err.code === "STATE_CHANGED") {
        return NextResponse.json(
          { code: "STAGE_STATE_CHANGED", error: tApi("stageStateChanged") },
          { status: 409 },
        );
      }
      if (isUniqueViolation(err)) {
        // A concurrent close won the race to seed the next stage's roster.
        return NextResponse.json(
          { code: "STAGE_TRANSITION_CONFLICT", error: tApi("transitionConflict") },
          { status: 409 },
        );
      }
      throw err;
    }

    return NextResponse.json({
      ok: true,
      stage: { id: stage.id, status: "COMPLETED" },
      // Deliberately still PENDING: the next stage activates with its first round.
      nextStage: { id: nextStage.id, status: "PENDING" },
      qualifierIds: qualified.map((q) => q.entrantId),
      seeding,
      slotsCreated: result.slotsCreated,
      alreadyApplied: result.alreadyApplied,
      // Present only when a Stichkampf was inserted. The pipeline's next playable
      // stage is then the playoff, not `nextStage`.
      ...(result.playoff && playoffPlan
        ? {
            playoffInserted: true,
            playoff: {
              id: result.playoff.playoffStageId,
              index: result.playoff.playoffIndex,
              status: "PENDING",
              pairingSystem: playoffPlan.pairingSystem,
              entrantIds: playoffPlan.tiedEntrantIds,
              disputedSeats: playoffPlan.disputedSeats,
              definiteQualifierIds: playoffPlan.definiteQualifierIds,
            },
          }
        : {}),
    });
  },
);
