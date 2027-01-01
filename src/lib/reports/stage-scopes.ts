/**
 * Stage scopes of the dashboard's whole-tournament score reports (crosstable,
 * progress table) for a multi-stage pipeline.
 *
 * Round numbers are continuous across stages, so a report that reads every
 * completed round folds a later stage's games — e.g. the bracket of a knockout
 * stage a mid-event conversion appended (docs/plans/arbiter-flexibility.md
 * Phase 3), where `tournament.type` stays stage 0's system — into the first
 * stage's table. The reports therefore print one table per SCORE stage, scoped
 * exactly like the public crosstable page
 * (`src/app/public/tournaments/[slugOrId]/crosstable/page.tsx`): its completed
 * rounds up to its last one, and — past index 0 — its roster (`StageSlot`). A
 * bracket stage gets no crosstable (the bracket is its readable artefact); the
 * progress report prints its bracket progress table (`loadReportProgressStages`,
 * F-C3).
 *
 * A tournament whose rounds all belong to one stage answers `null` without a
 * query: unscoped reading is then exactly that stage's, and a classic
 * tournament's reports stay as they were — unless that stage may be GROUPED.
 *
 * A grouped round-robin stage (`StageGroup`s; only ROUND_ROBIN and RR_TEAM
 * carry them, `groupCount` in validations/stage.ts) prints one table per group
 * at any index (open issues A12): its groups never played each other, so one
 * table across them would rank entrants by games against different opponents.
 * The groups are scoped exactly like `loadStageStandings` and the public
 * pages (`resolveStageScope`, `groups: "perGroup"`, `StageGroup.index` order,
 * a group without an entrant skipped; none with one → the ungrouped rule). A
 * pipeline in its group phase (GROUPS_TO_KO before the knockout's first round)
 * has all its rounds in the grouped stage 0, so for a round-robin tournament
 * whose rounds carry a stage the loaders read the stages once
 * (`mayBeGroupedStage`): a stage that turns out grouped is printed per group —
 * a pipeline's, and the implicit stage of a single-stage round robin (review
 * finding 2 of A12), whose header then leaves the stage name out (`implicit`);
 * anything else stays classic.
 *
 * Each stage's table carries its own header (`reportHeaderForStage`): the stage
 * name after the tournament name, the stage's system as the type line — and a
 * group's table the group's label after it (`reportHeaderForGroup`).
 *
 * A WAM stage is grouped too (final review, finding 2): its groups are the
 * `Player.group` labels, no `StageGroup` rows (`loadWamGroupScopes`, two or
 * more labels; WAM group order). It is always stage 0 — of a WAM → knockout
 * pipeline, or the implicit stage of a plain WAM — and its tables are the WAM
 * group tables (`loadGroupStandings`, ./group-standings.ts), as the dashboard,
 * the public pages and the stage engine rank them.
 *
 * The standings reports (standings, standings 2-col) print the first stage's
 * table only (`loadReportFirstStage`), one per group when it is grouped — the
 * dashboard standings page reads the same loader and prints the same tables. The
 * prize list follows the pipeline's final ranking, or — while it is played —
 * the current score stage's table (./prize-list.ts).
 */
import { db } from "@/lib/db";
import {
  isBracketSystem,
  canHaveStageGroups,
  isSystem,
  isTeamSystem,
  isTournamentType,
} from "@/lib/tournament-types";
import type { StagePairingSystem, TournamentType } from "@/generated/prisma/client";
import type { StandingsScope } from "@/lib/tiebreak/types";
import { loadStageGroups } from "@/lib/stages/active-stage";
import { resolveStageScope } from "@/lib/stages/stage-scope";
import { loadCompletedRounds } from "@/lib/stages/completed-rounds";
import { loadWamGroupScopes } from "@/lib/wam/group-scopes";
import type { ReportTournamentInfo } from "./types";

/** One group of a grouped stage: its own table, scoped to its entrants on the stage's rounds. */
export interface ReportStageGroup {
  id: string;
  index: number;
  label: string;
  scope: StandingsScope;
}

