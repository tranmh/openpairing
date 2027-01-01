import { db } from "@/lib/db";
import { isKnockoutSystem, canHaveStageGroups, isSystem, isTeamSystem } from "@/lib/tournament-types";
import { loadWamGroupScopes } from "@/lib/wam/group-scopes";
import type { StagePairingSystem, StageStatus } from "@/generated/prisma/client";
import type { StandingsScope } from "@/lib/tiebreak/types";
import {
  buildStageRoundLabelData,
  type StageRoundLabelData,
} from "@/lib/stages/round-label";
import { loadStageGroups, pickActiveStage } from "@/lib/stages/active-stage";
import { resolveStageScope } from "@/lib/stages/stage-scope";
import type { KioskStageContext } from "./types";

/** No pipeline (or a single-stage tournament): the snapshots stay as they were. */
const NO_STAGE_CONTEXT: KioskStageResolution = {
  multiStage: false,
  context: {},
  stages: [],
  activeStage: null,
  scope: undefined,
  groups: null,
  roundNumbers: [],
  completedRoundNumbers: [],
};

export interface KioskStageRow {
  id: string;
  index: number;
  name: string;
  pairingSystem: StagePairingSystem;
  status: StageStatus;
  isPlayoff: boolean;
  roundNumbers: number[];
  completedRoundNumbers: number[];
}

/** One `StageGroup` of the stage on show, with its table's scope. */
export interface KioskStageGroupScope {
  id: string;
  index: number;
  label: string;
  scope: StandingsScope;
}

export interface KioskStageResolution {
  multiStage: boolean;
  /** Additive snapshot fields — spread into every snapshot this module builds. */
  context: KioskStageContext;
  stages: KioskStageRow[];
  /** The stage a kiosk shows: ACTIVE, else lowest-index PENDING, else the last. */
  activeStage: KioskStageRow | null;
  /** Standings scope for the active stage (undefined for ungrouped stage 0). */
  scope: StandingsScope | undefined;
  /**
   * A grouped round-robin stage on show: one scope per group with an entrant,
   * `StageGroup.index` ASC — the tables `loadStageStandings` ranks. `null` for
   * an ungrouped stage (and for a grouped one none of whose groups has an
   * entrant: it falls back to `scope`, as the public standings page does).
   */
  groups: KioskStageGroupScope[] | null;
  roundNumbers: number[];
  completedRoundNumbers: number[];
}

/**
 * The scope of the stage on show: one scope per group of a grouped stage (its
 * slots read with their group), else the stage's single scope.
 */
async function resolveKioskStageScope(
  stage: { id: string; index: number; pairingSystem: StagePairingSystem },
  stageGroups: { id: string; index: number; label: string }[],
): Promise<{ scope: StandingsScope | undefined; groups: KioskStageGroupScope[] | null }> {
  const slots =
    stageGroups.length > 0
      ? await db.stageSlot.findMany({
          where: { stageId: stage.id },
          orderBy: { seed: "asc" },
          select: { playerId: true, teamId: true, groupId: true },
        })
      : await db.stageSlot.findMany({
          where: { stageId: stage.id },
          orderBy: { seed: "asc" },
          select: { playerId: true, teamId: true },
        });
  const resolved = resolveStageScope(stage, slots, stageGroups, {
    kind: isTeamSystem(stage.pairingSystem) ? "team" : "individual",
    // Difference to verify (entropy round 2): an empty roster is passed as
    // `entrantIds: []`, which the calculators read as "no filter" — everyone shown.
    onEmptyRoster: "emptyList",
    groups: "perGroup",
    // A grouped stage none of whose groups has an entrant: one table by the
    // ungrouped rule, as the public standings page shows it.
    onAllGroupsEmpty: "ungrouped",
  });
  if (resolved.variant === "grouped") {
    return {
      scope: undefined,
      groups: resolved.groups.map(({ group, scope }) => ({
        id: group.id,
        index: group.index,
        label: group.label,
        scope,
      })),
    };
  }
  return { scope: resolved.scope, groups: null };
}

/**
 * Resolve the pipeline for a kiosk snapshot: which stage is on show, how to scope
 * its standings, and the additive `stages` / `activeStageId` fields.
 *
 * Never throws. A kiosk is an unattended screen in a playing hall — an inconsistent
 * pipeline must degrade to "no stage information", never to a stack trace on the
 * wall. `resolveActiveStage` is deliberately not used for the same reason (it throws
 * AMBIGUOUS_ACTIVE_STAGE / ALL_STAGES_COMPLETED).
 *
 * A thin adapter, not `loadPublicStagePipeline` (stages/public-surface.ts): it picks
 * the same stage by the same rule (`pickActiveStage`) from the same rows, but its
 * `stage.findMany` selects no `rounds` column, and that query is pinned by the
 * kiosk's characterization snapshots (`__tests__/snapshots-characterization.test.ts`).
 */
