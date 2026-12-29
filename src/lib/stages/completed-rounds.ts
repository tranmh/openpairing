import { db as defaultDb } from "@/lib/db";
import type { SystemInput } from "@/lib/tournament-types";
import { isTableRound, TABLE_ROUND_STAGE_SELECT, tableRuleOf, type TableRule } from "@/lib/league/played-matches";
import { loadTableRule, tableRoundsWhere } from "@/lib/league/played-matches-load";
import { reportAwaitsApproval } from "@/lib/league/match-decided";
import type { SeasonFactRow } from "@/lib/league/season-fact";

/**
 * The rounds of a score table (of a stage, or, without a stage, of the
 * tournament), `roundNumber` ASC — the round filter of a score table: the last
 * one is the table's round, the count its "after n rounds". One query shared
 * by every table surface: the dashboard standings (round selector), the
 * kiosk standings and crosstable snapshots, the public standings and
 * crosstable pages and the progress table (docs/plans/entropy-refactoring-round-2.md,
 * Issue 5; team leagues Phase 3 review finding 2).
 *
 * The rounds are the COMPLETED ones — and, in a team round robin stage of a
 * league season (Phase 3, part C, `roundCountsPlayed`, keyed on the round's
 * stage system), also a round not completed yet that has a decided match: a
 * postponed match keeps its round open for weeks while the table goes on.
 * Every other tournament reads completed rounds only.
 *
 * `stageId` is the stage on show of a multi-stage pipeline; a classic
 * tournament passes none and reads every round.
 */
export async function loadCompletedRounds(
  tournamentId: string,
  stageId: string | undefined,
  client: Pick<typeof defaultDb, "round" | "tournament"> = defaultDb,
  /**
   * `type`: the system on show (a stage's, else the tournament type) — only a
   * hint that skips the rule's query for an individual system; omitted, the
   * tournament row is read. `upToRound`: no round after it. `rule`: the
   * table rule a caller already read (`tableRuleOf`): no query for it.
   */
  opts: {
    type?: SystemInput;
    upToRound?: number;
    rule?: TableRule;
    /**
     * A public surface (team leagues, Phase 5 review M1): in a league season,
     * when a round holds a captain result awaiting approval, the division's
     * release flag is read; off, a round whose every match awaits approval
     * is no table round (`isTableRound`). No other query, and none outside
     * a league season.
     */
    publicView?: boolean;
  } = {},
): Promise<{ roundNumber: number }[]> {
  // Final review: a public view reads the release flag with the rule (one
  // read), so a league-mode tournament outside a season holds back too.
  let rule = opts.rule ?? (await loadTableRule(tournamentId, client, opts.type, opts.publicView ? { publicView: true } : {}));
  if (!rule.league && !rule.holdBackUnreleased) {
    return client.round.findMany({
      where: tableRoundsWhere(tournamentId, rule, { stageId, upToRound: opts.upToRound }),
      orderBy: { roundNumber: "asc" },
      select: { roundNumber: true },
    });
  }
  const rounds = await client.round.findMany({
    where: tableRoundsWhere(tournamentId, rule, { stageId, upToRound: opts.upToRound }),
    orderBy: { roundNumber: "asc" },
    select: TABLE_ROUND_SELECT,
  });
  if (opts.rule && opts.publicView && !rule.holdBackUnreleased && roundsAwaitApproval(rounds)) {
    const t = await client.tournament.findUnique({ where: { id: tournamentId }, select: { leagueReleaseResults: true } });
    if (t?.leagueReleaseResults === false) rule = { ...rule, holdBackUnreleased: true };
  }
  return tableRoundsOf(rule, rounds);
}

/** The select of a round `tableRoundsOf` reads (the league path of `loadCompletedRounds`). */
export const TABLE_ROUND_SELECT = {
  roundNumber: true,
  status: true,
  ...TABLE_ROUND_STAGE_SELECT,
  teamPairings: { select: { awayTeamId: true, reportStatus: true, boardPairings: { select: { result: true, blackPlayerId: true } } } },
} as const;

type TableRoundRow = Parameters<typeof isTableRound>[1] & { roundNumber: number };

/** Whether a match of `rounds` awaits the director's approval (the release flag then matters for a public view). */
export function roundsAwaitApproval(rounds: readonly { teamPairings: readonly { reportStatus?: string | null }[] }[]): boolean {
  return rounds.some((r) => r.teamPairings.some((m) => reportAwaitsApproval(m.reportStatus)));
}

/**
 * The table rounds among `rounds` (read with `TABLE_ROUND_SELECT`, in round
 * order) — the filter of `loadCompletedRounds`'s league path, for a caller
 * that read the rounds of several tournaments at once (the league plan).
 * Outside the league rule and without a hold-back: the completed rounds.
 */
export function tableRoundsOf(rule: TableRule, rounds: readonly TableRoundRow[]): { roundNumber: number }[] {
  if (!rule.league && !rule.holdBackUnreleased) return rounds.filter((r) => r.status === "COMPLETED").map((r) => ({ roundNumber: r.roundNumber }));
  return rounds.filter((r) => isTableRound(rule, r)).map((r) => ({ roundNumber: r.roundNumber }));
}

/**
 * The round numbers the reports page and the Excel export offer as played
 * (the round picker, the default "latest round" of a table report): the
 * completed rounds — for a team round robin division of a league season the
 * table rounds of `loadCompletedRounds` (rounds with a decided match too;
 * Phase 3 review finding 2), so the report's standings name the round the
 * dashboard and the public table name. Any other tournament reads the rounds
 * it already holds (no query).
 */
export async function loadReportRoundNumbers(
  tournamentId: string,
  tournament: { type: SystemInput } & SeasonFactRow,
  roundsList: readonly { roundNumber: number; status: string }[],
  client: Pick<typeof defaultDb, "round" | "tournament"> = defaultDb,
): Promise<number[]> {
  const rule = tableRuleOf({ type: tournament.type as string, event: tournament.event ?? null, remoteLeagueSeason: tournament.remoteLeagueSeason ?? null });
  if (!rule.league) return roundsList.filter((r) => r.status === "COMPLETED").map((r) => r.roundNumber);
  return (await loadCompletedRounds(tournamentId, undefined, client, { rule })).map((r) => r.roundNumber);
}