export interface ReportScoreStage {
  id: string;
  index: number;
  name: string;
  pairingSystem: StagePairingSystem;
  /** Last COMPLETED round of the stage (the table's round filter). */
  lastRound: number;
  /** Roster + round scope for a stage past index 0; undefined for stage 0. */
  scope: StandingsScope | undefined;
  /**
   * A grouped stage: one table per group, `StageGroup.index` order (`scope`
   * is then unused); `null` for an ungrouped one.
   */
  groups: ReportStageGroup[] | null;
  /**
   * The implicit stage of a single-stage tournament (a grouped round robin,
   * review finding 2 of A12): its name is not printed in the report header.
   */
  implicit?: true;
}

/** The round fields this decision reads (the reports page's `roundsList`). */
export interface ReportStageRound {
  roundNumber: number;
  status: string;
  stageId: string | null;
}

/**
 * Whether the rounds belong to more than one stage — the only case in which a
 * whole-tournament score report needs stage scoping. Synchronous and query-free,
 * so a classic tournament's report renders exactly as before.
 */
export function spansSeveralStages(rounds: readonly ReportStageRound[]): boolean {
  const stageIds = new Set(
    rounds.map((round) => round.stageId).filter((id): id is string => Boolean(id)),
  );
  return stageIds.size > 1;
}

/**
 * Whether the rounds may belong to a grouped stage although they span one
 * stage: a round-robin tournament (ROUND_ROBIN, RR_TEAM — the only systems
 * with StageGroups) or a WAM (groups by `Player.group`) whose rounds carry a
 * stage, e.g. GROUPS_TO_KO or WAM → knockout in its group phase. Synchronous
 * and query-free: every other classic tournament renders exactly as before;
 * for these the loaders read the stages to decide.
 */
export function mayBeGroupedStage(
  type: TournamentType | undefined,
  rounds: readonly ReportStageRound[],
): boolean {
  return (
    type !== undefined &&
    !spansSeveralStages(rounds) &&
    (canHaveStageGroups(type) || isSystem(type, "WAM")) &&
    rounds.some((round) => Boolean(round.stageId))
  );
}

/** Whether a report must ask the stage loaders before it prints (several stages, or maybe a grouped one). */
export function needsStageScopes(
  type: TournamentType | undefined,
  rounds: readonly ReportStageRound[],
): boolean {
  return spansSeveralStages(rounds) || mayBeGroupedStage(type, rounds);
}

/**
 * The scope of one score stage: its groups (a grouped round-robin stage, any
 * index), else — past index 0 — its roster. Same rule and options as the
 * public pages (`resolvePublicStageScope`): an empty roster passes
 * `entrantIds: []`, a grouped stage none of whose groups has an entrant falls
 * back to the ungrouped rule.
 */
