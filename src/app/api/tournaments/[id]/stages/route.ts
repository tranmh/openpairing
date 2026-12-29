import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireTournamentReadAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { stageCreateSchema, validatePipeline, type PipelineStageInput } from "@/lib/validations/stage";
import { groupLabelForIndex, syncStageGroups } from "@/lib/stages/groups";
import { getStageNameTranslator } from "@/lib/api/stage-name-translator";
import {
  groupCountOfConfig,
  loadExistingPipeline,
  nonPow2OfConfig,
  stagePipelineIsLocked,
  loadPipelineFacts,
  toNullableJsonInput,
} from "@/lib/stages/pipeline-admin";
import { isTeamSystem } from "@/lib/tournament-types";
import { decideStageFideMode, splitStageRequestAcks } from "@/lib/stages/fide-mode-stage";
import { revokeFideMode } from "@/lib/fide-mode";
import { userActor } from "@/lib/audit";
import { authed, blocked, pass, readJson, route, validate } from "@/lib/api/route";

type Params = { id: string };

/**
 * GET/POST /api/tournaments/[id]/stages — Stage CRUD list + create.
 * docs/plans/multi-stage-pipeline.md §API surface.
 */
export const GET = route<Params>(
  "GET /api/tournaments/[id]/stages",
  { ns: "apiError" },
  async (_request, { id }) => {
    // Read-only surface: a foreign ARBITER may view the pipeline of any
    // tournament, same as every other tournament-dashboard GET.
    authed(await requireTournamentReadAccess(id));

    const stages = await db.stage.findMany({
      where: { tournamentId: id },
      orderBy: { index: "asc" },
      include: {
        groups: {
          orderBy: { index: "asc" },
          include: { _count: { select: { slots: true } } },
        },
        _count: { select: { slots: true, roundsList: true } },
      },
    });

    return NextResponse.json({ stages });
  },
);

export const POST = route<Params>(
  "POST /api/tournaments/[id]/stages",
  // 500 → apiError.internalServerError; a stray ZodError → common.validationFailed.
  { ns: "apiError", validation: { ns: "common", key: "validationFailed" } },
  async (request, { id }) => {
    const tApi = await getTranslations("stagesApi");
    const { permission, session } = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(permission));

    if (await stagePipelineIsLocked(id)) {
      return NextResponse.json({ error: tApi("pipelineLocked") }, { status: 409 });
    }

    // The FIDE break-glass rides on the body (`breakGlass`, `acknowledge`)
    // or the query (`?ack=`); the stage schema itself is strict.
    const { body, acks } = splitStageRequestAcks(request, await readJson(request));
    const parsed = validate(stageCreateSchema, body, { ns: "common", key: "validationFailed" });

    const existing = await loadExistingPipeline(id);
    const newIndex = existing.maxIndex + 1;
    const groupCount = groupCountOfConfig(parsed.config);
    // Group labels are persisted: see src/lib/api/stage-name-translator.ts.
    const tStages = await getStageNameTranslator(request.headers);
    const candidate: PipelineStageInput[] = [
      ...existing.stages,
      {
        index: newIndex,
        pairingSystem: parsed.config.pairingSystem,
        transitionRule: parsed.transitionRule,
        // The authored `config.groupCount`, not a hardcoded 0: the StageGroup
        // rows are materialized in the same transaction below, and a pipeline
        // check that disagreed with them would reject a valid grouped stage
        // (`topKPerGroupRequiresGroups`) or accept a non-power-of-two KO entry.
        groupCount,
        nonPow2: nonPow2OfConfig(parsed.config),
      },
    ];

    const issues = validatePipeline(candidate, await loadPipelineFacts(id, candidate));
    if (issues.length > 0) {
      return NextResponse.json(
        { error: tApi("pipelineInvalid"), details: issues },
        { status: 400 },
      );
    }

    // FIDE mode allows the Swiss system only: another system is the FIDE
    // break-glass (STAGE_FIDE_MODE, src/lib/stages/fide-mode-stage.ts).
    const tournament = await db.tournament.findUnique({ where: { id }, select: { fideMode: true } });
    const fide = decideStageFideMode(tournament?.fideMode, [parsed.config.pairingSystem], acks);
    if ("open" in fide) blocked(fide.open, id);

    const created = await db.$transaction(async (tx) => {
      const stage = await tx.stage.create({
        data: {
          tournamentId: id,
          index: newIndex,
          name: parsed.name,
          pairingSystem: parsed.config.pairingSystem,
          rounds: parsed.rounds,
          config: parsed.config as Prisma.InputJsonValue,
          transitionRule: toNullableJsonInput(parsed.transitionRule),
        },
      });

      await syncStageGroups(tx, {
        tournamentId: id,
        stageId: stage.id,
        groupCount,
        teamSystem: isTeamSystem(parsed.config.pairingSystem),
        // Only the pipeline's first stage draws its roster from the tournament's
        // field; an appended stage is fed by the preceding stage's cut.
        seedRosterFromField: newIndex === 0,
        groupLabel: (index) => groupLabelForIndex(index, tStages),
      });

      // Accepted: FIDE mode is revoked for good, with the stage (Tournament row last).
      if (fide.revoke) await revokeFideMode(tx, id, userActor(session), "STAGE_SYSTEM");

      return stage;
    });

    return NextResponse.json(created, { status: 201 });
  },
);
