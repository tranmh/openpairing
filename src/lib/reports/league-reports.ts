/**
 * The data of the two league reports (team leagues, docs/plans/team-leagues.md,
 * Phase 6), read once for the HTML print view and the Excel export alike:
 *
 * - `league-top-scorers`: the division's player statistics
 *   (`divisionStatsView`: top scorers, best percentage with the minimum
 *   games, best per board) and the facts of the counting rules' footnote;
 * - `league-team-season`: per team of the division its fixtures with results
 *   and its squad with appearances, points, percentage and performance.
 *
 * **The director's view.** Both are reports of the dashboard, so they read the
 * table the dashboard and the director's exports read (src/lib/league/CLAUDE.md,
 * "Release flags"): every entered result counts, a captain result awaiting
 * approval included and marked "unconfirmed" — the standings printed beside
 * them count the same matches. The public pages read the same statistics in
 * the public view (`loadLeagueStatsInput` without options).
 *
 * Every number comes from the league modules: `loadLeagueStatsInput` +
 * `divisionStatsView` / `playerStatLines` (src/lib/league/player-stats*.ts)
 * and `loadTournamentFixtures` + `teamFixtures` (fixtures). The squad of a team
 * is assembled like the public team page's (`loadPublicTeamPage`): the roster
 * by board, then whoever sat for the team without being on its roster.
 */
import type { SortingDisplay } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getPlayerRating } from "@/lib/pairing/converter";
import { isLeagueDivisionType, type SystemInput } from "@/lib/tournament-types";
import { loadLeagueStatsInput } from "@/lib/league/player-stats-load";
import { divisionStatsView, type StatsViewJson } from "@/lib/league/player-stats-view";
import { playerStatLines, type PlayerStatLine } from "@/lib/league/player-stats";
import { loadTournamentFixtures } from "@/lib/league/fixtures-load";
import { teamFixtures } from "@/lib/league/fixtures";
import { reportAwaitsApproval } from "@/lib/league/match-decided";
import type { SquadLine } from "@/lib/league/public-team-load";
import { inLeagueSeason, type SeasonFactRow } from "@/lib/league/season-fact";

/** A division of a league season: the tournament the league reports are for (`availability.ts`). */
export function isLeagueDivisionReport(t: { type: SystemInput } & SeasonFactRow): boolean {
  return inLeagueSeason(t) && isLeagueDivisionType(t.type);
}

export interface LeagueTopScorersData {
  stats: StatsViewJson;
  /** Counted matches whose captain report awaits the director's approval (marked "unconfirmed"). */
  unconfirmedMatches: number;
}

/** The division's statistics as the director sees them. */
export async function loadLeagueTopScorers(tournamentId: string): Promise<LeagueTopScorersData> {
  const input = await loadLeagueStatsInput([tournamentId], { view: "director" });
  return {
    stats: divisionStatsView(input, tournamentId),
    unconfirmedMatches: input.divisions.find((d) => d.id === tournamentId)?.unconfirmedMatches ?? 0,
  };
}

/** One match of a team's season sheet, from the team's side. */
export interface TeamSeasonFixture {
  roundNumber: number;
  /** The effective date (`effectiveMatchFacts`); null: none yet. */
  at: Date | null;
  /** The effective venue, "name, address"; null: none. */
  venue: string | null;
  /** The team plays at home (the home side of the pairing). */
  home: boolean;
  /** The opponent's name; null: a bye. */
  opponent: string | null;
  /** The team's board points; null: not decided yet. */
  ownScore: number | null;
  opponentScore: number | null;
  /** A captain result not approved yet (`reportAwaitsApproval`). */
  unconfirmed: boolean;
  /** The match was moved from its original date. */
  postponed: boolean;
}

export interface TeamSeasonSheet {
  teamId: string;
  name: string;
  clubName: string | null;
  withdrawn: boolean;
  fixtures: TeamSeasonFixture[];
  squad: SquadLine[];
}

export interface LeagueTeamSeasonData {
  teams: TeamSeasonSheet[];
  /** Footnote facts of the squad statistics (the whole division). */
  officialBoards: number;
  struckBoards: number;
  unconfirmedMatches: number;
}

const statsOf = (l: PlayerStatLine | undefined): SquadLine["stats"] =>
  l
    ? {
        games: l.games,
        points: l.points,
        percentage: l.percentage,
        forfeitWins: l.forfeitWins,
        forfeitLosses: l.forfeitLosses,
        forfeitDraws: l.forfeitDraws,
        appearances: l.appearances,
        boards: l.boards,
        performance: l.performance,
        official: l.official,
      }
    : null;

