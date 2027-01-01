import { calculateWamStandings } from "@/lib/wam/wam-calculator";
import {
  StageError,
  type StageContext,
  type StageEngine,
  type StageRanking,
  type StageRoundGenerationResult,
} from "../types";
import { allPlannedRoundsComplete, lastCompletedStageRoundNumber } from "./round-counts";
import { compareWamGroupNames } from "@/lib/wam/group-order";
import { wamCutGroups } from "@/lib/wam/cut-groups";
import { isGroupKnockout } from "@/lib/wam/game-form";
import { createKnockoutStageEngine } from "./knockout-stage";

/**
 * WAM stage engine (docs/plans/open-issues-after-refactoring.md A9: the WAM
 * knockout phase is delivered on stages — a WAM tournament whose group rounds
 * are played can get an appended knockout or placement stage seeded from the
 * group standings).
 *
 * A WAM stage is always stage 0 (`validatePipeline`). Its groups are the
 * `Player.group` labels the group draw writes — there are no `StageGroup` rows,
 * and the WAM generator keeps pairing from the labels. The ranking therefore
 * carries the group on each entry:
 *
 * - `group` / `groupLabel` — the label ("A", "Gruppe B", …),
 * - `groupIndex` — the label's position in sorted order (the order
 *   `calculateWamStandings` lists the groups in; null for a WAM of a single
 *   group, which is one table and cut as a whole), so the per-group cut
 *   (`TOP_K_PER_GROUP`) and the cross-group seed order (`CROSS_GROUP_SNAKE`:
 *   A1, B1, …, A2, B2, …) are deterministic,
 * - `rank` = `groupRank` — the rank inside the group, exactly as the WAM group
 *   table shows it (ties shared),
 * - `withdrawn` — `Player.active === false`; a withdrawn player keeps the
 *   place but never qualifies (`computeQualifiers`).
 *
 * The tables fold the stage's group rounds up to its last completed round;
 * the rounds of a later stage are no group games (`isWamGroupRound`).
 *
 * The groups of the cut are `wamCutGroups` (src/lib/wam/cut-groups.ts, the
 * conversion's too): a label without an active player is none — its players
 * keep their group rank but carry `outsideGroups` and no `groupIndex`.
 * Players without a group are in no table: they are ranked after every
 * group's last place, also `outsideGroups` — the cut never takes them, the
 * final ranking places them after the grouped players the cut left behind.
 *
 * `generateNextRound` stays with the rounds route (the legacy WAM generator),
 * like every other system's.
 */
export function createWamStageEngine(): StageEngine {
  return {
    system: "WAM",

    async generateNextRound(): Promise<StageRoundGenerationResult> {
      throw new StageError(
        "NOT_IMPLEMENTED",
        "Round generation for WAM still lives in POST /api/tournaments/[id]/rounds",
      );
    },

    isComplete(ctx: StageContext): Promise<boolean> {
      // Groups playing a knockout: every group's final is decided.
      if (isGroupKnockout(ctx.tournament, "WAM")) {
        return createKnockoutStageEngine("KNOCKOUT").isComplete({ ...ctx, tournament: { ...ctx.tournament, koBracketFormat: "SINGLE_ELIMINATION" } });
      }
      // The WAM generator materializes every group round up front.
      return allPlannedRoundsComplete(ctx);
    },

    async rankStage(ctx: StageContext): Promise<StageRanking> {
      const upToRound = await lastCompletedStageRoundNumber(ctx);
      const { groups, ungrouped = [] } = await calculateWamStandings(ctx.tournament.id, ctx.live ? { live: true } : { upToRound });
      const ordered = [...groups].sort((a, b) => compareWamGroupNames(a.groupName, b.groupName));
      // The groups of the cut: the same function the conversion bounds the
      // cut with (src/lib/wam/cut-groups.ts) — labels with an active player.
      const cutLabels = wamCutGroups(
        ordered.flatMap((group) => group.standings.rows.map((row) => ({ group: group.groupName, active: !row.withdrawn }))),
      ).map((group) => group.label);
      // One group is one table: no group index, so a whole-field cut (TOP_K)
      // applies (a per-group rule over it is read as TOP_K for a WAM stage).
      const grouped = cutLabels.length >= 2;
      const ranking: StageRanking = [];
      for (const group of ordered) {
        const cutIndex = cutLabels.indexOf(group.groupName);
        for (const row of group.standings.rows) {
          ranking.push({
            playerId: row.playerId,
            rank: row.rank,
            score: row.score,
            tiebreaks: row.tiebreaks,
            group: group.groupName,
            groupIndex: grouped && cutIndex >= 0 ? cutIndex : null,
            groupLabel: group.groupName,
            groupRank: row.rank,
            ...(row.withdrawn ? { withdrawn: true } : {}),
            // A group without an active player can send nobody on.
            ...(cutIndex < 0 ? { outsideGroups: true } : {}),
          });
        }
      }
      // Players without a group played no group game: after every group's
      // last place, never cut (review finding 4) — the final ranking places
      // them after the grouped players the cut left behind.
      const afterGroups = Math.max(0, ...ordered.map((group) => group.standings.rows.length)) + 1;
      for (const player of ungrouped) {
        ranking.push({
          playerId: player.playerId,
          rank: afterGroups,
          score: 0,
          tiebreaks: [],
          group: null,
          groupIndex: null,
          groupLabel: null,
          groupRank: null,
          ...(player.active ? {} : { withdrawn: true }),
          outsideGroups: true,
        });
      }
      return ranking;
    },
  };
}
