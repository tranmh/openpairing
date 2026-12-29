import { computeTeamScore } from "@/lib/pairing/converter";
import { teamScoringRule } from "@/lib/team/bye-points";
import { teamMatchCredits, teamMatchUnplayed, teamUnplayedCreditCutoffs, withoutStruckMatches } from "./withdrawal";
import type {
  TeamData,
  TeamRoundData,
  TeamTournamentSettings,
  TeamContext,
  TeamOpponentResult,
} from "./team-types";

/**
 * Whether the standings credit this match (or bye) to the team: always for an
 * active team; for a withdrawn team the match it came to and the byes /
 * matches not come to up to its cutoff round (`teamMatchCredits`). One rule
 * for its match points, board points and the board-based tiebreaks
 * (TEAM_BERLIN).
 */
export function teamCreditsMatch(
  teams: ReadonlyMap<string, TeamData>,
  cutoffs: ReadonlyMap<string, number> | undefined,
  teamId: string,
  tp: TeamRoundData["teamPairings"][number],
  roundNumber: number,
): boolean {
  return !teams.get(teamId)?.withdrawn || teamMatchCredits(tp, teamId, roundNumber, cutoffs?.get(teamId));
}

/**
 * Build pre-computed context from team tournament data.
 * Called once per standings request.
 */
export function buildTeamContext(
  teams: TeamData[],
  inputRounds: TeamRoundData[],
  tournament: TeamTournamentSettings,
  /**
   * Withdrawn team → last round whose bye / match not come to still counts
   * (`teamUnplayedCreditCutoffs`, read over every completed round by
   * `resolveTeamCreditCutoffs`). Absent: derived from `rounds`.
   */
  creditCutoffs?: ReadonlyMap<string, number>,
  options: {
    /**
     * Withdrawn teams whose every match is struck (`struckWithdrawnTeams`, the
     * regulation option `leagueStrikeWithdrawnPercent`): their matches and byes
     * leave the table — their own results and their opponents' against them.
     */
    struckTeamIds?: ReadonlySet<string>;
  } = {},
): TeamContext {
  const struck = options.struckTeamIds;
  const rounds = struck && struck.size > 0 ? withoutStruckMatches(inputRounds, struck) : inputRounds;
  // The rounds a struck match left empty, per team (both sides): read by the
  // unplayed-rounds rule as no round at all (not a bye the team asked for).
  const struckRounds = new Map<string, Set<number>>();
  if (struck && struck.size > 0) {
    for (const round of inputRounds) {
      for (const tp of round.teamPairings) {
        if (!struck.has(tp.homeTeamId) && (tp.awayTeamId === null || !struck.has(tp.awayTeamId))) continue;
        for (const id of [tp.homeTeamId, tp.awayTeamId]) {
          if (id === null) continue;
          if (!struckRounds.has(id)) struckRounds.set(id, new Set());
          struckRounds.get(id)!.add(round.roundNumber);
        }
      }
    }
  }
  const teamMap = new Map<string, TeamData>();
  const teamMatchPoints = new Map<string, number>();
  const teamGamePoints = new Map<string, number>();
  const teamOpponents = new Map<string, TeamOpponentResult[]>();

  for (const t of teams) {
    teamMap.set(t.id, t);
    teamMatchPoints.set(t.id, 0);
    teamGamePoints.set(t.id, 0);
    teamOpponents.set(t.id, []);
  }

  // A withdrawn team keeps every match it came to and the byes / matches not
  // come to before the withdrawal; those after it credit it neither match
  // points nor board points (withdrawal.ts, the individual rule). Its
  // opponents keep their result, and their tiebreaks read the withdrawn team's
  // credited match points.
  const cutoffs =
    creditCutoffs ??
    teamUnplayedCreditCutoffs(
      teams.filter((t) => t.withdrawn).map((t) => t.id),
      rounds,
    );
  const scoring = teamScoringRule(tournament);
  const credits = (teamId: string, tp: TeamRoundData["teamPairings"][number], roundNumber: number) =>
    teamCreditsMatch(teamMap, cutoffs, teamId, tp, roundNumber);

  for (const round of rounds) {
    for (const tp of round.teamPairings) {
      const { homeTeamId, awayTeamId, homeScore, awayScore } = tp;

      if (awayTeamId === null) {
        if (!credits(homeTeamId, tp, round.roundNumber)) continue;
        // Bye: award configured points
        teamMatchPoints.set(
          homeTeamId,
          (teamMatchPoints.get(homeTeamId) ?? 0) + tournament.matchPointsForBye,
        );
        teamGamePoints.set(
          homeTeamId,
          (teamGamePoints.get(homeTeamId) ?? 0) + tournament.pointsForBye * tournament.boardCount,
        );
        continue;
      }

      // Match points for both sides, by the division's scoring rule (a loss
      // in a match the team did not come to may be worth less).
      const homeMP = computeTeamScore(homeScore, awayScore, scoring, { forfeited: teamMatchUnplayed(tp, homeTeamId) });
      const awayMP = computeTeamScore(awayScore, homeScore, scoring, { forfeited: teamMatchUnplayed(tp, awayTeamId) });

      if (credits(homeTeamId, tp, round.roundNumber)) {
        teamMatchPoints.set(homeTeamId, (teamMatchPoints.get(homeTeamId) ?? 0) + homeMP);
        teamGamePoints.set(homeTeamId, (teamGamePoints.get(homeTeamId) ?? 0) + homeScore);
      }
      if (credits(awayTeamId, tp, round.roundNumber)) {
        teamMatchPoints.set(awayTeamId, (teamMatchPoints.get(awayTeamId) ?? 0) + awayMP);
        teamGamePoints.set(awayTeamId, (teamGamePoints.get(awayTeamId) ?? 0) + awayScore);
      }

      // Build opponent records
      teamOpponents.get(homeTeamId)?.push({
        opponentId: awayTeamId,
        matchPoints: homeMP,
        gamePoints: homeScore,
        roundNumber: round.roundNumber,
      });
      teamOpponents.get(awayTeamId)?.push({
        opponentId: homeTeamId,
        matchPoints: awayMP,
        gamePoints: awayScore,
        roundNumber: round.roundNumber,
      });
    }
  }

  return {
    teams: teamMap,
    rounds,
    teamMatchPoints,
    teamGamePoints,
    teamOpponents,
    tournament,
    creditCutoffs: cutoffs,
    ...(struckRounds.size > 0 ? { struckRounds } : {}),
  };
}
