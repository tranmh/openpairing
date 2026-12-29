/**
 * The public team page of a league division (docs/plans/team-leagues.md,
 * Phase 6): the team, its place in the division's public table, its
 * fixtures with results, and its squad — every player who is on the team's
 * roster or played a board for it, with appearances, points, percentage and
 * performance (`player-stats.ts`, the seats of this team only).
 *
 * The squad is the team's Player rows (its members and whoever sat for it),
 * never the season's squad list (`SquadEntry`): a squad entry nobody fielded
 * stays the club's administration data. In a lineup division (review M1) the
 * members are the squad entries a lineup materialised — the first side's the
 * moment it is submitted — so there the squad is only the members with a
 * publicly named board (`public-lineup-players.ts`), and there is no roster
 * board (a member's `boardNumber` is the order of first being fielded, not a
 * board): `rosterBoard` is null and the page drops the column. A player
 * erased by the profile erasure has an anonymised Player row and is shown as
 * such (as every in-tournament list shows it).
 */
import type { SortingDisplay } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getPlayerRating } from "@/lib/pairing/converter";
import { fixtureJson, teamFixtures, type FixtureJson } from "./fixtures";
import { loadTournamentFixtures } from "./fixtures-load";
import { loadDivisionTable, type DivisionTableRow, type DivisionViewTournament } from "./public-division-load";
import { loadLeagueStatsInput } from "./player-stats-load";
import { playerStatLines, type PlayerStatLine } from "./player-stats";
import { loadDivisionTableWhere, type DivisionTableWhere } from "./division-table-scope";
import { isLineupDivision } from "./lineup-mode";
import { loadPublicPlayersOf, type LineupDivisionRow } from "./public-lineup-players";

export interface SquadLine {
  playerId: string;
  name: string;
  title: string | null;
  rating: number;
  /**
   * The roster's board number (TeamMember); null: sat for the team without
   * being on its roster (a substitute), or a lineup division (no roster board).
   */
  rosterBoard: number | null;
  active: boolean;
  stats: Pick<
    PlayerStatLine,
    "games" | "points" | "percentage" | "forfeitWins" | "forfeitLosses" | "forfeitDraws" | "appearances" | "boards" | "performance" | "official"
  > | null;
}

export interface PublicTeamPage {
  team: { id: string; name: string; clubId: string | null; clubName: string | null; withdrawn: boolean };
  /**
   * The team's row of the division's one public table; null: the division
   * has no such table (`tableWhere` is not "division": a cup, groups, stages)
   * or the team is not in it.
   */
  place: (DivisionTableRow & { afterRound: number | null; teams: number }) | null;
  /** Where the division's table lives (`division-table-scope.ts`): the page links there when it is not "division". */
  tableWhere: DivisionTableWhere;
  fixtures: FixtureJson[];
  squad: SquadLine[];
  /** A lineup division: the squad is the players fielded in public, without roster boards. */
  lineupDivision: boolean;
}

export async function loadPublicTeamPage(
  division: DivisionViewTournament & LineupDivisionRow & { sortingDisplay: string },
  teamId: string,
): Promise<PublicTeamPage | null> {
  const team = await db.team.findFirst({
    where: { id: teamId, tournamentId: division.id },
    select: {
      id: true,
      name: true,
      active: true,
      leagueClubId: true,
      leagueClub: { select: { name: true } },
      members: {
        select: {
          boardNumber: true,
          player: { select: { id: true, name: true, title: true, ratingNational: true, ratingInternational: true, active: true } },
        },
      },
    },
  });
  if (!team) return null;
  const tableWhere = (await loadDivisionTableWhere([division])).get(division.id) ?? "division";
  const table = tableWhere === "division" ? await loadDivisionTable(division) : null;
  const row = table?.rows.find((r) => r.teamId === team.id) ?? null;
  const fixtures = teamFixtures(await loadTournamentFixtures(division.id), team.id).map((f) =>
    fixtureJson(f, { remarks: "public", publicView: true }),
  );
  const stats = await loadLeagueStatsInput([division.id]);
  const lines = playerStatLines(stats.boards, { teamIds: new Set([team.id]) });
  const lineByPlayer = new Map<string, PlayerStatLine>();
  for (const l of lines) for (const id of l.playerIds) lineByPlayer.set(id, l);
  const sorting = division.sortingDisplay as SortingDisplay;

  const squad: SquadLine[] = [];
  const seen = new Set<string>();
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
  const lineupDivision = isLineupDivision(division);
  const visibility = await loadPublicPlayersOf(division);
  for (const m of [...team.members].sort((a, b) => a.boardNumber - b.boardNumber)) {
    // A lineup division: a member only once a publicly named board shows him (review M1).
    if (!visibility.isPublic(division.id, m.player.id)) continue;
    seen.add(m.player.id);
    squad.push({
      playerId: m.player.id,
      name: m.player.name,
      title: m.player.title,
      rating: getPlayerRating(m.player.ratingNational, m.player.ratingInternational, sorting),
      rosterBoard: lineupDivision ? null : m.boardNumber,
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
    team: { id: team.id, name: team.name, clubId: team.leagueClubId, clubName: team.leagueClub?.name ?? null, withdrawn: !team.active },
    place: row && table ? { ...row, afterRound: table.afterRound, teams: table.rows.length } : null,
    tableWhere,
    fixtures,
    squad,
    lineupDivision,
  };
}
