import type { StageGroup, StagePairingSystem } from "@/generated/prisma/client";
import { calculateStandings } from "@/lib/tiebreak/calculator";
import { calculateTeamStandings } from "@/lib/tiebreak/team-calculator";
import { slotEntrantId } from "../slot-entrant";
import { resolveStageScope, type GroupedStageScope } from "../stage-scope";
import {
  StageError,
  type StageContext,
  type StageEngine,
  type StageRanking,
  type StageRoundGenerationResult,
} from "../types";
import {
  allPlannedRoundsComplete,
  lastCompletedStageRoundNumber,
} from "./round-counts";

/**
 * Score-based stage systems (Swiss + Round-Robin, individual and team): the
 * stage plays a fixed number of rounds and is ranked by the tournament's
 * configured tiebreak chain.
 *
 * Thin adapter — `rankStage` delegates to the existing `calculateStandings` /
 * `calculateTeamStandings`, so a stage ranking is by construction identical to
 * what the standings page and exports show for the same round.
 */

type Entrants = "individual" | "team";

function viewOptions(ctx: StageContext): { publicView?: true; live?: true } {
  return { ...(ctx.publicView ? { publicView: true } : {}), ...(ctx.live ? { live: true } : {}) };
}

/** playerId/teamId → StageGroup id, for grouped stages (grouped RR). */
function groupByEntrant(
  ctx: StageContext,
  kind: Entrants,
): Map<string, string | null> {
  const map = new Map<string, string | null>();
  for (const slot of ctx.slots) {
    const key = slotEntrantId(slot, kind);
    if (key) map.set(key, slot.groupId);
  }
  return map;
}

/**
 * Ranking of a GROUPED stage: one independent standings table per `StageGroup`,
 * concatenated in `StageGroup.index` order.
 *
 * Each group is scoped to `{ stageId, entrantIds: <that group's slots> }`
 * (`resolveStageScope`, ../stage-scope.ts). The `stageId` filter is applied even
 * at stage index 0 — unlike an ungrouped stage 0, a grouped stage cannot fall
 * back to the unscoped whole-tournament query, because "rank 1" has to mean
 * "rank 1 of this group". Every round of a grouped stage is stamped with its
 * `stageId` by the rounds route, so the filter is exact.
 *
 * A group with no assigned slots is skipped (it contributes nobody). ALL groups
 * empty is `EMPTY_ROSTER` (thrown by `resolveStageScope`): the group assignment
 * never ran, and ranking the whole field per group would produce `groupCount`
 * copies of the same table.
 */
async function rankGroupedStage(
  ctx: StageContext,
  kind: Entrants,
  upToRound: number | undefined,
  groupScopes: GroupedStageScope<StageGroup>["groups"],
): Promise<StageRanking> {
  const ranking: StageRanking = [];

  for (const { group, scope } of groupScopes) {
    if (kind === "team") {
      const result = ctx.publicView || ctx.live
        ? await calculateTeamStandings(ctx.tournament.id, upToRound, scope, viewOptions(ctx))
        : await calculateTeamStandings(ctx.tournament.id, upToRound, scope);
      for (const row of result.rows) {
        ranking.push({
          teamId: row.teamId,
          rank: row.rank,
          score: row.matchPoints,
          tiebreaks: row.tiebreaks,
          group: group.id,
          groupIndex: group.index,
          groupLabel: group.label,
          groupRank: row.rank,
        });
      }
      continue;
    }

    const result = await (ctx.live ? calculateStandings(ctx.tournament.id, undefined, scope, { live: true }) : calculateStandings(ctx.tournament.id, upToRound, scope));
    for (const row of result.rows) {
      ranking.push({
        playerId: row.playerId,
        rank: row.rank,
        score: row.score,
        tiebreaks: row.tiebreaks,
        group: group.id,
        groupIndex: group.index,
        groupLabel: group.label,
        groupRank: row.rank,
        ...(row.withdrawn ? { withdrawn: true } : {}),
      });
    }
  }

  return ranking;
}

