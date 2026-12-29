import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { tournamentConvertTypeSchema } from "@/lib/validations/tournament";
import {
  defaultConversionTarget,
  planTypeConversion,
} from "@/lib/tournament-conversion";
import { CONVERSION_ROUND_SELECT } from "@/lib/tournament-conversion-apply";
import { convertBeforeRoundsTx } from "@/lib/tournament-settings/convert-before-rounds";
import { ackSearchParams, acknowledgedBlocks, parseAcknowledgements, pickBlockToAnswer } from "@/lib/blocks/acks";
import { stageSystemForTournamentType } from "@/lib/stages/mapping";
import { createAutoBackup } from "@/lib/backup";
import { logAudit, userActor } from "@/lib/audit";
import { revokeFideMode } from "@/lib/fide-mode";
import { blocked, exit } from "@/lib/api/route";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import type { PutActionContext } from "./context";
import { convertAfterRounds } from "./convert-after-rounds";
import { CONVERSION_REFUSAL_I18N_KEY, resetTiebreaksAudited } from "./shared";

/**
 * PUT { action: "convertType" }: the type conversion. Before round 1 here;
 * once a round was paired, `convertAfterRounds`.
 */
export async function convertType({ id, request, body, authResult, tc, tE, tApi }: PutActionContext): Promise<Response> {
    // Validate before the auto-backup: a malformed request must not leave a
    // backup behind. Without `targetType` the historical toggle applies
    // (SWISS<->ROUND_ROBIN, SWISS_TEAM<->RR_TEAM) so older clients keep
    // working.
    const parsedConvert = tournamentConvertTypeSchema.safeParse(body);
    if (!parsedConvert.success) {
      return NextResponse.json(
        { error: tc("validationFailed"), details: parsedConvert.error.issues },
        { status: 400 },
      );
    }

    const tournament = await db.tournament.findUnique({
      where: { id },
      include: {
        // Only non-PENDING rounds are "started". A TRF import seeds PENDING
        // placeholder rounds before any pairings exist; converting such a
        // tournament is the conversion before round 1.
        roundsList: {
          where: { status: { not: "PENDING" } },
          orderBy: { roundNumber: "asc" },
          select: CONVERSION_ROUND_SELECT,
        },
        players: { select: { id: true, active: true, group: true } },
        teams: { select: { id: true, active: true } },
        // A single implicit stage pairing by another system than the type
        // says (implicitStageTypeMismatch): the conversion plans from it.
        stages: { select: { pairingSystem: true, isPlayoff: true, config: true } },
        _count: { select: { stages: true } },
      },
    });
    if (!tournament) {
      return NextResponse.json({ error: tE("tournamentNotFound") }, { status: 404 });
    }

    // Any other type of the same family (individual / team); the plan
    // resets the source system's settings and seeds the target's creation
    // defaults (src/lib/tournament-conversion.ts).
    const currentType = tournament.type;
    const newType =
      parsedConvert.data.targetType ?? defaultConversionTarget(currentType);
    if (!newType) {
      return NextResponse.json({ error: tApi("invalidTournamentType") }, { status: 400 });
    }

    // Optional one-click switch to the target type's recommended
    // tiebreaks (the config itself never changes implicitly — a Swiss
    // Buchholz setup silently degenerates in a round-robin otherwise).
    const applyRecommendedTiebreaks =
      parsedConvert.data.applyRecommendedTiebreaks === true;

    // Rounds were paired already: the mid-event conversion
    // (docs/plans/arbiter-flexibility.md, Phase 3).
    if (tournament.roundsList.length > 0) {
      return convertAfterRounds({
        request,
        body,
        id,
        tournament,
        newType,
        options: parsedConvert.data,
        session: authResult.session,
        tApi,
      });
    }

    // ── Before round 1 ──
    // Only the single implicit stage mirrors the type. A stage plan and
    // FIDE mode are explained blocks to accept (final review): the plan is
    // replaced by the new type's single stage (nothing was played in it),
    // FIDE mode is revoked (the FIDE break-glass).
    const plan = planTypeConversion(currentType, newType, {
      activePlayerCount: tournament.players.filter((p) => p.active).length,
      fideMode: tournament.fideMode,
      stageCount: tournament._count.stages,
    });
    if (!plan.ok) {
      return NextResponse.json(
        { error: tApi(plan.reason === "BLOCKED" ? "cannotConvertWithRounds" : CONVERSION_REFUSAL_I18N_KEY[plan.reason]) },
        { status: 400 },
      );
    }
    const acks = parseAcknowledgements({
      searchParams: ackSearchParams(request),
      body,
    });
    const open = pickBlockToAnswer(plan.blocks, acks);
    if (open) blocked(open, id);
    const accepted = acknowledgedBlocks(plan.blocks, acks);
    const replacesStagePlan = accepted.some((b) => b.code === "CONVERT_REPLACES_STAGE_PLAN");
    const revokesFideMode = accepted.some((b) => b.code === "CONVERT_FIDE_MODE");

    // After the refusing guards: a refused click leaves no backup behind.
    await createAutoBackup(id, "TYPE_CONVERSION");

    const updated = await db.$transaction(async (tx) => {
      // The lock, the "no started round" re-checks, the writes and the stage
      // sync (src/lib/tournament-settings/convert-before-rounds.ts). A refused
      // outcome is answered here, inside the transaction: the exit rolls back.
      const outcome = await convertBeforeRoundsTx(tx, {
        tournamentId: id,
        data: plan.data,
        discardPendingRounds: plan.discardPendingRounds,
        replacesStagePlan,
      });
      if (!outcome.ok && outcome.reason === "ROUND_STARTED") {
        exit(
          NextResponse.json(
            { error: tApi("cannotConvertWithRounds") },
            { status: 400 },
          ),
        );
      }
      if (!outcome.ok) {
        blocked(
          {
            code: "CONVERT_REPLACES_STAGE_PLAN",
            error: { ns: "tournamentApi", key: "cannotConvertMultiStage" },
            params: { count: outcome.stageCount },
          },
          id,
        );
      }
      const { stagesRemoved } = outcome;
      let t = outcome.tournament;
      // FIDE mode is Swiss-only: an accepted break-glass revokes it for
      // good, committed with the conversion (and answered revoked).
      if (revokesFideMode) {
        t = { ...t, ...(await revokeFideMode(tx, id, userActor(authResult.session), "TYPE_CONVERSION")) };
      }
      // Every conversion is audited — it decides how every later round is
      // paired. In the transaction, so a rolled-back conversion leaves none.
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(authResult.session),
          type: "TOURNAMENT_TYPE_CONVERTED",
          entity: { type: "tournament", id },
          before: { type: currentType, rounds: tournament.rounds },
          after: { type: t.type, rounds: t.rounds, pairingSystem: stageSystemForTournamentType(newType) },
          meta: {
            action: "convertType",
            mode: plan.mode,
            keptRounds: [],
            deletedRounds: [],
            applyRecommendedTiebreaks,
            discardedPendingRounds: plan.discardPendingRounds === true,
            ...(stagesRemoved > 0 ? { stagesRemoved } : {}),
            acknowledged: accepted.map((b) => b.code),
          },
        },
        tx,
      );
      for (const block of accepted) {
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(authResult.session),
            type: "BLOCK_OVERRIDDEN",
            entity: { type: "tournament", id },
            meta: { block: block.code, action: "convertType", ...(block.params ?? {}) },
          },
          tx,
        );
      }
      if (applyRecommendedTiebreaks) {
        await resetTiebreaksAudited(tx, {
          id,
          userId: authResult.session.user.id,
          from: currentType,
          to: newType,
        });
      }
      return t;
    }, TOURNAMENT_WRITE_TX);
    return NextResponse.json(updated);
}
