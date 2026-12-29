import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireConfigPermission } from "@/lib/auth-helpers";
import {
  stageUpdateSchema,
  validatePipeline,
  type StageUpdateInput,
  type TransitionRule,
} from "@/lib/validations/stage";
import type { Stage } from "@/generated/prisma/client";
import { logAudit, userActor } from "@/lib/audit";
import { lockTournamentRow } from "@/lib/rounds/lock";
import { groupCountFromConfig, groupLabelForIndex, syncStageGroups } from "@/lib/stages/groups";
import { getStageNameTranslator } from "@/lib/api/stage-name-translator";
import {
  extractNonPow2,
  groupCountOfConfig,
  isRuleOnlyEdit,
  loadPipelineFacts,
  transitionRuleEditableWhileLocked,
  loadExistingPipeline,
  nonPow2OfConfig,
  stagePipelineIsLocked,
  toNullableJsonInput,
} from "@/lib/stages/pipeline-admin";
import { isSystem, isTeamSystem } from "@/lib/tournament-types";
import { authed, parseBody, pass, route } from "@/lib/api/route";

type Params = { id: string; stageId: string };

/**
 * PATCH/DELETE /api/tournaments/[id]/stages/[stageId].
 * docs/plans/multi-stage-pipeline.md §API surface — both SETUP-only, except
 * the PATCH of a stage's transition rule while the stage after it is PENDING
 * without rounds (`transitionRuleEditableWhileLocked`).
 */
export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/stages/[stageId]",
  // 500 → apiError.internalServerError; a stray ZodError → common.validationFailed.
  { ns: "apiError", validation: { ns: "common", key: "validationFailed" } },
  async (request, { id, stageId }) => {
    const tApi = await getTranslations("stagesApi");
    const { permission, session } = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(permission));

    const stage = await db.stage.findFirst({ where: { id: stageId, tournamentId: id } });
    if (!stage) {
      return NextResponse.json({ error: tApi("stageNotFound") }, { status: 404 });
    }

    // Locked once rounds exist — except the stage's transition rule while the
    // stage after it is PENDING without rounds (review finding 2(c)): the way
    // out a refused close names.
    const locked = await stagePipelineIsLocked(id);
    if (locked && !(await transitionRuleEditableWhileLocked(id, stage))) {
      return NextResponse.json({ error: tApi("pipelineLocked") }, { status: 409 });
    }

    const parsed = await parseBody(request, stageUpdateSchema, { ns: "common", key: "validationFailed" });
    if (locked) return editRuleWhileLocked(id, stage, parsed, session.user.id, tApi);

    // A stage's pairing system is its identity (StageSlot roster, groups,
    // and the eventual stage-engine adapter all key off it) — PATCH can
    // reconfigure a system's options but never swap the system itself.
    if (parsed.config && parsed.config.pairingSystem !== stage.pairingSystem) {
      return NextResponse.json({ error: tApi("stageSystemImmutable") }, { status: 400 });
    }

    const existing = await loadExistingPipeline(id);
    const nextNonPow2 =
      !isSystem(stage.pairingSystem, "PLACEMENT_BRACKET")
        ? undefined
        : parsed.config
          ? nonPow2OfConfig(parsed.config)
          : extractNonPow2(stage.config);

    // A PATCH that carries a config replaces it wholesale (see stageUpdateSchema),
    // so the authored group count comes from the new config; without one the
    // stage keeps whatever its stored config says.
    const nextGroupCount = parsed.config
      ? groupCountOfConfig(parsed.config)
      : groupCountFromConfig(stage.config);

    const candidate = existing.stages.map((s) =>
      s.id === stageId
        ? {
            ...s,
            transitionRule: parsed.transitionRule !== undefined ? parsed.transitionRule : s.transitionRule,
            groupCount: nextGroupCount,
            nonPow2: nextNonPow2,
          }
        : s,
    );

    const issues = validatePipeline(candidate, await loadPipelineFacts(id, candidate));
    if (issues.length > 0) {
      return NextResponse.json(
        { error: tApi("pipelineInvalid"), details: issues },
        { status: 400 },
      );
    }

    const lowestIndex = Math.min(...existing.stages.map((s) => s.index));
    // Labels of groups this PATCH creates are persisted: see
    // src/lib/api/stage-name-translator.ts. Existing groups keep theirs.
    const tStages = await getStageNameTranslator(request.headers);

    const updated = await db.$transaction(async (tx) => {
      const row = await tx.stage.update({
        where: { id: stageId },
        data: {
          ...(parsed.name !== undefined && { name: parsed.name }),
          ...(parsed.rounds !== undefined && { rounds: parsed.rounds }),
          ...(parsed.config !== undefined && { config: parsed.config as Prisma.InputJsonValue }),
          ...(parsed.transitionRule !== undefined && {
            transitionRule: toNullableJsonInput(parsed.transitionRule),
          }),
        },
      });

      // Re-materialize the groups whenever the config was touched: shrinking
      // `groupCount` must drop the surplus groups (and re-snake the roster), and
      // adding it to a previously plain round-robin stage must create them.
      if (parsed.config !== undefined) {
        await syncStageGroups(tx, {
          tournamentId: id,
          stageId,
          groupCount: nextGroupCount,
          teamSystem: isTeamSystem(stage.pairingSystem),
          seedRosterFromField: stage.index === lowestIndex,
          groupLabel: (index) => groupLabelForIndex(index, tStages),
        });
      }

      return row;
    });

    return NextResponse.json(updated);
  },
);

