/**
 * The A/B split of a Scheveningen tournament (PUT /api/tournaments/[id],
 * `action: "autoAssignGroups"`).
 *
 * Pure: the route reads the active players (ascending starting rank) and the
 * tournament's `sortingDisplay` under the player lock, then writes the
 * returned groups in the same transaction.
 */
import type { SortingDisplay } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import { roundList } from "@/lib/blocks/params";
import { getPlayerRating } from "@/lib/pairing/converter";
import { isSystem, type SystemInput } from "@/lib/tournament-types";

/**
 * Whether the A/B split applies: an individual round robin in the
 * Scheveningen mode, the only tournament whose players page offers it
 * (`player-table-toolbar.tsx` asks this function too; the form offers the
 * mode for ROUND_ROBIN only; client-safe imports only). Every other tournament is refused: a WAM's groups are its standings
 * tables (`wam/group-change.ts`), and a stale `rrMode` of another type pairs
 * nothing by these groups. A paired schedule is refused separately
 * (`scheveningenGroupsScheduleBoundBlock`).
 */
export function canAutoAssignGroups(tournament: { type: SystemInput; rrMode: string | null | undefined }): boolean {
  return isSystem(tournament.type, "ROUND_ROBIN") && tournament.rrMode === "scheveningen";
}

/** The code and message key (namespace `tournamentApi`) of the refusal. */
export const AUTO_ASSIGN_GROUPS_REFUSAL = {
  code: "AUTO_ASSIGN_GROUPS_NOT_SCHEVENINGEN",
  key: "autoAssignGroupsScheveningenOnly",
} as const;

/**
 * The explained refusal once a round that is not a PENDING placeholder exists
 * (decision 2026-12-13, open-issues A11): the schedule was paired from the
 * A / B groups, and a new split would no longer say who plays whom. Before
 * the first round is paired the split runs as often as the arbiter likes.
 */
export function scheveningenGroupsScheduleBoundBlock(rounds: readonly number[]): BlockInstance {
  return {
    code: "SCHEVENINGEN_GROUPS_SCHEDULE_BOUND",
    error: { ns: "tournamentApi", key: "autoAssignGroupsScheduleBound" },
    params: { rounds: roundList(rounds) },
  };
}

export interface ScheveningenPlayer {
  id: string;
  ratingNational: number;
  ratingInternational: number;
}

export interface ScheveningenSplit {
  /** Every player with its group, highest rating first. */
  assignments: { id: string; group: "A" | "B" }[];
  groupA: number;
  groupB: number;
}

/**
 * The upper half by rating (the rating `sortingDisplay` selects) is group A,
 * the rest group B; an odd player goes to B. The sort is stable, so equal
 * ratings keep the order they were read in (starting rank).
 */
export function splitScheveningenGroups(
  players: readonly ScheveningenPlayer[],
  sortingDisplay: SortingDisplay,
): ScheveningenSplit {
  // Sort by rating (highest first)
  const sorted = [...players].sort(
    (a, b) =>
      getPlayerRating(b.ratingNational, b.ratingInternational, sortingDisplay) -
      getPlayerRating(a.ratingNational, a.ratingInternational, sortingDisplay)
  );

  const midpoint = Math.floor(sorted.length / 2);

  return {
    assignments: sorted.map((p, idx) => ({ id: p.id, group: idx < midpoint ? "A" : "B" })),
    groupA: midpoint,
    groupB: sorted.length - midpoint,
  };
}
