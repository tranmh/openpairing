import { getPlayerRating } from "@/lib/pairing/converter";
import type { SortingDisplay } from "@/generated/prisma/client";
import { getTeamAverageRating } from "./sort";

type RatingFields = {
  ratingNational: number;
  ratingInternational: number;
};

export type RankedTeam = {
  id: string;
  name: string;
  startingRank: number;
  members: { player: RatingFields }[];
};

export type TeamWithBoards = {
  id: string;
  name: string;
  members: { boardNumber: number; player: RatingFields }[];
};

export type BoardOrderViolation = {
  teamId: string;
  teamName: string;
};

/**
 * Returns true iff teams ordered by `startingRank` asc also descend by average
 * rating (per `sortingDisplay`) with team name ascending as tiebreak.
 *
 * Empty-team safeguard: teams with no members are treated as avg 0 (consistent
 * with `getTeamAverageRating`'s behavior).
 */
export function isTeamListSortedByAvgRating(
  teams: RankedTeam[],
  sortingDisplay: string
): boolean {
  if (teams.length <= 1) return true;
  const byRank = [...teams].sort((a, b) => a.startingRank - b.startingRank);
  // boardCount filter in getTeamAverageRating is irrelevant here — we want the
  // average across all registered members. Use a large boardCount to include all.
  const avg = (t: RankedTeam) =>
    getTeamAverageRating(
      t.members.map((m, i) => ({ boardNumber: i + 1, player: m.player })),
      Number.MAX_SAFE_INTEGER,
      sortingDisplay
    );
  for (let i = 1; i < byRank.length; i++) {
    const prev = byRank[i - 1];
    const cur = byRank[i];
    const avgPrev = avg(prev);
    const avgCur = avg(cur);
    if (avgPrev < avgCur) return false;
    if (avgPrev === avgCur && prev.name.localeCompare(cur.name) > 0) return false;
  }
  return true;
}

/**
 * Returns the teams whose members (sorted by `boardNumber` asc) do not descend by
 * rating. Ties are considered sorted.
 */
export function findBoardOrderViolations(
  teams: TeamWithBoards[],
  sortingDisplay: string
): BoardOrderViolation[] {
  const violations: BoardOrderViolation[] = [];
  for (const team of teams) {
    if (team.members.length <= 1) continue;
    const sorted = [...team.members].sort((a, b) => a.boardNumber - b.boardNumber);
    for (let i = 1; i < sorted.length; i++) {
      const prev = getPlayerRating(
        sorted[i - 1].player.ratingNational,
        sorted[i - 1].player.ratingInternational,
        sortingDisplay as SortingDisplay
      );
      const cur = getPlayerRating(
        sorted[i].player.ratingNational,
        sorted[i].player.ratingInternational,
        sortingDisplay as SortingDisplay
      );
      if (prev < cur) {
        violations.push({ teamId: team.id, teamName: team.name });
        break;
      }
    }
  }
  return violations;
}

/**
 * The first player a lineup lists on more than one board, with those boards
 * in ascending order (`PUT /teams/[teamId]/members` refuses it by name). Null
 * when every player sits on one board.
 */
export function duplicateLineupPlayer(
  members: readonly { playerId: string; boardNumber: number }[],
): { playerId: string; boards: number[] } | null {
  const boardsOf = new Map<string, number[]>();
  for (const m of members) {
    const boards = boardsOf.get(m.playerId) ?? [];
    boards.push(m.boardNumber);
    boardsOf.set(m.playerId, boards);
  }
  for (const m of members) {
    const boards = boardsOf.get(m.playerId)!;
    if (boards.length > 1) return { playerId: m.playerId, boards: [...boards].sort((a, b) => a - b) };
  }
  return null;
}

/**
 * Team leagues, Phase 4 (src/lib/league/lineup-rules.ts): the board order
 * against the squad list. SVW WTO § 13 (1) a) and DSB TO H-2.4.5 order a
 * lineup by the club's squad list ("Rangliste"), not by rating: going down
 * the staffed boards, each squad rank must be below the previous one (gaps
 * allowed — a player not fielded leaves his place to the next). Returns the
 * boards whose rank is not below the rank of the staffed board before them
 * (a board without a rank — a player outside the squad — is skipped: its
 * own rule reports it). Same rule as `findBoardOrderViolations`, keyed on
 * the squad rank instead of the rating.
 */
export function findSquadRankOrderViolations(
  boards: readonly { boardNumber: number; rank: number | null }[],
): number[] {
  const ranked = [...boards]
    .filter((b): b is { boardNumber: number; rank: number } => b.rank !== null)
    .sort((a, b) => a.boardNumber - b.boardNumber);
  const out: number[] = [];
  for (let i = 1; i < ranked.length; i++) {
    if (ranked[i].rank <= ranked[i - 1].rank) out.push(ranked[i].boardNumber);
  }
  return out;
}

/**
 * Every player a lineup lists on more than one board, with those boards in
 * ascending order, in the order of their first board (`duplicateLineupPlayer`
 * answers only the first).
 */
export function duplicateLineupPlayers(
  members: readonly { playerId: string; boardNumber: number }[],
): { playerId: string; boards: number[] }[] {
  const boardsOf = new Map<string, number[]>();
  for (const m of [...members].sort((a, b) => a.boardNumber - b.boardNumber)) {
    const boards = boardsOf.get(m.playerId) ?? [];
    boards.push(m.boardNumber);
    boardsOf.set(m.playerId, boards);
  }
  return [...boardsOf.entries()]
    .filter(([, boards]) => boards.length > 1)
    .map(([playerId, boards]) => ({ playerId, boards }));
}
