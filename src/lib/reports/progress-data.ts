// src/lib/reports/progress-data.ts
//
// Server-side loaders for the progress table (Fortschrittstabelle). Every
// surface — dashboard report, Excel export, public crosstable page — goes
// through these so the standings, the round filter and the scoring settings
// are always the same ones the standings engine used.
import { roundWeight } from "@/lib/round-phases/phases";
import { loadLeagueTableNotes } from "@/lib/league/penalties";
import { playedRoundsOf, tableRuleOf } from "@/lib/league/played-matches";
import { tableRoundsWhere } from "@/lib/league/played-matches-load";
import { db } from "@/lib/db";
import { ENCOUNTER_SELECT, encounterConfigOf, isEncounterRound } from "@/lib/encounter/config";
import { calculateStandings } from "@/lib/tiebreak/calculator";
import { calculateTeamStandings } from "@/lib/tiebreak/team-calculator";
import { loadPublicTeamStandings } from "@/lib/standings/score-standings";
import { loadStruckTeamIds } from "@/lib/tiebreak/struck-teams";
import type { StandingsScope } from "@/lib/tiebreak/types";
import { SEASON_FACT_SELECT } from "@/lib/league/season-fact";
import {
  resolveCreditCutoffs,
  resolveTeamCreditCutoffs,
  storedTeamWithdrawals,
  SCHEDULED_ROUND_INCLUDE,
  TEAM_CREDIT_BOARD_SELECT,
  toCreditRound,
  toTeamCreditRound,
} from "@/lib/tiebreak/withdrawal-cutoffs";
import {
  buildProgressTable,
  buildTeamProgressTable,
  type ProgressTable,
  type TeamProgressTable,
} from "./progress";

export interface ProgressLoadOptions {
  /** Fold only completed rounds up to (and incl.) this round number. */
  upToRound?: number;
  /** Multi-stage pipeline scope — same semantics as `calculateStandings`. */
  scope?: StandingsScope;
  /**
   * A public surface (team leagues, Phase 5 review M1): captain reports the
   * division does not release before approval are held back, as the public
   * standings hold them back (`loadPublicTeamStandings`).
   */
  publicView?: boolean;
}

/** Same filter `calculateStandings` / `calculateTeamStandings` apply to rounds. */
function roundWhere(tournamentId: string, opts: ProgressLoadOptions) {
  return {
    tournamentId,
    status: "COMPLETED" as const,
    ...(opts.upToRound !== undefined ? { roundNumber: { lte: opts.upToRound } } : {}),
    ...(opts.scope?.stageId ? { stageId: opts.scope.stageId } : {}),
  };
}

export async function loadProgressTable(
  tournamentId: string,
  opts: ProgressLoadOptions = {},
): Promise<ProgressTable> {
  const [standings, tournament, players, rounds] = await Promise.all([
    calculateStandings(tournamentId, opts.upToRound, opts.scope),
    db.tournament.findUnique({
      where: { id: tournamentId },
      select: { pairingsAccordingTo: true, type: true, rrMode: true, roundPhases: true, ...ENCOUNTER_SELECT },
    }),
    db.player.findMany({
      where: { tournamentId },
      select: { id: true, pointsAdd: true },
    }),
    db.round.findMany({
      where: roundWhere(tournamentId, opts),
      orderBy: { roundNumber: "asc" },
      include: {
        ...SCHEDULED_ROUND_INCLUDE,
        pairings: {
          select: { whitePlayerId: true, blackPlayerId: true, result: true, encounterResults: true },
        },
      },
    }),
  ]);

  const pointsAdd = new Map(players.map((p) => [p.id, p.pointsAdd]));
  // The cutoffs the standings above credited by (same inputs, same rule).
  const schedule = { type: tournament?.type, rrMode: tournament?.rrMode };
  const creditRounds = rounds.map((r) => toCreditRound(r, schedule));
  const creditCutoffs = await resolveCreditCutoffs({
    tournamentId,
    tournament: schedule,
    withdrawnIds: new Set(standings.rows.filter((r) => r.withdrawn).map((r) => r.playerId)),
    folded: creditRounds,
    foldedIsAll: opts.upToRound === undefined && !opts.scope?.stageId,
  });

  const encounter = encounterConfigOf(tournament);
  return buildProgressTable(
    standings.rows.map((r) => ({
      playerId: r.playerId,
      name: r.name,
      rating: r.rating,
      rank: r.rank,
      score: r.score,
      withdrawn: r.withdrawn,
      pointsAdd: pointsAdd.get(r.playerId) ?? null,
    })),
    creditRounds.map((r, i) => ({
      ...r,
      ...(encounter ? { encounter: isEncounterRound(rounds[i], tournament?.type, encounter) } : {}),
      ...roundWeight(tournament, rounds[i]),
    })),
    { pairingsAccordingTo: tournament?.pairingsAccordingTo ?? null, encounter, creditCutoffs },
  );
}

