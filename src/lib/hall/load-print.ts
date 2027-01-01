/**
 * What the notice board prints (docs/plans/hall-print-and-projector.md), from
 * the sources the screens read: the pairings snapshot of the kiosk with the
 * points of the arbiter's pairing list, and the tables of the standings page.
 */
import { ENCOUNTER_SELECT, encounterConfigOfRound } from "@/lib/encounter/config";
import { commonFormat, matchRows, teamMatchRows } from "./match-rows";
import { db } from "@/lib/db";
import { filterStandingsByCategory } from "@/lib/category/filter";
import { loadCategoryPlayerMap } from "@/lib/category/load-filter";
import { getPairingsSnapshot } from "@/lib/kiosk/snapshots";
import { SEASON_FACT_SELECT } from "@/lib/league/season-fact";
import { tableRuleOf } from "@/lib/league/played-matches";
import { loadReportFirstStage } from "@/lib/reports/stage-scopes";
import { scoresBeforeForRound } from "@/lib/rounds/load-round";
import { loadCompletedRounds } from "@/lib/stages/completed-rounds";
import type { StageRoundLabelData } from "@/lib/stages/round-label";
import { loadClassicStandings } from "@/lib/standings/classic-standings";
import { loadScoreStandings } from "@/lib/standings/score-standings";
import type { StandingsResult } from "@/lib/tiebreak/types";
import type { TeamStandingsResult } from "@/lib/tiebreak/team-types";
import { isRoundRobinSystem, isTeamTournament } from "@/lib/tournament-types";
import type { PrintPairing, PrintPairingGroup } from "./print-pairings";

export interface PrintPairings {
  round: number;
  /** Set for a stage of a pipeline ("Quarter-final"). */
  roundLabel: StageRoundLabelData | null;
  rounds: number[];
  team: boolean;
  /** A pairing has several games: the box is for the overall result. */
  matches: boolean;
  /** The format of every game of the round. */
  format: ReturnType<typeof commonFormat>;
  groups: PrintPairingGroup[];
}

/** Whether the round's pairings have several games each. */
async function hasEncounters(tournamentId: string, roundNumber: number): Promise<boolean> {
  const [tournament, round] = await Promise.all([
    db.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: { type: true, ...ENCOUNTER_SELECT } }),
    db.round.findUniqueOrThrow({ where: { tournamentId_roundNumber: { tournamentId, roundNumber } }, select: { pairingSystem: true, koRoundIndex: true, stage: { select: { pairingSystem: true } } } }),
  ]);
  return encounterConfigOfRound(tournament, { ...round, stagePairingSystem: round.stage?.pairingSystem }) !== null;
}

/** The round's pairings (default: the current round); null = no round is paired. */
export async function loadPrintPairings(tournamentId: string, round?: number): Promise<PrintPairings | null> {
  const [snapshot, paired] = await Promise.all([
    getPairingsSnapshot(tournamentId, round, { everyStage: true }),
    db.round.findMany({
      where: { tournamentId, status: { in: ["PAIRED", "IN_PROGRESS", "COMPLETED"] } },
      orderBy: { roundNumber: "asc" },
      select: { roundNumber: true, stageId: true },
    }),
  ]);
  if (snapshot.variant === "empty") return null;
  const stageId = paired.find((r) => r.roundNumber === snapshot.round)?.stageId ?? null;
  const { scoresBefore, teamScoresBefore } = await scoresBeforeForRound(tournamentId, snapshot.round, stageId);
  const points = (id: string, of: Record<string, number> | undefined) => (of ? (of[id] ?? 0) : null);
  const games = (rows: { boardNumber: number; whitePlayer: { id: string; name: string }; blackPlayer: { id: string; name: string } | null }[]): PrintPairing[] =>
    rows.map((p) => ({
      board: p.boardNumber,
      white: { name: p.whitePlayer.name, points: points(p.whitePlayer.id, scoresBefore) },
      black: p.blackPlayer && { name: p.blackPlayer.name, points: points(p.blackPlayer.id, scoresBefore) },
    }));
  const groups: PrintPairingGroup[] =
    snapshot.variant === "wam"
      ? snapshot.groups.map((g) => ({ name: g.groupName, pairings: games(matchRows(g.pairings)) }))
      : snapshot.variant === "individual"
        ? [{ name: null, pairings: games(matchRows(snapshot.pairings)) }]
        : [
            {
              name: null,
              pairings: teamMatchRows(snapshot.teamPairings).map((m, i) => ({
                board: i + 1,
                white: { name: m.homeTeam.name, points: points(m.homeTeam.id, teamScoresBefore) },
                black: m.awayTeam && { name: m.awayTeam.name, points: points(m.awayTeam.id, teamScoresBefore) },
              })),
            },
          ];
  return {
    round: snapshot.round,
    roundLabel: snapshot.stageRoundLabel ?? null,
    rounds: paired.map((r) => r.roundNumber),
    team: snapshot.variant === "team",
    matches:
      (snapshot.variant === "team" ? snapshot.teamPairings : snapshot.variant === "wam" ? snapshot.groups.flatMap((g) => g.pairings) : snapshot.pairings).some((p) => p.match) ||
      (snapshot.variant !== "team" && (await hasEncounters(tournamentId, snapshot.round))),
    format: commonFormat(snapshot),
    groups,
  };
}

