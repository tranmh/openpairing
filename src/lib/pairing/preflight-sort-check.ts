import { db } from "@/lib/db";
import { isSeededByClubRating } from "@/lib/club-rating/seeding";
import { isSortedByRating } from "@/lib/player-sorting";
import {
  isTeamListSortedByAvgRating,
  findBoardOrderViolations,
  type BoardOrderViolation,
} from "@/lib/team/check-order";
import {
  getSortCheckScope,
  type SortCheckSettings,
} from "./sort-check-scope";
import { isTeamSystem } from "@/lib/tournament-types";

export type PairingOrderViolations = {
  players?: true;
  teamOrder?: true;
  boardOrder?: BoardOrderViolation[];
};

/**
 * Checks whether the participants of a tournament are sorted for pairing.
 * Returns null if everything is sorted OR if nextRoundNumber > 1; otherwise an
 * object describing the violations.
 *
 * Only runs before the first paired round — seeding only matters for R1 — and
 * only for the checks that matter for this tournament type and its seeding
 * settings (`getSortCheckScope`): e.g. a KO bracket is seeded by
 * `koSeedingMethod`, an RR with `rrSortOrder = "rating"` re-sorts itself.
 *
 * - Individual tournaments: checks `Player.startingRank` matches the
 *   rating → FIDE title → name order per `sortingDisplay` (not for a field
 *   without ratings that a club seeded by its own rating).
 * - Team tournaments: checks team-list order AND board order within each team
 *   (DSB rule: wrong board order = game forfeit).
 */
export async function checkPairingOrder(
  tournamentId: string,
  tournamentType: string,
  sortingDisplay: string,
  nextRoundNumber: number,
  settings: SortCheckSettings = {}
): Promise<PairingOrderViolations | null> {
  if (nextRoundNumber !== 1) return null;
  const scope = getSortCheckScope(tournamentType, settings);
  if (!scope.order && !scope.boardOrder) return null;

  if (!isTeamSystem(tournamentType)) {
    const players = await db.player.findMany({
      where: { tournamentId, active: true },
      select: {
        id: true,
        name: true,
        title: true,
        startingRank: true,
        ratingNational: true,
        ratingInternational: true,
      },
    });
    if (!isSortedByRating(players, sortingDisplay) && !(await isSeededByClubRating(tournamentId, players))) {
      return { players: true };
    }
    return null;
  }

  const teams = await db.team.findMany({
    where: { tournamentId },
    select: {
      id: true,
      name: true,
      startingRank: true,
      members: {
        select: {
          boardNumber: true,
          player: {
            select: {
              ratingNational: true,
              ratingInternational: true,
            },
          },
        },
      },
    },
  });

  const violations: PairingOrderViolations = {};

  if (scope.order && !isTeamListSortedByAvgRating(teams, sortingDisplay)) {
    violations.teamOrder = true;
  }

  if (scope.boardOrder) {
    const boardViolations = findBoardOrderViolations(teams, sortingDisplay);
    if (boardViolations.length > 0) {
      violations.boardOrder = boardViolations;
    }
  }

  return Object.keys(violations).length > 0 ? violations : null;
}
