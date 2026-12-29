/**
 * Pure derived values of the players-page table, moved out of PlayerTable so
 * they can be unit tested (static rendering sees only the first render).
 * Each function is the expression the component computed inline before the
 * split, unchanged.
 */
import type { RowSelectionState, SortingState } from "@tanstack/react-table";
import { getSortCheckScope } from "@/lib/pairing/sort-check-scope";
import { isTeamSystem } from "@/lib/tournament-types";
import type { SkippedReinstate } from "./player-table-api";

/**
 * Whether the pre-R1 starting-order notice checks the PLAYER list order:
 * only where the player starting rank decides round 1 (same per-type scope as
 * the POST /rounds preflight). For team types the team list is what counts
 * (see TeamTable), so they never check here.
 */
export function checksPlayerStartingOrder(
  tournamentType: string | undefined,
  { rrSortOrder, rrMode, rrGrouped }: { rrSortOrder: string; rrMode: string; rrGrouped: boolean },
): boolean {
  const sortScope = getSortCheckScope(tournamentType ?? "", { rrSortOrder, rrMode, grouped: rrGrouped });
  return sortScope.order && !isTeamSystem(tournamentType);
}

/**
 * The move action is available for editable tournaments that have at least
 * one sibling section in the same event — before or after either started
 * (docs/plans/arbiter-flexibility.md, Phase 4: the server explains a move
 * after the start and the dialog accepts it).
 */
export function canMovePlayers({
  readOnly,
  moveTargetCount,
}: {
  readOnly: boolean;
  moveTargetCount: number;
}): boolean {
  return !readOnly && moveTargetCount > 0;
}

/** The ids of the selected rows (TanStack keeps `false` entries after a deselect). */
export function selectedRowIds(rowSelection: RowSelectionState): string[] {
  return Object.keys(rowSelection).filter((id) => rowSelection[id]);
}

/**
 * "Activate all" left these players withdrawn — a move made them active in
 * another tournament of the event: "Name (Tournament), …" for the toast;
 * empty when nobody was skipped (or the server sent no list).
 */
export function skippedReinstateList(skipped: readonly SkippedReinstate[] | undefined): string {
  return (skipped ?? []).map((s) => `${s.name} (${s.tournamentName})`).join(", ");
}

/** True while the table is sorted by a live ("Current") rating column (not FIDE-conform). */
export function isSortedByCurrentRating(sorting: SortingState): boolean {
  return sorting.some(
    (s) =>
      s.id === "ratingNationalCurrent" || s.id === "ratingInternationalCurrent",
  );
}
