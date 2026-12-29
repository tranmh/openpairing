/**
 * The public division page of a league (docs/plans/team-leagues.md,
 * Phase 6): one JSON-serialisable view of a division — the combined table
 * and crosstable (every tiebreak column in use, zone marks, deduction and
 * report footnotes), the round-by-round progress and the fixture list by
 * match day. Read by the division page, its public JSON and the kiosk.
 *
 * Every number comes from the loaders every other surface reads, in their
 * public view (Phase 5 review M1): `loadScoreStandings(…, { publicView })`
 * (the table), `loadTeamCrosstableRounds` with the table's held-back flag
 * (the crosstable cells), `loadTeamProgressTable({ publicView })` (the
 * progress), `loadCompletedRounds({ publicView })` (the "after round N"
 * bound), `loadTournamentFixtures` + `fixtureJson({ publicView })` (the
 * fixtures). Nothing is computed here a second way.
 *
 * Scope: one table of the whole division — where the table lives is the one
 * decision of `division-table-scope.ts` (review M2). A multi-stage pipeline
 * or a grouped round robin is shown on the standings / crosstable pages,
 * which know stages and groups; the division page then shows the fixtures
 * only and says where the table is (`table: null`, `tableElsewhere`). A team
 * knockout (a cup) has no table: its bracket is the bracket tab.
 */
import { db } from "@/lib/db";
import { loadScoreStandings } from "@/lib/standings/score-standings";
import { loadCompletedRounds } from "@/lib/stages/completed-rounds";
import { buildTeamCrosstableMatrix, type TeamCrosstableRow } from "@/lib/reports/crosstable";
import { loadTeamCrosstableRounds } from "@/lib/reports/crosstable-rounds";
import { loadTeamProgressTable } from "@/lib/reports/progress-data";
import { isLeagueDivisionType, isRoundRobinSystem, type SystemInput } from "@/lib/tournament-types";
import type { TournamentType } from "@/generated/prisma/client";
import { divisionZones, hasZones, showsDivisionZones, type ZoneMark, type ZoneSlots } from "./zones";
import { loadLeagueTableNotes } from "./penalties";
import { rowHasDeduction, type LeagueTableNote } from "./table-notes";
import { loadTournamentFixtures } from "./fixtures-load";
import { fixtureJson, type FixtureJson } from "./fixtures";
import { loadDivisionTableWhere, type DivisionTableWhere } from "./division-table-scope";
import { SEASON_FACT_SELECT, inLeagueSeason } from "@/lib/league/season-fact";

/** The division columns the view reads (a public tournament row has them all). */
export interface DivisionViewTournament extends ZoneSlots {
  id: string;
  type: SystemInput;
  rounds: number;
  leagueWithdrawnLast: boolean;
}

export interface DivisionTableRow {
  rank: number;
  teamId: string;
  name: string;
  clubId: string | null;
  averageRating: number;
  matchPoints: number;
  gamePoints: number;
  /** One value per `tiebreakColumns` entry, in its order. */
  tiebreaks: number[];
  withdrawn: boolean;
  /** The totals carry a deduction (footnote). */
  deducted: boolean;
  zone: ZoneMark | null;
  /** Round robin: one cell per row of the table (same order); null = the team itself. */
  cells: TeamCrosstableRow["cells"] | null;
}

export interface DivisionTable {
  /** The last round the table counts (its "after round N"); null: none yet. */
  afterRound: number | null;
  /** The rounds the table counts. */
  roundsCounted: number;
  totalRounds: number;
  tiebreakColumns: { type: string; abbreviation: string }[];
  rows: DivisionTableRow[];
  notes: LeagueTableNote[];
  zonesShown: boolean;
  /** The crosstable cells are filled (a round robin). */
  crosstable: boolean;
}

export interface MatchDay {
  roundNumber: number;
  /** The earliest date of the round's matches (ISO), null: none dated. */
  date: string | null;
  fixtures: FixtureJson[];
}

export interface DivisionView {
  table: DivisionTable | null;
  /** The table is on the standings page (stages or groups); null: here, or none (a cup). */
  tableElsewhere: "stages" | "groups" | null;
  progress: Awaited<ReturnType<typeof loadTeamProgressTable>> | null;
  matchDays: MatchDay[];
}

/** The fixtures by match day (round), in round order; inside a day the calendar order of `fixtures`. */
export function matchDaysOf(fixtures: readonly FixtureJson[]): MatchDay[] {
  const byRound = new Map<number, FixtureJson[]>();
  for (const f of fixtures) byRound.set(f.roundNumber, [...(byRound.get(f.roundNumber) ?? []), f]);
  return [...byRound.entries()]
    .sort(([a], [b]) => a - b)
    .map(([roundNumber, list]) => {
      const dates = list.map((f) => f.facts.at).filter((d): d is string => typeof d === "string").sort();
      return { roundNumber, date: dates[0] ?? null, fixtures: list };
    });
}

