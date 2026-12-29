/**
 * The read behind the public player statistics of a league
 * (docs/plans/team-leagues.md, Phase 6; the rules in `player-stats.ts`):
 * the boards of the matches each division's PUBLIC table counts, for one
 * division or for every published division of a season at once. The
 * director's reports (`view: "director"`) read the dashboard's table
 * instead: every entered result counts, an unapproved captain result
 * included (counted in `unconfirmedMatches`, the reports mark it).
 *
 * Queries, whatever the number of divisions, teams or players:
 * 1. the divisions (settings, release flag, teams with their clubs);
 * 2. their rounds with matches, boards and the two players;
 * 3. only when a board has no recorded side (`whiteIsHome` null): the team
 *    rosters (`boardWhiteIsHome`'s fallback);
 * 4. only for a division with the strike rule (SVW § 8 (2)) and a withdrawn
 *    team: its struck teams (`loadStruckTeamIds`, as the table reads them).
 *
 * The identity columns read for `personKeys` (ids, birth date, account,
 * e-mail) never leave this module: a `StatsPlayer` carries the name, title
 * and rating only.
 */
import type { Prisma, SortingDisplay } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getPlayerRating } from "@/lib/pairing/converter";
import { boardWhiteIsHome } from "@/lib/pairing/team-score";
import { loadStruckTeamIds } from "@/lib/tiebreak/struck-teams";
import { playedRoundsOf, tableRuleOf, TABLE_ROUND_STAGE_SELECT, tableRoundStatuses } from "./played-matches";
import { reportAwaitsApproval } from "./match-decided";
import { personKeys, type StatsBoard, type StatsPlayer, type StatsTeamRef } from "./player-stats";
import { SEASON_FACT_SELECT } from "@/lib/league/season-fact";

const STATS_PLAYER_SELECT = {
  id: true,
  name: true,
  title: true,
  ratingNational: true,
  ratingInternational: true,
  profileConsent: true,
  // Identity, for `personKeys` only.
  squadEntryId: true,
  birthDate: true,
  userId: true,
  fideId: true,
  nationalId: true,
  pkz: true,
  dwzIndex: true,
  email: true,
} as const satisfies Prisma.PlayerSelect;

type StatsPlayerRow = Prisma.PlayerGetPayload<{ select: typeof STATS_PLAYER_SELECT }>;

const DIVISION_SELECT = {
  id: true,
  name: true,
  publicSlug: true,
  type: true,
  boardCount: true,
  rounds: true,
  sortingDisplay: true,
  leagueReleaseResults: true,
  leagueStatsMinGames: true,
  leagueStrikeWithdrawnPercent: true,
  ...SEASON_FACT_SELECT,
  teams: {
    select: { id: true, name: true, active: true, leagueClubId: true },
    orderBy: { startingRank: "asc" },
  },
} as const satisfies Prisma.TournamentSelect;

/** The results a withdrawal writes into `result` (`forfeitLossResult`). */
const WITHDRAWAL_FORFEITS: ReadonlySet<string> = new Set(["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT"]);

export type StatsDivision = Prisma.TournamentGetPayload<{ select: typeof DIVISION_SELECT }> & {
  /** The rounds the public table counts (a round with at least one counted match). */
  roundsCounted: number;
  /** Counted matches of two teams whose captain report awaits the director's approval (shown "unconfirmed"). */
  unconfirmedMatches: number;
};

export interface LeagueStatsInput {
  divisions: StatsDivision[];
  boards: StatsBoard[];
}

export interface LeagueStatsOptions {
  /**
   * `public` (default): the division's public table — a captain result the
   * division does not release is held back. `director`: the dashboard's
   * table (the director's reports and exports) — every entered result counts.
   */
  view?: "public" | "director";
  /**
   * Only the matches of these teams (a club's statistics, review m3): their
   * boards and players, and the rounds counted as those matches count — the
   * club's minimum games follow the rounds its own teams have played.
   */
  teamIds?: readonly string[];
}

/**
 * The counted boards of `tournamentIds` (each a division), as a public view
 * sees them (or the director, `view: "director"`). The caller has checked the
 * tournaments are divisions it may show (published ones for a public view).
 */