export async function loadTeamProgressTable(
  tournamentId: string,
  opts: ProgressLoadOptions = {},
): Promise<TeamProgressTable> {
  const [standings, tournament, struckTeamIds] = await Promise.all([
    opts.publicView
      ? loadPublicTeamStandings(tournamentId, opts.upToRound, opts.scope)
      : calculateTeamStandings(tournamentId, opts.upToRound, opts.scope),
    db.tournament.findUnique({
      where: { id: tournamentId },
      select: {
        type: true,
        rrMode: true,
        pairingsAccordingTo: true,
        matchPointsForBye: true,
        pointsForBye: true,
        boardCount: true,
        leagueMatchPointsWin: true,
        leagueMatchPointsDraw: true,
        leagueMatchPointsLoss: true,
        leagueMatchPointsForfeitLoss: true,
        leagueOutcomeHalfBoards: true,
        leagueWithdrawnLast: true,
        teams: { where: { active: false }, select: { id: true, active: true, withdrawnAfterRound: true } },
        // Phase 3 (part C): the table rule of a league division.
        ...SEASON_FACT_SELECT,
      },
    }),
    // The struck matches the standings above left out (same round, same stage).
    loadStruckTeamIds(tournamentId, { upToRound: opts.upToRound, stageId: opts.scope?.stageId, publicView: opts.publicView }),
  ]);
  if (!tournament) throw new Error("Tournament not found");

  // The rounds the standings fold (`tableRoundsWhere` + `playedRoundsOf`: a
  // league round robin's decided matches of rounds not completed too), so the
  // cells add up to the totals (Phase 3 review finding 2).
  // A public table that holds captain results back (its standings did:
  // `reportCounts.held`, Phase 5 review M1) folds the same rounds.
  const rule = standings.reportCounts?.held ? { ...tableRuleOf(tournament), holdBackUnreleased: true } : tableRuleOf(tournament);
  // The match report's status (Phase 5): what `playedRoundsOf` decides on —
  // selected only where the rule reads it (no change outside a league season).
  const reportSelect = rule.league || rule.holdBackUnreleased ? { reportStatus: true } : {};
  const rounds = playedRoundsOf(
    await db.round.findMany({
      where: tableRoundsWhere(tournamentId, rule, { upToRound: opts.upToRound, stageId: opts.scope?.stageId }),
      orderBy: { roundNumber: "asc" },
      include: {
        ...SCHEDULED_ROUND_INCLUDE,
        teamPairings: {
          select: { homeTeamId: true, awayTeamId: true, homeScore: true, awayScore: true, ...TEAM_CREDIT_BOARD_SELECT, ...reportSelect },
        },
      },
    }),
    rule,
  );

  // The cutoffs the standings above credited by (same inputs, same rule).
  const creditRounds = rounds.map((r) => toTeamCreditRound(r, tournament));
  const creditCutoffs = await resolveTeamCreditCutoffs({
    tournamentId,
    tournament,
    withdrawnIds: new Set(standings.rows.filter((r) => r.withdrawn).map((r) => r.teamId)),
    folded: creditRounds,
    foldedIsAll: opts.upToRound === undefined && !opts.scope?.stageId,
    stored: storedTeamWithdrawals(tournament.teams),
  });

  const table = buildTeamProgressTable(
    standings.rows.map((r) => ({
      teamId: r.teamId,
      name: r.name,
      rank: r.rank,
      matchPoints: r.matchPoints,
      gamePoints: r.gamePoints,
      withdrawn: r.withdrawn,
      penalty: r.penalty,
      forfeitDeduction: r.forfeitDeduction,
    })),
    creditRounds,
    { ...tournament, creditCutoffs, struckTeamIds },
  );
  // The table's footnotes (Phase 2b review finding 12), as the standings show them.
  const notes = await loadLeagueTableNotes(tournamentId, standings.rows, opts.upToRound, tournament.leagueWithdrawnLast ?? false, standings.reportCounts);
  return notes.length > 0 ? { ...table, notes } : table;
}
