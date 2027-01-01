import { boardScoringResult } from "@/lib/pairing/team-score";
import { db } from "@/lib/db";
import { effectiveRating } from "@/lib/pairing/rating-snapshot";
import { buildTeamContext } from "./team-context";
import {
  resolveTeamCreditCutoffs,
  SCHEDULED_ROUND_INCLUDE,
  storedTeamWithdrawals,
  toTeamCreditRound,
} from "./withdrawal-cutoffs";
import { decidingBorders, forfeitDeductibleBoardPoints, penaltiesInEffect, type DecidingBorderSlots } from "./league-options";
import { roundsOfRoster } from "./calculator";
import { rankTeamStandings } from "./team-ranking";
import type { TeamData, TeamRoundData, TeamStandingsResult } from "./team-types";
import type { StandingsScope } from "./types";
import { loadStruckTeamIds } from "./struck-teams";
import { heldBackByRule, playedRoundsOf, TABLE_ROUND_STAGE_SELECT, tableRuleOf } from "@/lib/league/played-matches";
import { reportAwaitsApproval } from "@/lib/league/match-decided";
import { tableRoundsWhere } from "@/lib/league/played-matches-load";
import { loadIsFinalTable } from "@/lib/league/final-table";
import { SEASON_FACT_SELECT } from "@/lib/league/season-fact";

/**
 * Team standings (match points + configured team tiebreak chain).
 *
 * `scope` is the team mirror of {@link calculateStandings}'s stage scope:
 * `stageId` restricts the folded rounds to one stage of a pipeline,
 * `entrantIds` the ranked field to that stage's `StageSlot` roster (team ids).
 * Omitted → whole-tournament behavior, unchanged for every pre-stage caller.
 */
