/**
 * The teams of a team generation and their bye matches
 * (docs/plans/entropy-refactoring-round-2.md, Issue 2): the team load,
 * lineup and eligibility Swiss team (swiss-team.ts) and the team round-robin
 * schedule (rr-team.ts) shared as copies, and the bye match of the team
 * generators.
 *
 * Team knockout (knockout-team.ts) keeps its own load: it reads the members
 * without `orderBy` and without `player.id` (its lineup takes
 * `TeamMember.playerId`), and its field is every team not withdrawn — a team
 * without a seatable player keeps its bracket slot. Both differences change
 * nothing it computes (the board builders and `getTeamAverageRating` do not
 * depend on the members' order), but the queries differ, so they stay apart.
 */
import type { GameResult, Tournament } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { isLineupDivision, pendingLineupBoards } from "@/lib/league/lineup-mode";
import {
  buildMatchBoards,
  byeBoardSeats,
  hasSeatableMember,
  type LineupMember,
  type MatchBoards,
} from "@/lib/pairing/team-board-generator";
import type { PlannedTeamMatch } from "./plan";

/** Every team of the tournament in starting-rank order, members by board, with the player columns the engines read. */
export async function loadTeamEntrants(tournamentId: string) {
  return db.team.findMany({
    where: { tournamentId },
    orderBy: { startingRank: "asc" },
    include: {
      members: {
        orderBy: { boardNumber: "asc" },
        include: {
          player: {
            select: {
              id: true,
              active: true,
              ratingNational: true,
              ratingInternational: true,
              ratingNationalAtStart: true,
              ratingInternationalAtStart: true,
            },
          },
        },
      },
    },
  });
}

export type TeamEntrant = Awaited<ReturnType<typeof loadTeamEntrants>>[number];

/**
 * A team's lineup as the board builders see it: withdrawn players
 * (Player.active = false) are never seated, the reserve moves up.
 */
export function teamLineup(t: TeamEntrant): LineupMember[] {
  return t.members.map((m) => ({
    playerId: m.player.id,
    boardNumber: m.boardNumber,
    active: m.player.active,
  }));
}

/**
 * Teams that are not withdrawn (Team.active) and can seat at least one
 * active player. A team short of boards is paired: each board it cannot
 * staff is lost by forfeit (buildMatchBoards; the readiness names it).
 */
export function eligibleTeamEntrants(
  teams: readonly TeamEntrant[],
  /** A division in league mode (src/lib/league/lineup-mode.ts): every team not withdrawn — it fields its players by lineup. */
  league = false,
): TeamEntrant[] {
  return teams.filter((t) => t.active !== false && (league || hasSeatableMember(teamLineup(t))));
}

/**
 * The boards of a generated team match: built from the two teams' members,
 * or — a division in league mode — none yet (the two lineups build them).
 */
export function teamMatchBoards(
  home: TeamEntrant,
  away: TeamEntrant,
  tournament: Pick<Tournament, "type" | "leagueLineups" | "boardCount" | "colorForHome" | "allBoardsSameColor">,
): MatchBoards {
  if (isLineupDivision(tournament)) return pendingLineupBoards();
  return buildMatchBoards(teamLineup(home), teamLineup(away), tournament);
}

/** The lineup a team bye seats: its members, or nobody in league mode (the bye scores its board points without rows). */
export function byeLineup(t: TeamEntrant, tournament: Pick<Tournament, "type" | "leagueLineups">): LineupMember[] {
  return isLineupDivision(tournament) ? [] : teamLineup(t);
}

/**
 * The bye match of a team (Swiss team, team round robin, its pre-filled
 * manual round): the board points of a bye on every board — the full board
 * count, also for a team short of players (a bye is not its doing;
 * src/lib/team/bye-points.ts) — and a board row for each active member the
 * team can seat (their individual record). `extra` (the pre-filled round's
 * `isManual: false`) sits after the teams, as it was written.
 */
export function teamByeMatch(
  homeTeamId: string,
  lineup: readonly LineupMember[],
  tournament: Pick<Tournament, "boardCount" | "pointsForBye">,
  byeResult: GameResult,
  extra: Pick<PlannedTeamMatch, "isManual"> = {},
): PlannedTeamMatch {
  return {
    homeTeamId,
    awayTeamId: null,
    ...extra,
    homeScore: tournament.boardCount * tournament.pointsForBye,
    awayScore: 0,
    boards: byeBoardSeats(lineup, tournament.boardCount).map((seat) => ({
      boardNumber: seat.boardNumber,
      whitePlayerId: seat.playerId,
      blackPlayerId: null,
      result: byeResult,
      whiteIsHome: true,
    })),
  };
}

/**
 * The bye of a team knockout bracket slot (a round-1 bye or the walkover of
 * a withdrawn opponent): the match points of a bye as the home score, no
 * board rows. Unlike `teamByeMatch` it scores match points, not board
 * points, and writes no away score: a bracket bye only advances the team.
 */
export function bracketTeamByeMatch(
  homeTeamId: string,
  tournament: Pick<Tournament, "matchPointsForBye">,
  slot: { koBracketSlot: number; koMatchNumber: number },
): PlannedTeamMatch {
  return {
    homeTeamId,
    awayTeamId: null,
    homeScore: tournament.matchPointsForBye,
    ...slot,
    boards: [],
  };
}