async function resolveReportStageScope(
  tournamentId: string,
  stage: {
    id: string;
    index: number;
    pairingSystem: StagePairingSystem;
  },
): Promise<Pick<ReportScoreStage, "scope" | "groups">> {
  // A WAM stage (always stage 0): its `Player.group` labels, else one
  // unscoped table as before.
  if (isSystem(stage.pairingSystem, "WAM")) {
    return { scope: undefined, groups: await loadWamGroupScopes(tournamentId, stage.id) };
  }
  const groups = canHaveStageGroups(stage.pairingSystem) ? await loadStageGroups(stage.id) : [];
  if (stage.index === 0 && groups.length === 0) return { scope: undefined, groups: null };
  const slots = await db.stageSlot.findMany({
    where: { stageId: stage.id },
    orderBy: { seed: "asc" },
    select: groups.length > 0 ? { playerId: true, teamId: true, groupId: true } : { playerId: true, teamId: true },
  });
  const resolved = resolveStageScope(stage, slots, groups, {
    kind: isTeamSystem(stage.pairingSystem) ? "team" : "individual",
    // Difference to verify (entropy round 2): an empty roster is passed as
    // `entrantIds: []`, which the calculators read as "no filter" — everyone shown.
    onEmptyRoster: "emptyList",
    groups: "perGroup",
    // A grouped stage none of whose groups has an entrant (the assignment never
    // ran): one table, by the ungrouped rule — as the public pages and the kiosk.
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
 * The table rounds of a stage (Phase 3 review finding 2): its completed
 * rounds — and, for a team round robin stage of a league season, the rounds
 * with a decided match (`loadCompletedRounds`, the one loader of every table
 * surface). Only a team round robin stage pays the query.
 */
async function stageTableRounds(
  tournamentId: string,
  stage: { id: string; pairingSystem: StagePairingSystem },
  rounds: readonly ReportStageRound[],
): Promise<number[]> {
  if (isSystem(stage.pairingSystem, "RR_TEAM")) {
    return (await loadCompletedRounds(tournamentId, stage.id, db, { type: stage.pairingSystem })).map((r) => r.roundNumber);
  }
  return rounds.filter((round) => round.stageId === stage.id && round.status === "COMPLETED").map((round) => round.roundNumber);
}

/**
 * The one stage of a round-robin tournament whose rounds span one stage, when
 * the tournament is a pipeline (more than one stage) and that stage is
 * grouped; else `null` (the classic reading).
 */
async function loadGroupedSingleStage(
  tournamentId: string,
  rounds: readonly ReportStageRound[],
): Promise<ReportScoreStage | null> {
  const stageId = rounds.find((round) => round.stageId)?.stageId;
  const stages = await db.stage.findMany({
    where: { tournamentId },
    orderBy: { index: "asc" },
    select: { id: true, index: true, name: true, pairingSystem: true },
  });
  const stage = stages.find((s) => s.id === stageId);
  // A single-stage tournament can be grouped too (review finding 2 of A12):
  // its implicit stage takes `groupCount` like a pipeline's round robin; a
  // WAM's groups are its players' labels (final review, finding 2).
  if (!stage || !(canHaveStageGroups(stage.pairingSystem) || isSystem(stage.pairingSystem, "WAM"))) return null;
  const { scope, groups } = await resolveReportStageScope(tournamentId, stage);
  if (!groups) return null;
  const completed = await stageTableRounds(tournamentId, stage, rounds);
  return {
    ...stage,
    lastRound: completed.length > 0 ? Math.max(...completed) : 0,
    scope,
    groups,
    ...(stages.length === 1 ? { implicit: true as const } : {}),
  };
}

/**
 * The score stages a pipeline's crosstable / progress report prints, `index`
 * ASC, each with at least one completed round. `null` when the rounds span at
 * most one stage (classic tournament: read unscoped as before) — unless that
 * one stage is a pipeline's grouped stage (`type` given, `mayBeGroupedStage`):
 * then that stage alone, with its groups. An empty array means a pipeline with
 * no completed score round yet.
 */
export async function loadReportScoreStages(
  tournamentId: string,
  rounds: readonly ReportStageRound[],
  type?: TournamentType,
  /** A grouped stage without a completed round counts as well (an empty crosstable). */
  { unplayed = false }: { unplayed?: boolean } = {},
): Promise<ReportScoreStage[] | null> {
  return loadReportStages(tournamentId, rounds, { brackets: false, type, unplayed });
}

/**
 * The stages a pipeline's progress report prints: the score stages of
 * `loadReportScoreStages` and — since a bracket has its own progress table
 * (F-C3, `knockout-progress.ts`) — the bracket stages (KNOCKOUT,
 * KNOCKOUT_TEAM, PLACEMENT_BRACKET), `index` ASC, each with at least one
 * completed round. A bracket stage needs no roster scope (its rounds are its
 * own). `null` when the rounds span at most one stage.
 */
export async function loadReportProgressStages(
  tournamentId: string,
  rounds: readonly ReportStageRound[],
  type?: TournamentType,
): Promise<ReportScoreStage[] | null> {
  return loadReportStages(tournamentId, rounds, { brackets: true, type });
}

async function loadReportStages(
  tournamentId: string,
  rounds: readonly ReportStageRound[],
  { brackets, type, unplayed = false }: { brackets: boolean; type?: TournamentType; unplayed?: boolean },
): Promise<ReportScoreStage[] | null> {
  if (mayBeGroupedStage(type, rounds)) {
    const grouped = await loadGroupedSingleStage(tournamentId, rounds);
    if (!grouped) return null;
    return unplayed || grouped.lastRound > 0 ? [grouped] : [];
  }
  if (!spansSeveralStages(rounds)) return null;

  const stages = await db.stage.findMany({
    where: { tournamentId },
    orderBy: { index: "asc" },
    select: { id: true, index: true, name: true, pairingSystem: true },
  });

  const result: ReportScoreStage[] = [];
  for (const stage of stages) {
    const bracket = isBracketSystem(stage.pairingSystem);
    if (bracket && !brackets) continue;
    const completed = await stageTableRounds(tournamentId, stage, rounds);
    if (completed.length === 0) continue;

    // A bracket stage needs no roster scope (its rounds are its own).
    const { scope, groups } = bracket
      ? { scope: undefined, groups: null }
      : await resolveReportStageScope(tournamentId, stage);

    result.push({
      id: stage.id,
      index: stage.index,
      name: stage.name,
      pairingSystem: stage.pairingSystem,
      lastRound: Math.max(...completed),
      scope,
      groups,
    });
  }
  return result;
}

export interface ReportFirstStage {
  id: string;
  name: string;
  pairingSystem: StagePairingSystem;
  /** Last COMPLETED round of the first stage; 0 when it has none. */
  lastRound: number;
  /** A grouped first stage: one table per group (`StageGroup.index` order); else `null`. */
  groups: ReportStageGroup[] | null;
  /** The implicit stage of a single-stage tournament (see `ReportScoreStage`). */
  implicit?: true;
}

/**
 * The scope of a pipeline's standings reports (standings, standings 2-col):
 * the first stage's table (one per group of a grouped stage), as the dashboard
 * standings page shows it, which reads this loader too — `tournament.type` is stage 0's system, and a later stage's games must
 * not fold into its score and tiebreaks. Round numbers are continuous, so the
 * table is the first stage's as of its last completed round: the caller caps
 * its round there. A grouped first stage prints one table per group. `null`
 * without a query when the rounds span at most one stage (a classic tournament
 * reads as before) — unless that stage may be a pipeline's grouped stage
 * (`type` given, `mayBeGroupedStage`).
 */
export async function loadReportFirstStage(
  tournamentId: string,
  rounds: readonly ReportStageRound[],
  type?: TournamentType,
): Promise<ReportFirstStage | null> {
  if (mayBeGroupedStage(type, rounds)) {
    const grouped = await loadGroupedSingleStage(tournamentId, rounds);
    if (!grouped) return null;
    const { id, name, pairingSystem, lastRound, groups, implicit } = grouped;
    return { id, name, pairingSystem, lastRound, groups, ...(implicit ? { implicit } : {}) };
  }
  if (!spansSeveralStages(rounds)) return null;

  const stage = await db.stage.findFirst({
    where: { tournamentId },
    orderBy: { index: "asc" },
    select: { id: true, index: true, name: true, pairingSystem: true },
  });
  if (!stage) return null;

  const completed = await stageTableRounds(tournamentId, stage, rounds);
  const { groups } = isBracketSystem(stage.pairingSystem)
    ? { groups: null }
    : await resolveReportStageScope(tournamentId, stage);
  return {
    id: stage.id,
    name: stage.name,
    pairingSystem: stage.pairingSystem,
    lastRound: completed.length > 0 ? Math.max(...completed) : 0,
    groups,
  };
}

/**
 * The report header of one stage's table: "<tournament> — <stage>", and the
 * stage's own system as the type line (a stage-only system keeps the
 * tournament's type).
 */
export function reportHeaderForStage(
  tournament: ReportTournamentInfo,
  stage: Pick<ReportScoreStage, "name" | "pairingSystem" | "implicit">,
): ReportTournamentInfo {
  // A single-stage tournament's implicit stage adds nothing to its name.
  if (stage.implicit) return tournament;
  return {
    ...tournament,
    name: `${tournament.name} — ${stage.name}`,
    type: isTournamentType(stage.pairingSystem) ? stage.pairingSystem : tournament.type,
  };
}

/** The report header of one group's table: "<tournament> — <stage> — <group>" ("<tournament> — <group>" for an implicit stage). */
export function reportHeaderForGroup(
  tournament: ReportTournamentInfo,
  stage: Pick<ReportScoreStage, "name" | "pairingSystem" | "implicit">,
  group: Pick<ReportStageGroup, "label">,
): ReportTournamentInfo {
  const header = reportHeaderForStage(tournament, stage);
  return { ...header, name: `${header.name} — ${group.label}` };
}