export interface PrintStandingsRow {
  rank: number;
  name: string;
  withdrawn: boolean;
  club: string | null;
  rating: number | null;
  points: number[];
  tiebreaks: number[];
}
export interface PrintStandingsTable {
  /** A group's name; `wam` groups are named by the caller ("Group A"). */
  name: string | null;
  tiebreaks: string[];
  rows: PrintStandingsRow[];
}
export interface PrintStandings {
  round: number;
  rounds: number[];
  /** Which columns the rows fill. `rank`: a knockout ranking (place and name). */
  kind: "individual" | "team" | "rank";
  wam: boolean;
  /** The rating column: the players' Elo, or the rating the tournament uses when nobody has one. */
  ratingIsElo: boolean;
  category: string | null;
  tables: PrintStandingsTable[];
}

/** The standings page's table after the round (default: the latest); null = no round counts yet. */
export async function loadPrintStandings(tournamentId: string, round?: number, categoryId?: string): Promise<PrintStandings | null> {
  const tournament = await db.tournament.findUniqueOrThrow({
    where: { id: tournamentId },
    select: {
      type: true,
      sortingDisplay: true,
      ...SEASON_FACT_SELECT,
      stages: { orderBy: { index: "asc" }, select: { id: true } },
      roundsList: { where: { status: "COMPLETED" }, orderBy: { roundNumber: "asc" }, select: { roundNumber: true, stageId: true } },
      categoryConfigs: { select: { id: true, type: true, name: true, maxValue: true, minValue: true, genderFilter: true } },
      players: { select: { id: true, club: true, ratingInternational: true } },
    },
  });
  // The first stage's table of a pipeline, a league round robin's decided
  // matches of open rounds: the standings page's rules.
  const firstStage = tournament.stages.length > 1 ? tournament.stages[0].id : null;
  const rule = tableRuleOf(tournament);
  const completed = rule.league
    ? await loadCompletedRounds(tournamentId, firstStage ?? undefined, db, { rule })
    : tournament.roundsList.filter((r) => !firstStage || r.stageId === firstStage);
  let rounds = completed.map((r) => r.roundNumber);
  if (rounds.length === 0) return null;
  const shown = round !== undefined && rounds.includes(round) ? round : rounds[rounds.length - 1];

  const isTeam = isTeamTournament(tournament.type);
  const grouped =
    isRoundRobinSystem(tournament.type) && tournament.roundsList.some((r) => r.stageId)
      ? await loadReportFirstStage(tournamentId, tournament.roundsList.map((r) => ({ ...r, status: "COMPLETED" })), tournament.type)
      : null;

  const players = new Map(tournament.players.map((p) => [p.id, p]));
  const ratingIsElo = tournament.players.some((p) => p.ratingInternational);
  const category = tournament.categoryConfigs.find((c) => c.id === categoryId) ?? null;
  const categoryPlayers = category && !isTeam ? await loadCategoryPlayerMap(tournamentId, tournament.sortingDisplay) : null;

  const individual = (name: string | null, standings: StandingsResult): PrintStandingsTable => ({
    name,
    tiebreaks: standings.tiebreakColumns.map((c) => c.abbreviation),
    rows: (category && categoryPlayers
      ? filterStandingsByCategory(
          standings.rows,
          { type: category.type, maxValue: category.maxValue ?? 0, minValue: category.minValue, genderFilter: (category.genderFilter ?? null) as "F" | "M" | null },
          categoryPlayers,
        )
      : standings.rows
    ).map((r) => ({
      rank: r.rank,
      name: r.name,
      withdrawn: Boolean(r.withdrawn),
      club: players.get(r.playerId)?.club ?? null,
      rating: (ratingIsElo ? players.get(r.playerId)?.ratingInternational : r.rating) || null,
      points: [r.score],
      tiebreaks: r.tiebreaks.map((tb) => tb.value),
    })),
  });
  const team = (name: string | null, standings: TeamStandingsResult): PrintStandingsTable => ({
    name,
    tiebreaks: standings.tiebreakColumns.map((c) => c.abbreviation),
    rows: standings.rows.map((r) => ({
      rank: r.rank,
      name: r.name,
      withdrawn: Boolean(r.withdrawn),
      club: null,
      rating: r.averageRating || null,
      points: [r.matchPoints, r.gamePoints],
      tiebreaks: r.tiebreaks.map((tb) => tb.value),
    })),
  });

  let kind: PrintStandings["kind"] = isTeam ? "team" : "individual";
  let wam = false;
  let tables: PrintStandingsTable[];
  if (grouped?.groups) {
    tables = await Promise.all(
      grouped.groups.map(async (g) => (isTeam ? team(g.label, await loadScoreStandings(tournamentId, true, shown, g.scope)) : individual(g.label, await loadScoreStandings(tournamentId, false, shown, g.scope)))),
    );
  } else {
    const loaded = await loadClassicStandings(tournamentId, tournament.type, { round: shown });
    switch (loaded.category) {
      case "wam":
        wam = true;
        tables = loaded.standings.groups.map((g) => individual(g.groupName, g.standings));
        break;
      case "ko":
      case "ko-team":
        // A bracket's ranking is the current one, whatever the round.
        kind = "rank";
        rounds = [rounds[rounds.length - 1]];
        tables = [
          {
            name: null,
            tiebreaks: [],
            rows: loaded.standings.entries.map((e) => ({ rank: e.rank, name: e.playerName, withdrawn: false, club: players.get(e.playerId)?.club ?? null, rating: null, points: [], tiebreaks: [] })),
          },
        ];
        break;
      case "team":
        tables = [team(null, loaded.standings)];
        break;
      case "individual":
        tables = [individual(null, loaded.standings)];
        break;
    }
  }
  return { round: rounds.includes(shown) ? shown : rounds[0], rounds, kind, wam, ratingIsElo, category: categoryPlayers ? (category?.name ?? null) : null, tables: tables.filter((x) => x.rows.length > 0) };
}
