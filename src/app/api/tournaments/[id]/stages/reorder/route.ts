import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { stageReorderSchema, validatePipeline } from "@/lib/validations/stage";
import { loadExistingPipeline, loadPipelineFacts, stagePipelineIsLocked } from "@/lib/stages/pipeline-admin";
import { authed, parseBody, pass, route } from "@/lib/api/route";

/**
 * PUT /api/tournaments/[id]/stages/reorder — rewrite Stage.index for the
 * whole pipeline. docs/plans/multi-stage-pipeline.md §API surface. SETUP-only.
 */
export const PUT = route<{ id: string }>(
  "PUT /api/tournaments/[id]/stages/reorder",
  // 500 → apiError.internalServerError; a stray ZodError → common.validationFailed.
  { ns: "apiError", validation: { ns: "common", key: "validationFailed" } },
  async (request, { id }) => {
    const tApi = await getTranslations("stagesApi");
    const { permission } = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(permission));

    if (await stagePipelineIsLocked(id)) {
      return NextResponse.json({ error: tApi("pipelineLocked") }, { status: 409 });
    }

    const { orderedStageIds } = await parseBody(request, stageReorderSchema, {
      ns: "common",
      key: "validationFailed",
    });

    const existing = await loadExistingPipeline(id);
    const existingIds = new Set(existing.stages.map((s) => s.id));
    const givenIds = new Set(orderedStageIds);
    const isPermutation =
      orderedStageIds.length === existing.stages.length &&
      existingIds.size === givenIds.size &&
      [...existingIds].every((existingId) => givenIds.has(existingId));

    if (!isPermutation) {
      return NextResponse.json({ error: tApi("reorderNotPermutation") }, { status: 400 });
    }

    const byId = new Map(existing.stages.map((s) => [s.id, s]));
    const candidate = orderedStageIds.map((stageId, newIndex) => ({
      ...byId.get(stageId)!,
      index: newIndex,
    }));

    const issues = validatePipeline(candidate, await loadPipelineFacts(id, candidate));
    if (issues.length > 0) {
      return NextResponse.json(
        { error: tApi("pipelineInvalid"), details: issues },
        { status: 400 },
      );
    }

    // Two-phase write, one transaction. `Stage.index` is under
    // `@@unique([tournamentId, index])`, so a straight "write every stage its
    // new index" loop dies on the first swap: setting s1.index = 0 collides
    // with the 0 that s0 still holds. Phase 1 parks every affected stage at a
    // NEGATIVE index (`-(newIndex + 1)`, i.e. -1..-n) — unique among themselves
    // and impossible for a real row to hold, since every index the app ever
    // writes is >= 0 — and phase 2 then writes the final dense indices into the
    // now-vacant 0..n-1 range. A negative parking range is airtight where a
    // "+1000 offset" scheme is not: it cannot collide with a legitimately large
    // existing index.
    await db.$transaction(async (tx) => {
      for (const s of candidate) {
        await tx.stage.update({
          where: { id: s.id },
          data: { index: -(s.index + 1) },
        });
      }
      for (const s of candidate) {
        await tx.stage.update({ where: { id: s.id }, data: { index: s.index } });
      }
    });

    const stages = await db.stage.findMany({
      where: { tournamentId: id },
      orderBy: { index: "asc" },
    });

    return NextResponse.json({ stages });
  },
);
