/**
 * The reads behind the played-matches rule (docs/plans/team-leagues.md,
 * Phase 3, part C; review findings 2, 13): the rule of a tournament
 * (`loadTableRule`) and the round filter every table query uses
 * (`tableRoundsWhere`). The rule is keyed on each round's stage system
 * (`roundCountsPlayed`), so the readers select `TABLE_ROUND_STAGE_SELECT`
 * with the rounds and pass them through `playedRoundsOf` / `isTableRound`.
 */
import { db } from "@/lib/db";
import { isTeamSystem, type SystemInput } from "@/lib/tournament-types";
import { COMPLETED_ONLY, tableRoundStatuses, tableRuleOf, type TableRule, type TableViewOptions } from "./played-matches";
import { SEASON_FACT_SELECT } from "@/lib/league/season-fact";

/**
 * The table rule of a tournament. `typeHint`: a caller that knows the system
 * and it is no team system (an individual tournament) skips the query — no
 * team table there; without a hint the tournament row is read.
 */
export async function loadTableRule(
  tournamentId: string,
  client: Pick<typeof db, "tournament"> = db,
  typeHint?: SystemInput,
  view: TableViewOptions = {},
): Promise<TableRule> {
  if (typeHint !== undefined && !isTeamSystem(typeHint)) return COMPLETED_ONLY;
  const t = await client.tournament.findUnique({
    where: { id: tournamentId },
    select: { type: true, ...SEASON_FACT_SELECT, ...(view.publicView ? { leagueReleaseResults: true } : {}) },
  });
  return t ? tableRuleOf(t, view) : COMPLETED_ONLY;
}

/** The `where` of a table's round query: the rule's statuses, up to a round, within a stage. */
export function tableRoundsWhere(
  tournamentId: string,
  rule: TableRule,
  opts: { upToRound?: number; stageId?: string | null } = {},
) {
  const statuses = tableRoundStatuses(rule);
  return {
    tournamentId,
    status: statuses.length === 1 ? statuses[0] : { in: statuses },
    ...(opts.upToRound !== undefined ? { roundNumber: { lte: opts.upToRound } } : {}),
    ...(opts.stageId ? { stageId: opts.stageId } : {}),
  };
}

/**
 * Whether a team tournament is a division of a league season (the match
 * facts surfaces show only there — Phase 3 review finding 12). An individual
 * tournament or one outside an event answers false without a query.
 */
export async function loadIsLeagueDivision(
  tournament: { type: SystemInput; eventId: string | null; remoteLeagueSeason?: boolean | null },
  client: Pick<typeof db, "event"> = db,
): Promise<boolean> {
  if (!isTeamSystem(tournament.type)) return false;
  // The offline binary holds no season: a checked-out division keeps the fact itself (review m1, `inLeagueSeason`).
  if (tournament.remoteLeagueSeason === true) return true;
  if (!tournament.eventId) return false;
  const event = await client.event.findUnique({ where: { id: tournament.eventId }, select: { kind: true } });
  return event?.kind === "LEAGUE_SEASON";
}