/** Every team's season sheet, in starting-rank order. */
export async function loadLeagueTeamSeason(tournamentId: string): Promise<LeagueTeamSeasonData> {
  const input = await loadLeagueStatsInput([tournamentId], { view: "director" });
  const division = input.divisions.find((d) => d.id === tournamentId);
  const sorting = (division?.sortingDisplay ?? "NATIONAL_RATING") as SortingDisplay;
  const teams = await db.team.findMany({
    where: { tournamentId },
    orderBy: { startingRank: "asc" },
    select: {
      id: true,
      name: true,
      active: true,
      leagueClub: { select: { name: true } },
      members: {
        orderBy: { boardNumber: "asc" },
        select: {
          boardNumber: true,
          player: { select: { id: true, name: true, title: true, ratingNational: true, ratingInternational: true, active: true } },
        },
      },
    },
  });
  const fixtures = await loadTournamentFixtures(tournamentId);
  const view = divisionStatsView(input, tournamentId);

  const sheets: TeamSeasonSheet[] = teams.map((team) => {
    const lines = playerStatLines(input.boards, { teamIds: new Set([team.id]) });
    const lineByPlayer = new Map<string, PlayerStatLine>();
    for (const l of lines) for (const id of l.playerIds) lineByPlayer.set(id, l);
    const squad: SquadLine[] = [];
    const seen = new Set<string>();
    for (const m of team.members) {
      seen.add(m.player.id);
      squad.push({
        playerId: m.player.id,
        name: m.player.name,
        title: m.player.title,
        rating: getPlayerRating(m.player.ratingNational, m.player.ratingInternational, sorting),
        rosterBoard: m.boardNumber,
        active: m.player.active,
        stats: statsOf(lineByPlayer.get(m.player.id)),
      });
    }
    // Whoever sat for the team without being on its roster (a substitute materialised elsewhere).
    for (const l of lines) {
      for (const id of l.playerIds) {
        if (seen.has(id)) continue;
        seen.add(id);
        squad.push({ playerId: id, name: l.name, title: l.title, rating: l.rating, rosterBoard: null, active: true, stats: statsOf(l) });
      }
    }
    return {
      teamId: team.id,
      name: team.name,
      clubName: team.leagueClub?.name ?? null,
      withdrawn: !team.active,
      fixtures: teamFixtures(fixtures, team.id).map((f) => {
        const home = f.home.id === team.id;
        const opponent = home ? f.away : f.home;
        const venue = f.facts.venue ? [f.facts.venue.name, f.facts.venue.address].filter(Boolean).join(", ") : null;
        return {
          roundNumber: f.roundNumber,
          at: f.facts.at,
          venue,
          home,
          opponent: opponent?.name ?? null,
          ownScore: f.decided && f.away ? (home ? f.homeScore : f.awayScore) : null,
          opponentScore: f.decided && f.away ? (home ? f.awayScore : f.homeScore) : null,
          unconfirmed: f.away !== null && reportAwaitsApproval(f.reportStatus),
          postponed: f.facts.postponed,
        };
      }),
      squad,
    };
  });
  return {
    teams: sheets,
    officialBoards: view.officialBoards,
    struckBoards: view.struckBoards,
    unconfirmedMatches: division?.unconfirmedMatches ?? 0,
  };
}

/** "FM Max Muster" — the title before the name, as the report lines print it. */
export function titledName(name: string, title: string | null): string {
  return title ? `${title} ${name}` : name;
}

/** A percentage with one decimal ("66.7"), "" without games. */
export function formatPercentage(p: number | null): string {
  return p === null ? "" : p.toFixed(1);
}

/** The minimum-games footnote's key and params (the division setting or the default rule). */
export function minGamesNote(stats: Pick<StatsViewJson, "minGames" | "minGamesSet" | "roundsCounted">): {
  key: "leagueStatsNoteMinGamesSet" | "leagueStatsNoteMinGamesDefault";
  params: { minGames: number; rounds: number };
} {
  return {
    key: stats.minGamesSet ? "leagueStatsNoteMinGamesSet" : "leagueStatsNoteMinGamesDefault",
    params: { minGames: stats.minGames, rounds: stats.roundsCounted },
  };
}

/**
 * The footnotes of the league reports, in order, as (namespace-relative) keys
 * of `reports` with their params: the counting rules, the performance rule,
 * the minimum games (top scorers only), the boards with an official score,
 * the struck boards, the unconfirmed results (`league.notes.unconfirmed`).
 */
export type LeagueReportNote =
  | { ns: "reports"; key: string; params?: Record<string, number> }
  | { ns: "league.notes"; key: "unconfirmed"; params: { count: number } };

export function leagueReportNotes(facts: {
  minGames?: Pick<StatsViewJson, "minGames" | "minGamesSet" | "roundsCounted">;
  officialBoards: number;
  struckBoards: number;
  unconfirmedMatches: number;
}): LeagueReportNote[] {
  const notes: LeagueReportNote[] = [
    { ns: "reports", key: "leagueStatsNoteRules" },
    { ns: "reports", key: "leagueStatsNotePerformance" },
  ];
  if (facts.minGames) {
    const m = minGamesNote(facts.minGames);
    notes.push({ ns: "reports", key: m.key, params: m.params });
  }
  if (facts.officialBoards > 0) notes.push({ ns: "reports", key: "leagueStatsNoteOfficial", params: { count: facts.officialBoards } });
  if (facts.struckBoards > 0) notes.push({ ns: "reports", key: "leagueStatsNoteStruck", params: { count: facts.struckBoards } });
  if (facts.unconfirmedMatches > 0) notes.push({ ns: "league.notes", key: "unconfirmed", params: { count: facts.unconfirmedMatches } });
  return notes;
}
