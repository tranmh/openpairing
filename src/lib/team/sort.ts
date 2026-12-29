import { getPlayerRating } from "@/lib/pairing/converter";
import { shuffleInPlace } from "@/lib/shuffle";

export interface TeamForSort {
  id: string;
  name: string;
  members: {
    player: {
      ratingNational: number;
      ratingInternational: number;
    };
  }[];
}

type SortMode = "alphabetical" | "rating_avg" | "manual" | "random";

/**
 * Compute average rating of a team's eligible members (boardNumber <= boardCount).
 * Uses getPlayerRating for proper sortingDisplay handling.
 */
export function getTeamAverageRating(
  members: {
    boardNumber: number;
    player: { ratingNational: number; ratingInternational: number };
  }[],
  boardCount: number,
  sortingDisplay: string,
): number {
  const eligible = members.filter((m) => m.boardNumber <= boardCount);
  if (eligible.length === 0) return 0;
  const total = eligible.reduce(
    (sum, m) =>
      sum +
      getPlayerRating(
        m.player.ratingNational,
        m.player.ratingInternational,
        sortingDisplay as import("@/generated/prisma/client").SortingDisplay,
      ),
    0,
  );
  return Math.round(total / eligible.length);
}

/**
 * What is wrong with a manual team order, as the player seeding refuses it
 * (`players/seeding`): a team listed twice, an id that is no team of the
 * tournament, or a team left out. Null when the order lists every team
 * exactly once. The keys are `tournamentApi` messages.
 */
export type ManualTeamOrderProblem =
  | { code: "manualTeamOrderDuplicate"; teamId: string }
  | { code: "manualTeamOrderUnknownTeam"; teamId: string }
  | { code: "manualTeamOrderMissingTeams"; teamIds: string[] };

export function manualTeamOrderProblem(
  order: readonly string[],
  teamIds: readonly string[],
): ManualTeamOrderProblem | null {
  const known = new Set(teamIds);
  const seen = new Set<string>();
  for (const teamId of order) {
    if (seen.has(teamId)) return { code: "manualTeamOrderDuplicate", teamId };
    seen.add(teamId);
    if (!known.has(teamId)) return { code: "manualTeamOrderUnknownTeam", teamId };
  }
  const missing = teamIds.filter((teamId) => !seen.has(teamId));
  return missing.length > 0 ? { code: "manualTeamOrderMissingTeams", teamIds: missing } : null;
}

export function sortTeams(
  teams: TeamForSort[],
  mode: SortMode,
  sortingDisplay: string,
  manualOrder?: string[]
): TeamForSort[] {
  const copy = [...teams];

  switch (mode) {
    case "alphabetical":
      copy.sort((a, b) => a.name.localeCompare(b.name));
      break;

    case "rating_avg": {
      // Use all members (no board-count filter) to mirror
      // isTeamListSortedByAvgRating's preflight computation.
      const avg = (team: TeamForSort) =>
        getTeamAverageRating(
          team.members.map((m, i) => ({ boardNumber: i + 1, player: m.player })),
          Number.MAX_SAFE_INTEGER,
          sortingDisplay
        );
      copy.sort((a, b) => {
        const diff = avg(b) - avg(a);
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name);
      });
      break;
    }

    case "manual":
      if (manualOrder) {
        // A team the order does not list goes after the listed ones, in its
        // previous relative order (the sort is stable): a newcomer never
        // becomes the top seed silently. The route refuses an incomplete
        // order (`manualTeamOrderProblem`); this is the pure fallback.
        const position = new Map<string, number>();
        manualOrder.forEach((teamId, i) => {
          if (!position.has(teamId)) position.set(teamId, i);
        });
        const rank = (id: string) => position.get(id) ?? Number.MAX_SAFE_INTEGER;
        copy.sort((a, b) => rank(a.id) - rank(b.id));
      }
      break;

    case "random":
      shuffleInPlace(copy);
      break;
  }

  return copy;
}
