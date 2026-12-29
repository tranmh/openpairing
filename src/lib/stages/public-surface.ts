import type { StagePairingSystem, StageStatus } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { isKnockoutSystem, isRoundRobinSystem, KNOCKOUT_TYPES } from "@/lib/tournament-types";
import { pickActiveStage } from "./active-stage";
import type { SlotEntrantKind } from "./slot-entrant";
import { resolveStageScope, type StageScopeResolution } from "./stage-scope";
import type { StageExecutor } from "./types";

/**
 * Whether the tournament has a knockout bracket to draw: a KNOCKOUT /
 * KNOCKOUT_TEAM tournament, or a pipeline with a knockout stage — a Swiss → KO
 * pipeline, or a tournament converted to knockout mid-event
 * (docs/plans/arbiter-flexibility.md Phase 3), whose `type` stays stage 0's
 * system. The public bracket tab and page, the kiosk bracket view and the
 * bracket JSON decide on this; `getKoBracketSnapshot` then draws the bracket
 * stage's rounds only.
 *
 * A knockout type answers without a query; any other type costs one
 * `stage.count`. `PLACEMENT_BRACKET` stages do not count — the bracket snapshot
 * draws knockout stages only.
 */
export async function hasKnockoutBracket(
  tournament: { id: string; type: string },
  client: StageExecutor = defaultDb,
): Promise<boolean> {
  if (isKnockoutSystem(tournament.type)) return true;
  const knockoutStages = await client.stage.count({
    where: { tournamentId: tournament.id, pairingSystem: { in: [...KNOCKOUT_TYPES] } },
  });
  return knockoutStages > 0;
}

/**
 * The stage read model for the PUBLIC surfaces — public tournament pages and the
 * kiosk (docs/plans/multi-stage-pipeline.md §Public/kiosk).
 *
 * Deliberately NOT `loadStagePipelineSummary` (src/lib/stages/manage-surface.ts):
 * that one resolves the active stage through `resolveActiveStage` and calls a
 * stage engine to decide whether the arbiter's close CTA is due. A public page
 * needs neither, must never pay for an engine call, and must never 500 because a
 * pipeline is inconsistent — an anonymous visitor cannot fix `AMBIGUOUS_ACTIVE_STAGE`.
 * So this loader is pure data plus a total (never-throwing) active-stage guess.
 *
 * **Cost**: exactly one `stage.findMany`, and it short-circuits before building
 * anything when the tournament has ≤ 1 stage — which is every classic tournament
 * after the Phase-1 backfill. `multiStage: false` is the signal every public page
 * uses to render literally nothing new (no tab strip, no stage names in round
 * labels), i.e. the zero-DOM-change guarantee for single-stage tournaments.
 * A single-stage round robin can still be grouped: its pages ask
 * `resolveSingleStageGroups` for the group tables.
 */

export interface PublicStageSummary {
  id: string;
  index: number;
  name: string;
  pairingSystem: StagePairingSystem;
  status: StageStatus;
  isPlayoff: boolean;
  /** Planned rounds (0 = derived, i.e. a bracket stage). */
  plannedRounds: number;
  /** Round numbers of this stage that have pairings, ASC. */
  pairedRoundNumbers: number[];
  /** Round numbers of this stage that are COMPLETED, ASC. */
  completedRoundNumbers: number[];
}

export interface PublicStagePipeline {
  multiStage: boolean;
  stages: PublicStageSummary[];
  /**
   * Best guess at the stage currently on show: the ACTIVE one, else the lowest-index
   * PENDING one, else the last stage. Never throws — see the module doc.
   */
  activeStageId: string | null;
  /**
   * True when the terminal stage is COMPLETED, i.e. when a combined final ranking
   * exists and the "Endstand" tab may be offered. Mirrors
   * `FinalRanking.status === "FINAL"` without loading a single ranking.
   */
  finalRankingAvailable: boolean;
}

