/**
 * The stage-scope rule: which entrants and which rounds a stage's score table
 * covers — the ONE definition (docs/plans/entropy-refactoring-round-2.md,
 * Issue 5), used by the score-stage engine, `loadStageStandings`, the kiosk,
 * the public standings and crosstable pages, the dashboard reports and the
 * TRF / SWT stage exports.
 *
 * - **Stage 0, ungrouped**: no scope at all (`undefined`). Its rounds are the
 *   tournament's first rounds, so the caller's round filter alone isolates
 *   them, and its roster is the whole field — players who joined after the
 *   implicit stage's slots were written included. Every single-stage
 *   tournament stays on the query path it had before the pipeline existed.
 * - **A later stage, ungrouped**: `{ stageId, entrantIds }` — round numbering
 *   is continuous across stages, so without `stageId` the qualifier's games
 *   would be folded in, and without the roster every eliminated entrant would
 *   appear on 0 points.
 * - **A grouped stage** (`groups: "perGroup"`, any index): one scope per
 *   `StageGroup`, `{ stageId, entrantIds: <its slots> }`, in the order of
 *   `groups`; a group without a slot is skipped. The groups never played each
 *   other, and "rank 1" has to mean "rank 1 of this group".
 *
 * The callers disagree on the edge cases; each passes explicit options that
 * reproduce what it did before the copies were merged (the table per caller is
 * in the plan's "Issue 5 outcome"; the behaviour is pinned in
 * `__tests__/stage-scope-characterization.test.ts`):
 *
 * - `onEmptyRoster` — a later ungrouped stage without a slot: `"throw"`
 *   `StageError("EMPTY_ROSTER")`, `"stageOnly"` (`{ stageId }`: the stage's
 *   rounds, every entrant), or `"emptyList"` (`{ stageId, entrantIds: [] }`,
 *   which the calculators read as "no filter" — the same field as
 *   `"stageOnly"`);
 * - `groups` — `"perGroup"`, or `"ignore"` the groups (one table across them);
 * - `onAllGroupsEmpty` — a grouped stage none of whose groups has a slot:
 *   `"throw"` `StageError("EMPTY_ROSTER")`, `"none"` (grouped, no group), or
 *   `"ungrouped"` (fall back to the ungrouped rule above).
 *
 * Pure: the caller loads the slots (seed order) and groups. Type-only imports.
 */
import type { StandingsScope } from "@/lib/tiebreak/types";
import { slotEntrantIds, type SlotEntrantIds, type SlotEntrantKind } from "./slot-entrant";
import { StageError } from "./types";

export interface StageScopeSlot extends SlotEntrantIds {
  groupId?: string | null;
}

interface CommonOptions {
  kind: SlotEntrantKind;
  onEmptyRoster: "throw" | "stageOnly" | "emptyList";
  /** Named in a thrown `StageError`. */
  tournamentId?: string;
}

export interface IgnoreGroupsOptions extends CommonOptions {
  groups: "ignore";
}

export interface PerGroupOptions extends CommonOptions {
  groups: "perGroup";
  onAllGroupsEmpty: "throw" | "none" | "ungrouped";
}

export type ResolveStageScopeOptions = IgnoreGroupsOptions | PerGroupOptions;

/** One table: the scope of the stage (`undefined` = unscoped). */
export interface SingleStageScope {
  variant: "single";
  scope: StandingsScope | undefined;
}

/** One table per group, in the order of the `groups` given. */
export interface GroupedStageScope<G> {
  variant: "grouped";
  groups: { group: G; scope: StandingsScope }[];
}

export type StageScopeResolution<G> = SingleStageScope | GroupedStageScope<G>;

export function resolveStageScope<G extends { id: string }>(
  stage: { id: string; index: number },
  slots: readonly StageScopeSlot[],
  groups: readonly G[],
  options: IgnoreGroupsOptions,
): SingleStageScope;
export function resolveStageScope<G extends { id: string }>(
  stage: { id: string; index: number },
  slots: readonly StageScopeSlot[],
  groups: readonly G[],
  options: ResolveStageScopeOptions,
): StageScopeResolution<G>;
export function resolveStageScope<G extends { id: string }>(
  stage: { id: string; index: number },
  slots: readonly StageScopeSlot[],
  groups: readonly G[],
  options: ResolveStageScopeOptions,
): StageScopeResolution<G> {
  if (options.groups === "perGroup" && groups.length > 0) {
    const perGroup: { group: G; scope: StandingsScope }[] = [];
    for (const group of groups) {
      const entrantIds = slotEntrantIds(
        slots.filter((slot) => slot.groupId === group.id),
        options.kind,
      );
      if (entrantIds.length === 0) continue;
      perGroup.push({ group, scope: { stageId: stage.id, entrantIds } });
    }
    if (perGroup.length > 0 || options.onAllGroupsEmpty === "none") {
      return { variant: "grouped", groups: perGroup };
    }
    if (options.onAllGroupsEmpty === "throw") {
      throw new StageError(
        "EMPTY_ROSTER",
        `Grouped stage ${stage.id} has ${groups.length} group(s) but no entrant is assigned to any of them — the group assignment never ran`,
        { tournamentId: options.tournamentId, stageId: stage.id },
      );
    }
    // "ungrouped": the rule of an ungrouped stage below.
  }

  if (stage.index <= 0) return { variant: "single", scope: undefined };
  const entrantIds = slotEntrantIds(slots, options.kind);
  if (entrantIds.length > 0) return { variant: "single", scope: { stageId: stage.id, entrantIds } };

  switch (options.onEmptyRoster) {
    case "throw":
      throw new StageError(
        "EMPTY_ROSTER",
        `Stage ${stage.id} (index ${stage.index}) has no StageSlot roster — its qualifiers were never materialized (or the close was reverted), so it cannot be ranked`,
        { tournamentId: options.tournamentId, stageId: stage.id },
      );
    case "stageOnly":
      return { variant: "single", scope: { stageId: stage.id } };
    case "emptyList":
      return { variant: "single", scope: { stageId: stage.id, entrantIds: [] } };
  }
}
