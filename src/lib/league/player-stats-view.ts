/**
 * The public statistics views (docs/plans/team-leagues.md, Phase 6): the
 * lists of `player-stats.ts` as the pages, the public JSON and the reports
 * show them — for one division (top scorers, best percentage, best per
 * board) or for a season / one club across its teams (top scorers, best
 * percentage). Each line carries names, titles, ratings and teams only.
 *
 * Pure.
 */
import type { LeagueStatsInput } from "./player-stats-load";
import {
  bestPerBoard,
  bestPercentage,
  playerStatLines,
  samePercentage,
  sameTopScore,
  statsMinGames,
  topScorers,
  withRanks,
  type PlayerStatLine,
  type StatsBoard,
} from "./player-stats";

export interface StatsLineJson {
  rank: number;
  playerIds: string[];
  name: string;
  title: string | null;
  rating: number;
  teams: { id: string; name: string; tournamentId: string; clubId: string | null }[];
  games: number;
  points: number;
  percentage: number | null;
  forfeitWins: number;
  forfeitLosses: number;
  /** A forfeit scored as a draw for both (review m6: counted and shown). */
  forfeitDraws: number;
  appearances: number;
  boards: number[];
  performance: number | null;
  official: boolean;
}

export interface StatsViewJson {
  minGames: number;
  /** The rounds behind the minimum (the division's counted rounds; a season: the most any division counted). */
  roundsCounted: number;
  /** The minimum comes from the division setting (else the default rule). */
  minGamesSet: boolean;
  topScorers: StatsLineJson[];
  bestPercentage: StatsLineJson[];
  /** One division only. */
  perBoard: { board: number; entries: { rank: number; playerId: string; name: string; title: string | null; rating: number; teamId: string; teamName: string; games: number; points: number; percentage: number }[] }[];
  /** Footnote facts: boards with the official score, struck boards left out. */
  officialBoards: number;
  struckBoards: number;
}

function lineJson(l: PlayerStatLine & { rank: number }): StatsLineJson {
  return {
    rank: l.rank,
    playerIds: l.playerIds,
    name: l.name,
    title: l.title,
    rating: l.rating,
    teams: l.teams,
    games: l.games,
    points: l.points,
    percentage: l.percentage,
    forfeitWins: l.forfeitWins,
    forfeitLosses: l.forfeitLosses,
    forfeitDraws: l.forfeitDraws,
    appearances: l.appearances,
    boards: l.boards.map((b) => b.board),
    performance: l.performance,
    official: l.official,
  };
}

function counts(boards: readonly StatsBoard[]) {
  return {
    officialBoards: boards.filter((b) => !b.struck && b.officialResult !== null && b.officialResult !== b.result).length,
    struckBoards: boards.filter((b) => b.struck).length,
  };
}

/** One division's statistics. */
export function divisionStatsView(input: LeagueStatsInput, divisionId: string): StatsViewJson {
  const division = input.divisions.find((d) => d.id === divisionId);
  const boards = input.boards.filter((b) => b.tournamentId === divisionId);
  const lines = playerStatLines(boards);
  const roundsCounted = division?.roundsCounted ?? 0;
  const minGames = statsMinGames(division?.leagueStatsMinGames, roundsCounted);
  return {
    minGames,
    roundsCounted,
    minGamesSet: division?.leagueStatsMinGames != null,
    topScorers: withRanks(topScorers(lines), sameTopScore).map(lineJson),
    bestPercentage: withRanks(bestPercentage(lines, minGames), samePercentage).map(lineJson),
    perBoard: bestPerBoard(boards, division?.boardCount ?? 0, minGames).map((row) => ({
      board: row.board,
      entries: withRanks(row.entries, (a, b) => a.score === b.score && a.gamesPlayed === b.gamesPlayed).map((e) => ({
        rank: e.rank,
        playerId: e.playerId,
        name: e.playerName,
        title: e.title,
        rating: e.rating,
        teamId: e.teamId,
        teamName: e.teamName,
        games: e.gamesPlayed,
        points: e.score,
        percentage: Math.round((e.score / e.gamesPlayed) * 1000) / 10,
      })),
    })),
    ...counts(boards),
  };
}

/** One page of a list (review m3: a season list is paged, never cut). */
export interface StatsListPage {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Lines per page of a season list (pages and JSON). */
export const SEASON_STATS_PAGE_SIZE = 50;

/** The requested page of a list, clamped to its pages (1-based; a bad value is page 1). */
export function pageOf<T>(rows: readonly T[], requested: number | undefined, pageSize: number): { rows: T[]; page: StatsListPage } {
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const raw = Number.isFinite(requested) ? Math.trunc(requested as number) : 1;
  const page = Math.min(Math.max(raw, 1), totalPages);
  return { rows: rows.slice((page - 1) * pageSize, page * pageSize), page: { page, pageSize, total: rows.length, totalPages } };
}

/**
 * A season's statistics across its published divisions, or one club's
 * (`clubId`: the seats of the club's teams only; a person in two of its
 * teams is one line). The minimum games: the default rule over the most
 * rounds any division counted (the divisions' own settings are per division).
 */
export function seasonStatsView(
  input: LeagueStatsInput,
  opts: {
    clubId?: string;
    /**
     * A season's lists are paged (review m3, the repo's pagination rule: a
     * season-wide list is a large pool; the ranks are the whole list's). A
     * club's lists are bounded by the club and come whole.
     */
    pages?: { topScorers?: number; bestPercentage?: number };
  } = {},
): Omit<StatsViewJson, "perBoard"> & { pages?: { topScorers: StatsListPage; bestPercentage: StatsListPage } } {
  const teamIds = opts.clubId
    ? new Set(input.boards.flatMap((b) => [b.whiteTeam, b.blackTeam]).filter((t) => t && t.clubId === opts.clubId).map((t) => t!.id))
    : undefined;
  const boards = teamIds ? input.boards.filter((b) => teamIds.has(b.whiteTeam.id) || (b.blackTeam && teamIds.has(b.blackTeam.id))) : input.boards;
  const lines = playerStatLines(boards, teamIds ? { teamIds } : {});
  const roundsCounted = Math.max(0, ...input.divisions.map((d) => d.roundsCounted));
  const minGames = statsMinGames(null, roundsCounted);
  const scorers = withRanks(topScorers(lines), sameTopScore).map(lineJson);
  const percentage = withRanks(bestPercentage(lines, minGames), samePercentage).map(lineJson);
  if (opts.clubId) return { minGames, roundsCounted, minGamesSet: false, topScorers: scorers, bestPercentage: percentage, ...counts(boards) };
  const a = pageOf(scorers, opts.pages?.topScorers, SEASON_STATS_PAGE_SIZE);
  const b = pageOf(percentage, opts.pages?.bestPercentage, SEASON_STATS_PAGE_SIZE);
  return {
    minGames,
    roundsCounted,
    minGamesSet: false,
    topScorers: a.rows,
    bestPercentage: b.rows,
    pages: { topScorers: a.page, bestPercentage: b.page },
    ...counts(boards),
  };
}