export async function loadKioskStages(
  tournamentId: string,
  options: {
    /**
     * Read the StageGroups of a round-robin stage on show and scope it per group
     * (`groups`); without it a grouped stage resolves like an ungrouped one.
     */
    groups?: boolean;
  } = {},
): Promise<KioskStageResolution> {
  const rows = await db.stage.findMany({
    where: { tournamentId },
    orderBy: { index: "asc" },
    select: {
      id: true,
      index: true,
      name: true,
      pairingSystem: true,
      status: true,
      isPlayoff: true,
      roundsList: {
        select: { roundNumber: true, status: true },
        orderBy: { roundNumber: "asc" },
      },
    },
  });

  if (rows.length === 0) return NO_STAGE_CONTEXT;
  // A single-stage tournament shows no stage information — but its one stage
  // can be a grouped round robin (`groupCount` on the implicit stage; review
  // finding 2 of A12): then its tables are one per group too. Only a round
  // robin asked for its groups pays the group query.
  if (rows.length === 1) {
    const [only] = rows;
    // A WAM's groups are its players' labels (final review, finding 2).
    if (options.groups && isSystem(only.pairingSystem, "WAM")) {
      const groups = await loadWamGroupScopes(tournamentId, only.id);
      return groups ? { ...NO_STAGE_CONTEXT, groups } : NO_STAGE_CONTEXT;
    }
    if (!options.groups || !canHaveStageGroups(only.pairingSystem)) return NO_STAGE_CONTEXT;
    const stageGroups = await loadStageGroups(only.id);
    if (stageGroups.length === 0) return NO_STAGE_CONTEXT;
    const resolved = await resolveKioskStageScope(only, stageGroups);
    return resolved.groups ? { ...NO_STAGE_CONTEXT, groups: resolved.groups } : NO_STAGE_CONTEXT;
  }

  const stages: KioskStageRow[] = rows.map((stage) => ({
    id: stage.id,
    index: stage.index,
    name: stage.name,
    pairingSystem: stage.pairingSystem,
    status: stage.status,
    isPlayoff: stage.isPlayoff,
    roundNumbers: stage.roundsList
      .filter((r) => r.status !== "PENDING")
      .map((r) => r.roundNumber),
    completedRoundNumbers: stage.roundsList
      .filter((r) => r.status === "COMPLETED")
      .map((r) => r.roundNumber),
  }));

  const activeStage = pickActiveStage(stages, {
    single: "none",
    onAmbiguous: "first",
    onAllCompleted: "last",
  });

  // The stage-scope rule (`stages/stage-scope.ts`): a stage past index 0 needs both
  // the round filter and the roster filter; ungrouped stage 0 needs neither; a
  // grouped stage is one table per group at any index (open issues A12). Only
  // the round-robin systems carry StageGroups (`groupCount`,
  // validations/stage.ts), and only the snapshots that draw a score table ask
  // for them, so no other stage or snapshot pays the group query.
  let scope: StandingsScope | undefined;
  let groups: KioskStageGroupScope[] | null = null;
  if (activeStage && options.groups && isSystem(activeStage.pairingSystem, "WAM")) {
    // A WAM stage (always stage 0): one table per `Player.group` label, else
    // the unscoped stage 0 (final review, finding 2).
    groups = await loadWamGroupScopes(tournamentId, activeStage.id);
  } else if (activeStage) {
    const stageGroups =
      options.groups && canHaveStageGroups(activeStage.pairingSystem)
        ? await loadStageGroups(activeStage.id)
        : [];
    if (stageGroups.length > 0 || activeStage.index > 0) {
      ({ scope, groups } = await resolveKioskStageScope(activeStage, stageGroups));
    }
  }

  return {
    multiStage: true,
    context: {
      stages: stages.map((stage) => ({
        id: stage.id,
        index: stage.index,
        name: stage.name,
        system: stage.pairingSystem,
        status: stage.status,
        isPlayoff: stage.isPlayoff,
      })),
      activeStageId: activeStage?.id ?? null,
      stageId: activeStage?.id ?? null,
      stageName: activeStage?.name ?? null,
    },
    stages,
    activeStage: activeStage ?? null,
    scope,
    groups,
    roundNumbers: activeStage?.roundNumbers ?? [],
    completedRoundNumbers: activeStage?.completedRoundNumbers ?? [],
  };
}

/**
 * Label data for one round of the resolved stage — plain JSON, so the client
 * component renders it with its own translator (`renderStageRoundLabel`).
 */
export function stageLabelFor(
  resolution: KioskStageResolution,
  round: { roundNumber: number; koBracketType?: string | null; koRoundIndex?: number | null; koTiebreakStage?: string | null } | null,
  koTotalRounds: number | null | undefined,
): StageRoundLabelData | null {
  if (!resolution.multiStage || !resolution.activeStage || !round) return null;
  return buildStageRoundLabelData({
    round,
    stage: {
      name: resolution.activeStage.name,
      pairingSystem: resolution.activeStage.pairingSystem,
      isPlayoff: resolution.activeStage.isPlayoff,
    },
    multiStage: true,
    totalRounds: koTotalRounds ?? undefined,
    stageRoundNumbers: resolution.roundNumbers,
  });
}

/**
 * The stage whose bracket is on show: the active one when it is a bracket,
 * else the last bracket stage (a finished knockout stays the interesting
 * picture while a placement play-off runs). Null for a tournament of one stage.
 */
export function bracketStageOf(pipeline: Awaited<ReturnType<typeof loadKioskStages>>) {
  if (!pipeline.multiStage) return null;
  if (pipeline.activeStage && isKnockoutSystem(pipeline.activeStage.pairingSystem)) return pipeline.activeStage;
  return [...pipeline.stages].reverse().find((stage) => isKnockoutSystem(stage.pairingSystem)) ?? null;
}