/** Shared empty value: one object for every single-stage tournament. */
const SINGLE_STAGE: PublicStagePipeline = {
  multiStage: false,
  stages: [],
  activeStageId: null,
  finalRankingAvailable: false,
};

/** Statuses a round must have to hold pairings a visitor may look at. */
const PAIRED_STATUSES = new Set(["PAIRED", "IN_PROGRESS", "COMPLETED"]);

export async function loadPublicStagePipeline(
  tournamentId: string,
  client: StageExecutor = defaultDb,
): Promise<PublicStagePipeline> {
  const rows = await client.stage.findMany({
    where: { tournamentId },
    orderBy: { index: "asc" },
    select: {
      id: true,
      index: true,
      name: true,
      pairingSystem: true,
      status: true,
      isPlayoff: true,
      rounds: true,
      roundsList: {
        select: { roundNumber: true, status: true },
        orderBy: { roundNumber: "asc" },
      },
    },
  });

  if (rows.length <= 1) return SINGLE_STAGE;

  const stages: PublicStageSummary[] = rows.map((stage) => ({
    id: stage.id,
    index: stage.index,
    name: stage.name,
    pairingSystem: stage.pairingSystem,
    status: stage.status,
    isPlayoff: stage.isPlayoff,
    plannedRounds: stage.rounds,
    pairedRoundNumbers: stage.roundsList
      .filter((round) => PAIRED_STATUSES.has(round.status))
      .map((round) => round.roundNumber),
    completedRoundNumbers: stage.roundsList
      .filter((round) => round.status === "COMPLETED")
      .map((round) => round.roundNumber),
  }));

  // Never throws (see the module doc): several ACTIVE → the first, all
  // COMPLETED → the last. One stage never gets here.
  const active = pickActiveStage(stages, { single: "none", onAmbiguous: "first", onAllCompleted: "last" });

  return {
    multiStage: true,
    stages,
    activeStageId: active?.id ?? null,
    finalRankingAvailable: stages[stages.length - 1].status === "COMPLETED",
  };
}

/** `?stage=final` — the combined-ranking tab, not a stage id. */
export const FINAL_STAGE_PARAM = "final";

export type SelectedStageView =
  | { view: "stage"; stage: PublicStageSummary }
  | { view: "final" }
  | { view: "none" };

/**
 * Resolve a `?stage=` query parameter against the pipeline.
 *
 * An unknown id falls back to the default rather than 404ing: the parameter is a
 * convenience deep link on a page that exists either way, and a stale bookmark
 * (a stage deleted while the pipeline was still in SETUP) must not break it.
 * `?stage=final` is only honoured once the Endstand actually exists, so a link
 * shared mid-tournament degrades to the live stage instead of an empty table.
 */
export function resolveStageView(
  pipeline: PublicStagePipeline,
  param: string | undefined,
  options: { allowFinal?: boolean } = {},
): SelectedStageView {
  if (!pipeline.multiStage) return { view: "none" };

  const allowFinal = options.allowFinal !== false;
  if (param === FINAL_STAGE_PARAM) {
    if (allowFinal && pipeline.finalRankingAvailable) return { view: "final" };
  } else if (param) {
    const match = pipeline.stages.find((stage) => stage.id === param);
    if (match) return { view: "stage", stage: match };
  }

  const fallback =
    pipeline.stages.find((stage) => stage.id === pipeline.activeStageId) ??
    pipeline.stages[pipeline.stages.length - 1];
  return fallback ? { view: "stage", stage: fallback } : { view: "none" };
}

/** The round a stage tab should preselect: last completed, else last paired. */
export function defaultStageRound(stage: PublicStageSummary): number | null {
  return (
    stage.completedRoundNumbers[stage.completedRoundNumbers.length - 1] ??
    stage.pairedRoundNumbers[stage.pairedRoundNumbers.length - 1] ??
    null
  );
}

/** A `StageGroup` as the public pages head its table. */
export interface PublicStageGroup {
  id: string;
  index: number;
  label: string;
}

