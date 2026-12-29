/**
 * Which pre-R1 order checks are meaningful for a tournament — i.e. where the
 * stored `startingRank` order actually decides round 1. Pure, so the players /
 * teams pages can show the same verdict the POST /rounds preflight enforces.
 *
 * See docs/plans/pre-r1-sort-transparency.md for the per-type table:
 *
 * - SWISS, WAM: the starting list is the seeding (Swiss halves / Berger
 *   position inside the WAM group) → always checked.
 * - ROUND_ROBIN / RR_TEAM: follows each generator branch (see the helpers
 *   below): manual never; individual Scheveningen / simultaneous always;
 *   otherwise only with `rrSortOrder = "rank"` ("rating" / "random"
 *   re-order the field in the generator anyway).
 * - KNOCKOUT / KNOCKOUT_TEAM: never. The bracket is seeded per
 *   `koSeedingMethod` (BY_RATING re-sorts, RANDOM shuffles, MANUAL keeps the
 *   arbiter's hand-set seeds — which a "sort now" would destroy).
 * - Board order (team types): always — DSB binding, independent of seeding.
 *
 * `fideRelevant`: FIDE prescribes the rating-based initial order only for the
 * Swiss systems (C.04.2 / C.04.6). RR lots and KO seeding are regulation
 * matters; WAM is not a FIDE system.
 */

export type SortCheckScope = {
  /** Check player list (individual) or team list (team) order. */
  order: boolean;
  /** Check board order inside each team (team types only). */
  boardOrder: boolean;
  /** An unsorted starting order breaks FIDE conformity (Swiss only). */
  fideRelevant: boolean;
};

export type SortCheckSettings = {
  rrSortOrder?: string | null;
  rrMode?: string | null;
  /**
   * The active (round-1) stage has StageGroups: round-robin.ts then runs its
   * grouped branch first, which applies `rrSortOrder` whatever the rrMode
   * (except manual).
   */
  grouped?: boolean;
  /**
   * A team division in league mode (`isLineupDivision`, team leagues Phase 4
   * review finding m6): no check applies. Its teams have no rated roster
   * before round 1 (each match's lineup fields the players), so the average
   * rating is 0 for all; the team order of a round robin is the draw numbers'
   * (Phase 3), and the board order is the squad list's (the lineup rules).
   */
  leagueLineups?: boolean;
};

/**
 * True when a preflight result touches the starting order itself (player list
 * or team list) — not only the board order inside teams.
 */
export function hasStartingOrderViolation(v: {
  players?: true;
  teamOrder?: true;
}): boolean {
  return v.players === true || v.teamOrder === true;
}

/**
 * Individual round-robin — mirrors the branches of
 * `round-generation/round-robin.ts`:
 * - manual: the arbiter pairs by hand → order irrelevant;
 * - grouped stage (StageGroups exist): the grouped branch runs first and
 *   applies `sortPlayersByRrOrder` → only "rank" keeps the starting list;
 * - scheveningen / simultaneous (ungrouped): players taken in `startingRank`
 *   order, `rrSortOrder` is never applied → always decides round 1;
 * - standard (and grouped stages): `sortPlayersByRrOrder` → only "rank" keeps
 *   the starting list.
 */
function rrIndividualStartingRankDecides(settings: SortCheckSettings): boolean {
  const mode = settings.rrMode ?? "standard";
  if (mode === "manual") return false;
  if (!settings.grouped && (mode === "scheveningen" || mode === "simultaneous")) return true;
  return (settings.rrSortOrder ?? "rank") === "rank";
}

/**
 * Team round-robin — `round-generation/rr-team.ts` only distinguishes manual
 * (hand pairing) from everything else, which pairs the `rrSortOrder`-sorted
 * team list.
 */
function rrTeamStartingRankDecides(settings: SortCheckSettings): boolean {
  if ((settings.rrMode ?? "standard") === "manual") return false;
  return (settings.rrSortOrder ?? "rank") === "rank";
}

export function getSortCheckScope(
  tournamentType: string,
  settings: SortCheckSettings = {}
): SortCheckScope {
  if (settings.leagueLineups === true) return { order: false, boardOrder: false, fideRelevant: false };
  switch (tournamentType) {
    case "SWISS":
      return { order: true, boardOrder: false, fideRelevant: true };
    case "WAM":
      return { order: true, boardOrder: false, fideRelevant: false };
    case "ROUND_ROBIN":
      return { order: rrIndividualStartingRankDecides(settings), boardOrder: false, fideRelevant: false };
    case "KNOCKOUT":
      return { order: false, boardOrder: false, fideRelevant: false };
    case "SWISS_TEAM":
      return { order: true, boardOrder: true, fideRelevant: true };
    case "RR_TEAM":
      return { order: rrTeamStartingRankDecides(settings), boardOrder: true, fideRelevant: false };
    case "KNOCKOUT_TEAM":
      return { order: false, boardOrder: true, fideRelevant: false };
    default:
      return { order: false, boardOrder: false, fideRelevant: false };
  }
}
