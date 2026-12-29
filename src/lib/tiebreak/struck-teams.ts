/**
 * The withdrawn teams whose matches are struck (the league regulation option
 * `Tournament.leagueStrikeWithdrawnPercent`, SVW WTO § 8 (2); finding F2 of
 * docs/plans/team-leagues-diff-findings.md), read once for every surface that
 * shows a team's results: the standings (`calculateTeamStandings`), the
 * progress table, the crosstables (dashboard, public, kiosk) and the Excel
 * exports. A struck match is shown as struck (marked, with a legend) and
 * counted by none of them.
 *
 * The rule is `struckWithdrawnTeams` (./withdrawal.ts) over every match of the
 * withdrawn teams in the tournament (in a stage: that stage's), of every
 * round — a scheduled match not reached counts as not finished; only a match
 * "regulär beendet" counts (`matchRegularlyFinished`: a game at the board, not
 * a forfeit win or a withdrawal's written forfeit; league WTO port, phase 5) —
 * with:
 * - `upToRound`: a table "after round N" strikes no team that still came to a
 *   match after round N;
 * - the planned number of matches as the denominator where the schedule is not
 *   written in one go: a round robin (`(teams − 1) × replays`, also covering a
 *   manual one) and a team Swiss (its planned rounds). A stage's table counts
 *   the matches that exist.
 *
 * No threshold or no withdrawn team: an empty set, and nothing is read but
 * the tournament row.
 */
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { isRoundRobinSystem, isSwissSystem } from "@/lib/tournament-types";
import { heldBackByRule, isMatchDecided, roundCountsPlayed, TABLE_ROUND_STAGE_SELECT, tableRuleOf, type TableRule } from "@/lib/league/played-matches";
import type { RoundStatus } from "@/generated/prisma/client";
import { struckWithdrawnTeams, type TeamStrikeMatch } from "./withdrawal";
import { SEASON_FACT_SELECT } from "@/lib/league/season-fact";

export interface StruckTeamsOptions {
  upToRound?: number;
  stageId?: string;
  /**
   * A public table (final review): a match whose captain report the division
   * holds back (`heldBackByRule`) does not tell whether the team came, as the
   * public table does not count it — the strike set is the public table's.
   */
  publicView?: boolean;
  /**
   * The client to read through: a transaction (the round-status writers read
   * the strike under their round lock, league WTO port, phase 5). Default `db`.
   */
  client?: Pick<Prisma.TransactionClient, "tournament" | "team" | "teamPairing">;
}

export async function loadStruckTeamIds(tournamentId: string, opts: StruckTeamsOptions = {}): Promise<Set<string>> {
  const client = opts.client ?? db;
  const tournament = await client.tournament.findUnique({
    where: { id: tournamentId },
    select: STRIKE_TOURNAMENT_SELECT,
  });
  const threshold = tournament?.leagueStrikeWithdrawnPercent ?? null;
  if (!tournament || !threshold) return new Set();
  const teams = await client.team.findMany({ where: { tournamentId }, select: { id: true, active: true, withdrawnAfterRound: true } });
  const withdrawn = teams.filter((t) => t.active === false);
  const withdrawnIds = withdrawn.map((t) => t.id);
  if (withdrawnIds.length === 0) return new Set();
  const withdrawnAfterRound = new Map(
    withdrawn.flatMap((t) => (typeof t.withdrawnAfterRound === "number" ? [[t.id, t.withdrawnAfterRound] as const] : [])),
  );

  const { matches, plannedMatches } = await loadTeamStrikeMatches(client, tournamentId, tournament, withdrawnIds, teams.length, opts);
  return struckWithdrawnTeams(withdrawnIds, matches, threshold, { upToRound: opts.upToRound, plannedMatches, withdrawnAfterRound });
}

/** The tournament columns `loadTeamStrikeMatches` reads. */
export const STRIKE_TOURNAMENT_SELECT = {
  type: true,
  rounds: true,
  replays: true,
  leagueStrikeWithdrawnPercent: true,
  leagueReleaseResults: true,
  ...SEASON_FACT_SELECT,
} as const;

/**
 * The matches of `teamIds` as the strike rule counts them (the one read
 * behind `loadStruckTeamIds` and the withdrawal treatment of the team PATCH,
 * src/lib/league/team-withdrawal-apply.ts): `completed` = the table counts
 * the match, and the planned matches per team as the denominator.
 */
export async function loadTeamStrikeMatches(
  client: Pick<Prisma.TransactionClient, "teamPairing">,
  tournamentId: string,
  tournament: Prisma.TournamentGetPayload<{ select: typeof STRIKE_TOURNAMENT_SELECT }>,
  teamIds: readonly string[],
  teamCount: number,
  opts: Pick<StruckTeamsOptions, "stageId" | "publicView"> = {},
): Promise<{ matches: TeamStrikeMatch[]; plannedMatches: number | undefined }> {
  const ids = [...teamIds];
  const rows = await client.teamPairing.findMany({
    where: {
      round: { tournamentId, ...(opts.stageId ? { stageId: opts.stageId } : {}) },
      OR: [{ homeTeamId: { in: ids } }, { awayTeamId: { in: ids } }],
    },
    select: {
      homeTeamId: true,
      awayTeamId: true,
      homeScore: true,
      awayScore: true,
      round: { select: { status: true, roundNumber: true, ...TABLE_ROUND_STAGE_SELECT } },
      boardPairings: { select: { result: true, blackPlayerId: true, whiteIsHome: true } },
      reportStatus: true,
      withdrawalForfeit: true,
    },
  });
  const rule = tableRuleOf(tournament, { publicView: opts.publicView });
  const plannedMatches = opts.stageId ? undefined : plannedMatchesPerTeam(tournament, teamCount);
  // A match the table counts shows whether it was finished: every match of a
  // completed round, and — a league round robin (Phase 3 review finding 3) —
  // a decided match of a round still open, as the standings count it.
  const matches = rows.map((m) => ({ ...m, completed: countsForStrike(rule, m), roundNumber: m.round.roundNumber }));
  return { matches, plannedMatches };
}

/** The matches a team is planned to play: a round robin's `(teams − 1) × cycles`, a Swiss's rounds; else none known. */
export function plannedMatchesPerTeam(
  tournament: { type: string; rounds: number; replays: number | null },
  teamCount: number,
): number | undefined {
  if (isRoundRobinSystem(tournament.type)) return Math.max(0, teamCount - 1) * Math.max(1, tournament.replays ?? 1);
  if (isSwissSystem(tournament.type)) return tournament.rounds;
  return undefined;
}

/** Whether a match tells whether the team came: its round completed, or decided in a league round robin's open round. */
function countsForStrike(
  rule: TableRule,
  m: {
    awayTeamId: string | null;
    round: { status: RoundStatus; stage?: { pairingSystem: string } | null };
    boardPairings: readonly { result: string; blackPlayerId: string | null }[];
    reportStatus?: string | null;
  },
): boolean {
  if (heldBackByRule(rule, m)) return false;
  if (m.round.status === "COMPLETED") return true;
  return roundCountsPlayed(rule, m.round) && isMatchDecided(m, m.round.status);
}