/**
 * The rule edit of a locked pipeline (review finding 2(c)): only the rule's
 * K, per group or not and its seeding (`isRuleOnlyEdit`), the edited
 * pipeline validated like any PATCH, then — under the Tournament row, which
 * every round-creating transaction takes too — the next stage re-checked
 * PENDING without rounds before the write, audited as a settings change of
 * the stage. A close previewed with the old rule answers STALE_PREVIEW (its
 * hash covers the rule).
 */
async function editRuleWhileLocked(
  id: string,
  stage: Stage,
  parsed: StageUpdateInput,
  userId: string,
  tApi: Awaited<ReturnType<typeof getTranslations>>,
) {
  const current = stage.transitionRule as TransitionRule | null;
  if (!isRuleOnlyEdit(current, parsed)) {
    return NextResponse.json({ error: tApi("pipelineLocked") }, { status: 409 });
  }
  const rule = parsed.transitionRule;
  const existing = await loadExistingPipeline(id);
  const candidate = existing.stages.map((s) => (s.id === stage.id ? { ...s, transitionRule: rule } : s));
  const issues = validatePipeline(candidate, await loadPipelineFacts(id, candidate));
  if (issues.length > 0) {
    return NextResponse.json({ error: tApi("pipelineInvalid"), details: issues }, { status: 400 });
  }
  const updated = await db.$transaction(async (tx) => {
    await lockTournamentRow(tx, id);
    if (!(await transitionRuleEditableWhileLocked(id, stage, tx))) return null;
    const row = await tx.stage.update({
      where: { id: stage.id },
      data: { transitionRule: toNullableJsonInput(rule) },
    });
    await logAudit(
      {
        tournamentId: id,
        actor: userActor(userId),
        type: "TOURNAMENT_SETTINGS_UPDATED",
        entity: { type: "Stage", id: stage.id },
        meta: { change: "stageTransitionRule", stageIndex: stage.index, before: current, after: rule },
      },
      tx,
    );
    return row;
  });
  if (!updated) return NextResponse.json({ error: tApi("pipelineLocked") }, { status: 409 });
  return NextResponse.json(updated);
}

export const DELETE = route<Params>(
  "DELETE /api/tournaments/[id]/stages/[stageId]",
  { ns: "apiError" },
  async (_request, { id, stageId }) => {
    const tApi = await getTranslations("stagesApi");
    const { permission } = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(permission));

    const stage = await db.stage.findFirst({ where: { id: stageId, tournamentId: id } });
    if (!stage) {
      return NextResponse.json({ error: tApi("stageNotFound") }, { status: 404 });
    }

    if (await stagePipelineIsLocked(id)) {
      return NextResponse.json({ error: tApi("pipelineLocked") }, { status: 409 });
    }

    const existing = await loadExistingPipeline(id);
    if (existing.stages.length <= 1) {
      return NextResponse.json({ error: tApi("cannotDeleteLastStage") }, { status: 409 });
    }

    const wasTerminal = stage.index === existing.maxIndex;

    // Reindex the survivors to stay dense (Stage.index has no gaps outside
    // playoff mini-stages, which Phase 3 doesn't create — see stage.ts).
    const remaining = existing.stages
      .filter((s) => s.id !== stageId)
      .sort((a, b) => a.index - b.index)
      .map((s, newIndex) => ({ ...s, index: newIndex }));

    // Deleting the current terminal stage frees its predecessor from
    // pointing anywhere — the transitionRule it had was only ever meaningful
    // as "how to enter the stage we just removed", so the new terminal stage
    // must have it cleared. Any other resulting invalidity (e.g. deleting a
    // grouped stage a TOP_K_PER_GROUP rule elsewhere depended on) is not
    // auto-fixed — the deletion is rejected below instead, so the arbiter
    // fixes the dependent transition rule first.
    if (wasTerminal && remaining.length > 0) {
      remaining[remaining.length - 1] = {
        ...remaining[remaining.length - 1],
        transitionRule: null,
      };
    }

    const issues = validatePipeline(remaining);
    if (issues.length > 0) {
      return NextResponse.json(
        { error: tApi("pipelineInvalid"), details: issues },
        { status: 409 },
      );
    }

    await db.$transaction([
      db.stage.delete({ where: { id: stageId } }),
      ...remaining.map((s) =>
        db.stage.update({
          where: { id: s.id },
          data: {
            index: s.index,
            ...(s.transitionRule === null && { transitionRule: toNullableJsonInput(null) }),
          },
        }),
      ),
    ]);

    return NextResponse.json({ ok: true });
  },
);