export function createScoreStageEngine(
  system: StagePairingSystem,
  kind: Entrants,
): StageEngine {
  return {
    system,

    async generateNextRound(): Promise<StageRoundGenerationResult> {
      throw new StageError(
        "NOT_IMPLEMENTED",
        `Round generation for ${system} still lives in POST /api/tournaments/[id]/rounds (Phase 2 keeps it there deliberately)`,
      );
    },

    isComplete(ctx: StageContext): Promise<boolean> {
      return allPlannedRoundsComplete(ctx);
    },

    async rankStage(ctx: StageContext): Promise<StageRanking> {
      // Scope the standings to the stage's last completed round — and, from the
      // pipeline's SECOND stage on, to the stage's own rounds and roster.
      //
      // Stage 0 deliberately passes NO scope: its rounds are the tournament's
      // first rounds, so `upToRound` alone already isolates them, and its roster
      // is the whole field. That keeps every single-stage tournament (i.e.
      // everything that exists today) on the exact same query path as before
      // the stage pipeline — including players added after the implicit stage's
      // StageSlots were materialized, who have no slot but must still rank.
      //
      // Stage 1+ needs both filters: round numbering is continuous across
      // stages (plan §Architecture decisions 3), so without `stageId` the
      // qualifier's games would be folded in, and without the roster filter
      // every eliminated player would appear on 0 points.
      const upToRound = await lastCompletedStageRoundNumber(ctx);

      // A grouped stage is ranked per group — a single table across groups would
      // be meaningless (the groups never played each other) and the per-group cut
      // (`TOP_K_PER_GROUP`) needs one ranking per group.
      //
      // A stage past index 0 with ZERO slots is a hard error, not a wider scope:
      // its roster is materialized by the transition that feeds it, so "no slots"
      // means either the transition never ran or it was reverted. Degrading to
      // "stage rounds only, any entrant" silently ranked the WHOLE tournament
      // field (every eliminated player included, on 0 points) and would then hand
      // that table to the next cut. Fail loudly instead.
      const resolved = resolveStageScope(
        ctx.stage,
        ctx.slots,
        [...(ctx.groups ?? [])].sort((a, b) => a.index - b.index),
        {
          kind,
          onEmptyRoster: "throw",
          groups: "perGroup",
          onAllGroupsEmpty: "throw",
          tournamentId: ctx.tournament.id,
        },
      );
      if (resolved.variant === "grouped") {
        return rankGroupedStage(ctx, kind, upToRound, resolved.groups);
      }

      const groups = groupByEntrant(ctx, kind);
      const scope = resolved.scope;

      if (kind === "team") {
        // Called with two arguments when unscoped, so a stage-0 / single-stage
        // ranking is the very same invocation it was before Phase 4. A public
        // view (final review) passes `publicView`: a division that does not
        // release captain results before approval holds them back here too.
        const result = ctx.publicView || ctx.live
          ? await calculateTeamStandings(ctx.tournament.id, upToRound, scope, viewOptions(ctx))
          : scope
          ? await calculateTeamStandings(ctx.tournament.id, upToRound, scope)
          : await calculateTeamStandings(ctx.tournament.id, upToRound);
        return result.rows.map((row) => ({
          teamId: row.teamId,
          rank: row.rank,
          score: row.matchPoints,
          tiebreaks: row.tiebreaks,
          group: groups.get(row.teamId) ?? null,
        }));
      }

      const result = ctx.live
        ? await calculateStandings(ctx.tournament.id, undefined, scope, { live: true })
        : scope
        ? await calculateStandings(ctx.tournament.id, upToRound, scope)
        : await calculateStandings(ctx.tournament.id, upToRound);
      return result.rows.map((row) => ({
        playerId: row.playerId,
        rank: row.rank,
        score: row.score,
        tiebreaks: row.tiebreaks,
        group: groups.get(row.playerId) ?? null,
        // Carried through so the transition can skip withdrawn entrants when it
        // fills the cut (`computeQualifiers`). `StandingsRow.withdrawn` is set
        // from `Player.active === false`.
        ...(row.withdrawn ? { withdrawn: true } : {}),
      }));
    },
  };
}
