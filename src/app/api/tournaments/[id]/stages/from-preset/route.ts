import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { fromPresetSchema, validatePipeline, type PipelineStageInput } from "@/lib/validations/stage";
import { expandPreset } from "@/lib/stages/presets";
import { getStageNameTranslator } from "@/lib/api/stage-name-translator";
import { groupLabelForIndex, syncStageGroups } from "@/lib/stages/groups";
import { nonPow2OfConfig, stagePipelineIsLocked, toNullableJsonInput } from "@/lib/stages/pipeline-admin";
import { isTeamSystem } from "@/lib/tournament-types";
import { errorResponse } from "@/lib/api-error";
import { decideStageFideMode, splitStageRequestAcks } from "@/lib/stages/fide-mode-stage";
import { revokeFideMode } from "@/lib/fide-mode";
import { userActor } from "@/lib/audit";
import { authed, blocked, pass, readJson, route, validate } from "@/lib/api/route";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

/**
 * POST /api/tournaments/[id]/stages/from-preset — expand a named preset
 * (docs/plans/multi-stage-pipeline.md §API surface) into a full stage
 * pipeline via src/lib/stages/presets.ts.
 *
 * DESTRUCTIVE: replaces every existing Stage (and, via cascade, every
 * StageGroup/StageSlot) of this tournament — same "start over" semantics as
 * picking a different tournament type before anything has been generated.
 * SETUP-only and blocked the moment any round exists, same guard as the rest
 * of the stage CRUD surface.
 */
export const POST = route<{ id: string }>(
  "POST /api/tournaments/[id]/stages/from-preset",
  // 500 → apiError.internalServerError; a stray ZodError → common.validationFailed.
  { ns: "apiError", validation: { ns: "common", key: "validationFailed" } },
  async (request, { id }) => {
    const tE = await getTranslations("apiError");
    const tApi = await getTranslations("stagesApi");
    // Stage names and group labels are persisted data: named in the
    // x-openpairing-name-locale header's locale when one is sent (the MCP
    // dispatcher always sends it — the client's explicit locale, else the app
    // default), else in the request's UI locale (browsers). Messages above stay
    // in the request locale. See src/lib/api/stage-name-translator.ts.
    const tStages = await getStageNameTranslator(request.headers);
    const { permission, session } = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(permission));

    if (await stagePipelineIsLocked(id)) {
      return NextResponse.json({ error: tApi("pipelineLocked") }, { status: 409 });
    }

    // The FIDE break-glass rides on the body (`breakGlass`, `acknowledge`)
    // or the query (`?ack=`); the preset schema itself is strict.
    const { body, acks } = splitStageRequestAcks(request, await readJson(request));
    const parsed = validate(fromPresetSchema, body, { ns: "common", key: "validationFailed" });

    const drafts = expandPreset(parsed.preset, (key) => tStages(key), {
      registrationCount: parsed.registrationCount,
      totalRounds: parsed.totalRounds,
    });

    // Defensive only: src/lib/stages/__tests__/presets.test.ts pins that
    // expandPreset always returns a pipeline validatePipeline accepts. A
    // failure here means a regression in presets.ts, not bad user input.
    const candidate: PipelineStageInput[] = drafts.map((d, i) => ({
      index: i,
      pairingSystem: d.pairingSystem,
      transitionRule: d.transitionRule,
      groupCount: d.groupCount,
      nonPow2: nonPow2OfConfig(d.config),
    }));
    if (validatePipeline(candidate).length > 0) {
      return errorResponse(500, tE("internalServerError"), {
        route: "POST /api/tournaments/[id]/stages/from-preset",
      });
    }

    // FIDE mode allows the Swiss system only: a preset with another system
    // is the FIDE break-glass (STAGE_FIDE_MODE, src/lib/stages/fide-mode-stage.ts).
    const tournament = await db.tournament.findUnique({ where: { id }, select: { fideMode: true } });
    const fide = decideStageFideMode(tournament?.fideMode, drafts.map((d) => d.pairingSystem), acks);
    if ("open" in fide) blocked(fide.open, id);

    const stages = await db.$transaction(async (tx) => {
      await tx.stage.deleteMany({ where: { tournamentId: id } });

      const created = [];
      for (let i = 0; i < drafts.length; i++) {
        const draft = drafts[i];
        const stage = await tx.stage.create({
          data: {
            tournamentId: id,
            index: i,
            name: draft.name,
            pairingSystem: draft.pairingSystem,
            rounds: draft.rounds,
            config: draft.config as Prisma.InputJsonValue,
            transitionRule: toNullableJsonInput(draft.transitionRule),
          },
        });

        // Groups + (for the pipeline's first stage) a snake-assigned roster. The
        // roster is a PREVIEW at this point: `from-preset` usually runs before
        // the players are registered, so it may materialize zero slots. The
        // rounds route rebuilds and re-assigns it when the first round is
        // generated, which is the moment the field is actually final.
        await syncStageGroups(tx, {
          tournamentId: id,
          stageId: stage.id,
          groupCount: draft.groupCount ?? 0,
          teamSystem: isTeamSystem(draft.pairingSystem),
          seedRosterFromField: i === 0,
          groupLabel: (index) => groupLabelForIndex(index, tStages),
        });

        created.push(stage);
      }

      // Reconcile `Tournament.rounds` with the pipeline we just wrote.
      // `Stage.rounds` bounds generation inside a stage, but `Tournament.rounds`
      // is still the tournament-wide planned length (schedules, reports, the
      // wizard's round-count field) — and with continuous global round numbering
      // the pipeline's total is the SUM of its stages' planned rounds (a KO
      // stage's draft already carries log2(k), see src/lib/stages/presets.ts).
      // Leaving the two to disagree is what deadlocked a preset pipeline: the
      // rounds route's `tournamentRoundsLimit` guard refused to open the bracket
      // because the tournament was "already at its last round".
      const totalPlannedRounds = drafts.reduce((sum, d) => sum + d.rounds, 0);
      if (totalPlannedRounds > 0) {
        await tx.tournament.update({
          where: { id },
          data: { rounds: totalPlannedRounds },
        });
      }
      // Accepted: FIDE mode is revoked for good, with the pipeline.
      if (fide.revoke) await revokeFideMode(tx, id, userActor(session), "STAGE_SYSTEM");

      return created;
    }, ROUND_WRITE_TX);

    return NextResponse.json({ stages }, { status: 201 });
  },
);