/** The combined table + crosstable of a single-table division (public view). */
export async function loadDivisionTable(t: DivisionViewTournament): Promise<DivisionTable> {
  const standings = await loadScoreStandings(t.id, true, undefined, undefined, { publicView: true });
  const completed = await loadCompletedRounds(t.id, undefined, undefined, { type: t.type, publicView: true });
  const roundRobin = isRoundRobinSystem(t.type);
  const matrix = roundRobin
    ? buildTeamCrosstableMatrix(
        standings.rows,
        await loadTeamCrosstableRounds(t.id, { type: t.type, holdBackUnreleased: (standings.reportCounts?.held ?? 0) > 0 }),
      )
    : null;
  const zonesShown = showsDivisionZones({ type: String(t.type), multiStage: false, grouped: false, bracketRanked: false }) && hasZones(t);
  const marks = zonesShown ? divisionZones(standings.rows, t) : null;
  const teams = await db.team.findMany({ where: { tournamentId: t.id }, select: { id: true, leagueClubId: true } });
  const clubOf = new Map(teams.map((x) => [x.id, x.leagueClubId]));
  const afterRound = completed.at(-1)?.roundNumber ?? null;
  const notes = await loadLeagueTableNotes(t.id, standings.rows, afterRound ?? undefined, t.leagueWithdrawnLast, standings.reportCounts);
  return {
    afterRound,
    roundsCounted: completed.length,
    totalRounds: t.rounds,
    tiebreakColumns: standings.tiebreakColumns.map((c) => ({ type: c.type, abbreviation: c.abbreviation })),
    rows: standings.rows.map((r, i) => ({
      rank: r.rank,
      teamId: r.teamId,
      name: r.name,
      clubId: clubOf.get(r.teamId) ?? null,
      averageRating: r.averageRating,
      matchPoints: r.matchPoints,
      gamePoints: r.gamePoints,
      tiebreaks: standings.tiebreakColumns.map((c) => r.tiebreaks.find((tb) => tb.type === c.type)?.value ?? 0),
      withdrawn: r.withdrawn === true,
      deducted: rowHasDeduction(r),
      zone: marks ? marks[i] : null,
      cells: matrix ? (matrix[i]?.cells ?? null) : null,
    })),
    notes,
    zonesShown,
    crosstable: roundRobin,
  };
}

/** The whole division view (public). */
export async function loadDivisionView(t: DivisionViewTournament): Promise<DivisionView> {
  const fixtures = (await loadTournamentFixtures(t.id)).map((f) => fixtureJson(f, { remarks: "public", publicView: true }));
  const matchDays = matchDaysOf(fixtures);
  const where: DivisionTableWhere = (await loadDivisionTableWhere([t])).get(t.id) ?? "division";
  if (where === "bracket") return { table: null, tableElsewhere: null, progress: null, matchDays };
  if (where !== "division") return { table: null, tableElsewhere: where, progress: null, matchDays };
  const table = await loadDivisionTable(t);
  const progress = await loadTeamProgressTable(t.id, { publicView: true });
  return { table, tableElsewhere: null, progress, matchDays };
}

/** The division row every public league page reads (table, team page, match card, statistics). */
export interface PublicLeagueDivision extends DivisionViewTournament {
  type: TournamentType;
  name: string;
  publicSlug: string | null;
  sortingDisplay: string;
  leagueLineups: boolean;
  leagueReleaseLineups: boolean;
  /** Read by the public player rule of a lineup division (`public-lineup-players.ts`). */
  leagueReleaseResults: boolean;
  leagueStatsMinGames: number | null;
  boardCount: number;
  /** Null: a division checked out to the offline binary alone (no season there; review m1). */
  eventId: string | null;
}

/**
 * A published tournament as a league division (a team type in a league
 * season), or null — the public league pages answer 404 for anything else,
 * so a non-league tournament keeps exactly the pages it had.
 */
export async function loadPublicLeagueDivision(tournamentId: string): Promise<PublicLeagueDivision | null> {
  const t = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      id: true,
      name: true,
      publicSlug: true,
      type: true,
      rounds: true,
      boardCount: true,
      sortingDisplay: true,
      leagueLineups: true,
      leagueReleaseLineups: true,
      leagueReleaseResults: true,
      leagueStatsMinGames: true,
      leagueWithdrawnLast: true,
      promotionSlots: true,
      relegationSlots: true,
      promotionPlayoff: true,
      relegationPlayoff: true,
      eventId: true,
      ...SEASON_FACT_SELECT,
    },
  });
  // `inLeagueSeason`: the season's kind, or on the offline binary the division's own fact (review m1).
  if (!t || !inLeagueSeason(t) || !isLeagueDivisionType(t.type)) return null;
  const { event: _event, remoteLeagueSeason: _fact, eventId, ...rest } = t;
  void _event;
  void _fact;
  return { ...rest, eventId };
}