export async function loadLeagueStatsInput(
  tournamentIds: readonly string[],
  opts: LeagueStatsOptions = {},
): Promise<LeagueStatsInput> {
  if (tournamentIds.length === 0) return { divisions: [], boards: [] };
  const tournaments = await db.tournament.findMany({ where: { id: { in: [...tournamentIds] } }, select: DIVISION_SELECT });
  const rounds = await db.round.findMany({
    where: {
      tournamentId: { in: tournaments.map((t) => t.id) },
      status: { in: tableRoundStatuses(true) },
      // A knockout tiebreak sub-round (rapid / Armageddon) is no league game (as the DWZ games skip it).
      koTiebreakStage: null,
    },
    orderBy: [{ tournamentId: "asc" }, { roundNumber: "asc" }],
    select: {
      tournamentId: true,
      roundNumber: true,
      status: true,
      ...TABLE_ROUND_STAGE_SELECT,
      teamPairings: {
        ...(opts.teamIds ? { where: { OR: [{ homeTeamId: { in: [...opts.teamIds] } }, { awayTeamId: { in: [...opts.teamIds] } }] } } : {}),
        orderBy: { matchNumber: "asc" },
        select: {
          id: true,
          homeTeamId: true,
          awayTeamId: true,
          reportStatus: true,
          boardPairings: {
            orderBy: { boardNumber: "asc" },
            select: {
              boardNumber: true,
              result: true,
              officialResult: true,
              withdrawalForfeit: true,
              whiteIsHome: true,
              whitePlayerId: true,
              blackPlayerId: true,
              whitePlayer: { select: STATS_PLAYER_SELECT },
              blackPlayer: { select: STATS_PLAYER_SELECT },
            },
          },
        },
      },
    },
  });

  // The rounds each table counts (`playedRoundsOf`; the public rule unless the director's view).
  const counted = new Map<string, ReturnType<typeof playedRoundsOf<(typeof rounds)[number]>>>();
  for (const t of tournaments) {
    const rule = tableRuleOf(t, { publicView: opts.view !== "director" });
    // The query read every round with a pairing; outside a league season a
    // table reads completed rounds only (`tableRoundsWhere`).
    const own = rounds.filter((r) => r.tournamentId === t.id && (rule.league || r.status === "COMPLETED"));
    counted.set(t.id, playedRoundsOf(own, rule));
  }

  // Rosters only when a board has no recorded side.
  const needsRosters = [...counted.values()].some((rs) =>
    rs.some((r) => r.teamPairings.some((tp) => tp.boardPairings.some((b) => b.whiteIsHome === null))),
  );
  const rosterOf = new Map<string, Set<string>>();
  if (needsRosters) {
    const members = await db.teamMember.findMany({
      where: { team: { tournamentId: { in: tournaments.map((t) => t.id) } } },
      select: { teamId: true, playerId: true },
    });
    for (const m of members) rosterOf.set(m.teamId, (rosterOf.get(m.teamId) ?? new Set()).add(m.playerId));
  }

  // Struck teams only where the strike rule applies and a team withdrew.
  const struckOf = new Map<string, Set<string>>();
  for (const t of tournaments) {
    if (!t.leagueStrikeWithdrawnPercent || !t.teams.some((x) => !x.active)) continue;
    struckOf.set(t.id, await loadStruckTeamIds(t.id));
  }

  // One key per person across every division read.
  const players = new Map<string, StatsPlayerRow>();
  for (const rs of counted.values())
    for (const r of rs)
      for (const tp of r.teamPairings)
        for (const b of tp.boardPairings) {
          players.set(b.whitePlayer.id, b.whitePlayer);
          if (b.blackPlayer) players.set(b.blackPlayer.id, b.blackPlayer);
        }
  const keys = personKeys([...players.values()]);

  const boards: StatsBoard[] = [];
  const divisions: StatsDivision[] = [];
  for (const t of tournaments) {
    const rs = counted.get(t.id) ?? [];
    const unconfirmedMatches = rs.reduce(
      (n, r) => n + r.teamPairings.filter((tp) => tp.awayTeamId !== null && reportAwaitsApproval(tp.reportStatus)).length,
      0,
    );
    divisions.push({ ...t, roundsCounted: rs.length, unconfirmedMatches });
    const teams = new Map<string, StatsTeamRef>(
      t.teams.map((x) => [x.id, { id: x.id, name: x.name, tournamentId: t.id, clubId: x.leagueClubId }]),
    );
    const struck = struckOf.get(t.id);
    const statsPlayer = (p: StatsPlayerRow): StatsPlayer => ({
      playerId: p.id,
      personKey: keys.get(p.id) ?? p.id,
      name: p.name,
      title: p.title,
      rating: getPlayerRating(p.ratingNational, p.ratingInternational, t.sortingDisplay as SortingDisplay),
      ...(p.profileConsent === "OPT_OUT" ? { optedOut: true } : {}),
    });
    for (const r of rs) {
      for (const tp of r.teamPairings) {
        const home = teams.get(tp.homeTeamId);
        const away = tp.awayTeamId ? (teams.get(tp.awayTeamId) ?? null) : null;
        if (!home) continue;
        const isStruck = !!struck && (struck.has(tp.homeTeamId) || (tp.awayTeamId !== null && struck.has(tp.awayTeamId)));
        for (const b of tp.boardPairings) {
          // League WTO port, phase 5 (SVW WTO § 8 (2) S. 6): a forfeit written
          // by a team's withdrawal is nobody's game — a written forfeit is left
          // out, a game played at the board counts as played.
          if (b.withdrawalForfeit && WITHDRAWAL_FORFEITS.has(b.result)) continue;
          const whiteHome = boardWhiteIsHome(
            b,
            rosterOf.get(tp.homeTeamId) ?? new Set(),
            tp.awayTeamId ? (rosterOf.get(tp.awayTeamId) ?? new Set()) : new Set(),
            tp.awayTeamId === null,
          );
          const whiteTeam = whiteHome ? home : (away ?? home);
          const blackTeam = whiteHome ? away : home;
          boards.push({
            tournamentId: t.id,
            roundNumber: r.roundNumber,
            teamPairingId: tp.id,
            boardNumber: b.boardNumber,
            result: b.result,
            officialResult: b.withdrawalForfeit ? null : b.officialResult,
            white: statsPlayer(b.whitePlayer),
            black: b.blackPlayer ? statsPlayer(b.blackPlayer) : null,
            whiteTeam,
            blackTeam,
            ...(isStruck ? { struck: true } : {}),
          });
        }
      }
    }
  }
  return { divisions, boards };
}