export async function calculateTeamStandings(
  tournamentId: string,
  upToRound?: number,
  scope?: StandingsScope,
  options: {
    /**
     * false = the points the teams are paired on: no point deduction (the
     * pairing lists' "points before the round", Phase 2b review finding 13 —
     * the Swiss team engine pairs on the matches' outcomes, never on a
     * deduction; deductions are a matter of the table).
     */
    penalties?: boolean;
    /**
     * A public surface (Phase 5 review M1): a division that does not release
     * captain results before approval (`leagueReleaseResults` off) has a
     * report awaiting approval held back — the match is open in this table.
     */
    publicView?: boolean;
    /** With the decided matches of rounds not completed yet (preview of the next stage). */
    live?: boolean;
  } = {},
): Promise<TeamStandingsResult> {
  // 1. Load tournament settings
  const tournament = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      type: true,
      rrMode: true,
      pairingsAccordingTo: true,
      sortingDisplay: true,
      pointsForBye: true,
      matchPointsForBye: true,
      boardCount: true,
      rounds: true,
      leagueStrikeWithdrawnPercent: true,
      // Phase 2b (league regulations): scoring, options, zone slots.
      leagueMatchPointsWin: true,
      leagueMatchPointsDraw: true,
      leagueMatchPointsLoss: true,
      leagueMatchPointsForfeitLoss: true,
      leagueOutcomeHalfBoards: true,
      leagueWithdrawnLast: true,
      leagueForfeitDeduction: true,
      leagueDeductionTitle: true,
      promotionSlots: true,
      relegationSlots: true,
      promotionPlayoff: true,
      relegationPlayoff: true,
      // Point deductions (P5), read with the settings: one query.
      teamPenalties: { select: { teamId: true, matchPoints: true, boardPoints: true, fromRound: true } },
      // Phase 3 (part C): a league round robin counts what is played.
      ...SEASON_FACT_SELECT,
      // Phase 5 review M1: a public table reads the release flag.
      ...(options.publicView ? { leagueReleaseResults: true } : {}),
    },
  });
  if (!tournament) throw new Error("Tournament not found");

  // 2. Load teams with members + ratings (stage scope → that stage's roster)
  const rosterIds =
    scope?.entrantIds && scope.entrantIds.length > 0 ? scope.entrantIds : undefined;
  const dbTeams = await db.team.findMany({
    where: {
      tournamentId,
      ...(rosterIds ? { id: { in: rosterIds } } : {}),
    },
    include: {
      members: {
        orderBy: { boardNumber: "asc" },
        include: {
          player: {
            select: {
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

  const teams: TeamData[] = dbTeams.map((t) => {
    const boardMembers = t.members.filter((m) => m.boardNumber <= tournament.boardCount);
    const avgRating = boardMembers.length > 0
      ? boardMembers.reduce(
          (sum, m) => sum + effectiveRating(m.player, tournament.sortingDisplay),
          0,
        ) / boardMembers.length
      : 0;

    return {
      id: t.id,
      name: t.name,
      shortName: t.shortName,
      startingRank: t.startingRank,
      averageRating: Math.round(avgRating),
      ...(t.active === false ? { withdrawn: true } : {}),
    };
  });

  // 3. Load completed rounds with team pairings + board pairings. A team
  // round robin stage of a league season (Phase 3, part C: `roundCountsPlayed`,
  // keyed on each round's stage system) also reads the decided matches of
  // rounds not completed yet — a postponed match keeps its round open for
  // weeks; every other tournament: completed rounds only. The same filter
  // every table surface reads (`tableRoundsWhere` + `playedRoundsOf`).
  const tableRule = { ...tableRuleOf(tournament, { publicView: options.publicView }), ...(options.live ? { live: true } : {}) };
  const whereClause = tableRoundsWhere(tournamentId, tableRule, { upToRound, stageId: scope?.stageId });

  const dbRounds = await db.round.findMany({
    where: whereClause,
    orderBy: { roundNumber: "asc" },
    include: {
      ...SCHEDULED_ROUND_INCLUDE,
      ...TABLE_ROUND_STAGE_SELECT,
      teamPairings: {
        include: {
          boardPairings: {
            select: {
              boardNumber: true,
              whitePlayerId: true,
              blackPlayerId: true,
              result: true,
              officialResult: true,
              whiteIsHome: true,
            },
          },
        },
      },
    },
  });

  // A grouped stage's round only other groups played is no round of this
  // group's table (`roundsOfRoster`).
  const countedRounds = playedRoundsOf(dbRounds, tableRule);
  // Phase 5 review M1: the captain reports awaiting approval the table counts
  // (marked) or holds back (a public table, release flag off).
  const reportCounts = { unconfirmed: 0, held: 0 };
  for (const r of dbRounds) {
    for (const tp of r.teamPairings) {
      if (!reportAwaitsApproval(tp.reportStatus) || tp.awayTeamId === null) continue;
      if (heldBackByRule(tableRule, tp)) reportCounts.held++;
    }
  }
  for (const r of countedRounds) {
    for (const tp of r.teamPairings) if (tp.awayTeamId !== null && reportAwaitsApproval(tp.reportStatus)) reportCounts.unconfirmed++;
  }
  const rounds: TeamRoundData[] = roundsOfRoster(countedRounds, scope, (r) =>
    r.teamPairings.flatMap((tp) => [tp.homeTeamId, tp.awayTeamId]),
  ).map((r) => ({
    roundNumber: r.roundNumber,
    scheduled: toTeamCreditRound(r, tournament).scheduled,
    // The teams of the matches left out (still open): no bye, no unplayed round (review finding 4).
    ...(r.openTeamIds ? { openTeamIds: new Set(r.openTeamIds) } : {}),
    teamPairings: r.teamPairings.map((tp) => ({
      homeTeamId: tp.homeTeamId,
      awayTeamId: tp.awayTeamId,
      homeScore: tp.homeScore,
      awayScore: tp.awayScore,
      // League WTO port, phase 5: scored by a withdrawal (a boardless match's side).
      ...(tp.withdrawalForfeit ? { withdrawalForfeit: true } : {}),
      boardPairings: tp.boardPairings.map((bp) => ({
        boardNumber: bp.boardNumber,
        whitePlayerId: bp.whitePlayerId,
        blackPlayerId: bp.blackPlayerId,
        // The official score where the director set one (team leagues,
        // Phase 5): the team tiebreaks (Berlin) count what the match score counts.
        result: boardScoringResult(bp),
        // The played result beside an official score: the § 15 (6) floor.
        ...(bp.officialResult ? { playedResult: bp.result } : {}),
        whiteIsHome: bp.whiteIsHome,
      })),
    })),
  }));

  // 4. Load tiebreak config
  const tiebreakConfigs = await db.tiebreakConfig.findMany({
    where: { tournamentId },
    orderBy: { priority: "asc" },
  });

  // 5. Build context. What a withdrawn team keeps of its byes / matches not
  // come to, decided over every completed round (not only the folded ones) so
  // "after round N" and a stage's table credit what the full table credits
  // for those rounds — the individual rule (tiebreak/withdrawal.ts).
  const creditCutoffs = await resolveTeamCreditCutoffs({
    tournamentId,
    tournament,
    withdrawnIds: new Set(dbTeams.filter((t) => t.active === false).map((t) => t.id)),
    folded: rounds,
    foldedIsAll: upToRound === undefined && !scope?.stageId,
    // P7: the round a withdrawn team's results stand up to, where stored.
    stored: storedTeamWithdrawals(dbTeams),
  });

  // The regulation option of a league division (SVW WTO § 8 (2)): a team
  // withdrawn after coming to fewer than X % of its matches has them struck.
  // The same set the progress table, the crosstables and the exports read
  // (`loadStruckTeamIds`), as of the table's round.
  const struckTeamIds = tournament.leagueStrikeWithdrawnPercent
    ? await loadStruckTeamIds(tournamentId, { upToRound, stageId: scope?.stageId, publicView: options.publicView })
    : new Set<string>();

  const ctx = buildTeamContext(
    teams,
    rounds,
    {
      pairingsAccordingTo: tournament.pairingsAccordingTo,
      sortingDisplay: tournament.sortingDisplay,
      pointsForBye: tournament.pointsForBye,
      matchPointsForBye: tournament.matchPointsForBye,
      boardCount: tournament.boardCount,
      leagueMatchPointsWin: tournament.leagueMatchPointsWin,
      leagueMatchPointsDraw: tournament.leagueMatchPointsDraw,
      leagueMatchPointsLoss: tournament.leagueMatchPointsLoss,
      leagueMatchPointsForfeitLoss: tournament.leagueMatchPointsForfeitLoss,
      leagueOutcomeHalfBoards: tournament.leagueOutcomeHalfBoards,
    },
    creditCutoffs,
    { struckTeamIds },
  );

  // The league regulation options (Phase 2b): point deductions in effect for
  // this table, withdrawn teams last, the § 15 (6) deduction of the final table.
  const inField = new Set(teams.map((t) => t.id));
  // Point deductions belong to the division's own table (Phase 2b review
  // finding 17): the whole tournament's, or its first stage's — not a later
  // stage of a pipeline (a knockout or play-off appended to the season).
  const candidates = options.penalties === false ? [] : (tournament.teamPenalties ?? []).filter((p) => inField.has(p.teamId));
  const storedPenalties = candidates.length > 0 && (await penaltiesApplyToScope(scope)) ? candidates : [];
  // § 15 (6) applies to the final table only (`loadIsFinalTable`: every
  // round there, every match decided, the last table asked for — whether or
  // not a round was named), never to a stage's table.
  const forfeitDeduction =
    tournament.leagueForfeitDeduction && !scope?.stageId && (await loadIsFinalTable(tournamentId, tournament, upToRound, tableRule, struckTeamIds))
      ? finalTableDeduction(tournament, ctx.rounds, teams)
      : null;

  const ranked = rankTeamStandings(ctx, teams, tiebreakConfigs, {
    penalties: penaltiesInEffect(storedPenalties, upToRound),
    withdrawnLast: tournament.leagueWithdrawnLast,
    forfeitDeduction,
  });
  // League WTO port, phase 5 (SVW WTO § 8 (2)): a withdrawn team's treatment
  // for the footnotes — struck, or matches scored lost by forfeit by rule.
  const forfeitRest = new Set<string>();
  for (const r of rounds)
    for (const tp of r.teamPairings)
      if (tp.withdrawalForfeit) for (const id of [tp.homeTeamId, tp.awayTeamId]) if (id) forfeitRest.add(id);
  if (struckTeamIds.size > 0 || forfeitRest.size > 0) {
    for (const row of ranked.rows) {
      if (!row.withdrawn) continue;
      if (struckTeamIds.has(row.teamId)) row.withdrawal = "STRUCK";
      else if (forfeitRest.has(row.teamId)) row.withdrawal = "FORFEIT_REST";
    }
  }
  const withCounts = reportCounts.unconfirmed > 0 || reportCounts.held > 0 ? { ...ranked, reportCounts } : ranked;
  return struckTeamIds.size > 0 ? { ...withCounts, struckTeamIds: [...struckTeamIds] } : withCounts;
}

/**
 * Whether a table of `scope` shows the point deductions: the whole
 * tournament's table and its first stage's (index 0), where the league is
 * played — never a later stage's (review finding 17, decided: stage 0).
 */
async function penaltiesApplyToScope(scope: StandingsScope | undefined): Promise<boolean> {
  if (!scope?.stageId) return true;
  const stage = await db.stage.findUnique({ where: { id: scope.stageId }, select: { index: true } });
  return stage?.index === 0;
}

/** The SVW § 15 (6) deduction's inputs (the final table: `loadIsFinalTable`). */
function finalTableDeduction(
  tournament: DecidingBorderSlots & { boardCount: number },
  rounds: readonly TeamRoundData[],
  teams: readonly TeamData[],
): { deductible: Map<string, number>; borders: number[] } {
  const withdrawn = teams.filter((t) => t.withdrawn).length;
  return {
    deductible: forfeitDeductibleBoardPoints(rounds, tournament.boardCount),
    borders: decidingBorders(tournament, teams.length - withdrawn),
  };
}