/**
 * The score-table scope of a pipeline's score stage on the public pages — the
 * standings page and the crosstable page (crosstable and progress table) —
 * mirroring `engines/score-stage.ts` so a public table and the stage ranking the
 * transition cuts from never disagree (docs/plans/open-issues-after-
 * refactoring.md A12):
 *
 *  - a GROUPED stage is one independent table per `StageGroup`, in
 *    `StageGroup.index` order (the groups never played each other, and "rank
 *    1" has to mean "rank 1 of this group");
 *  - an ungrouped stage past index 0 is scoped to its rounds AND its roster —
 *    without the roster filter every eliminated entrant would appear on 0 points;
 *  - ungrouped stage 0 passes NO scope: its rounds are the tournament's first
 *    rounds, so the round filter alone isolates them and its roster is the whole
 *    field (including players who joined after the implicit stage's slots were
 *    written).
 *
 * Not for a bracket stage (its table is the bracket's ranking).
 */
export async function resolvePublicStageScope(
  stage: { id: string; index: number; pairingSystem: StagePairingSystem },
  kind: SlotEntrantKind,
  client: StageExecutor = defaultDb,
): Promise<StageScopeResolution<PublicStageGroup>> {
  // Only the round-robin systems carry StageGroups (as the kiosk and the
  // reports read them): any other stage pays no group query.
  const groups = isRoundRobinSystem(stage.pairingSystem)
    ? await loadPublicStageGroups(stage.id, client)
    : [];
  return resolveWithGroups(stage, groups, kind, client);
}

function loadPublicStageGroups(stageId: string, client: StageExecutor): Promise<PublicStageGroup[]> {
  return client.stageGroup.findMany({
    where: { stageId },
    orderBy: { index: "asc" },
    select: { id: true, index: true, label: true },
  });
}

async function resolveWithGroups(
  stage: { id: string; index: number },
  groups: PublicStageGroup[],
  kind: SlotEntrantKind,
  client: StageExecutor,
): Promise<StageScopeResolution<PublicStageGroup>> {
  const slots = await client.stageSlot.findMany({
    where: { stageId: stage.id },
    orderBy: { seed: "asc" },
    select: { playerId: true, teamId: true, groupId: true },
  });
  return resolveStageScope(stage, slots, groups, {
    kind,
    // Difference to verify (entropy round 2): an empty roster is passed as
    // `entrantIds: []`, which the calculators read as "no filter" — everyone shown.
    onEmptyRoster: "emptyList",
    groups: "perGroup",
    // Difference to verify (entropy round 2): a grouped stage whose groups are
    // all empty falls back to the one ungrouped table, where the engine throws
    // EMPTY_ROSTER and `loadStageStandings` shows no table.
    onAllGroupsEmpty: "ungrouped",
  });
}

/**
 * The group tables of a SINGLE-stage tournament (review finding 2 of A12): the
 * implicit stage of a round robin can be grouped (`groupCount`), and then its
 * public standings and crosstable are one table per group like a pipeline's
 * grouped stage. `loadPublicStagePipeline` shows no stage for one stage, so the
 * pages ask here. `null` without a query for a type that cannot be grouped
 * (only the round-robin systems carry StageGroups), and for a tournament that
 * has several stages (the pipeline path scopes them), no stage, or no groups.
 */
export async function resolveSingleStageGroups(
  tournamentId: string,
  type: StagePairingSystem,
  kind: SlotEntrantKind,
  client: StageExecutor = defaultDb,
): Promise<Extract<StageScopeResolution<PublicStageGroup>, { variant: "grouped" }> | null> {
  if (!isRoundRobinSystem(type)) return null;
  const stages = await client.stage.findMany({
    where: { tournamentId },
    select: { id: true, index: true },
  });
  if (stages.length !== 1) return null;
  const groups = await loadPublicStageGroups(stages[0].id, client);
  if (groups.length === 0) return null;
  const resolved = await resolveWithGroups(stages[0], groups, kind, client);
  return resolved.variant === "grouped" ? resolved : null;
}
