/**
 * `loadScoreStandings`: the score-table standings, whatever the tournament
 * type. Kept apart from `classic-standings.ts` so its callers do not load the
 * WAM and knockout calculators. See `classic-standings.ts` for why there are
 * two loaders.
 */
import { calculateStandings } from "@/lib/tiebreak/calculator";
import { calculateTeamStandings } from "@/lib/tiebreak/team-calculator";
import { db } from "@/lib/db";
import type { StandingsResult, StandingsScope } from "@/lib/tiebreak/types";
import type { TeamStandingsResult } from "@/lib/tiebreak/team-types";

/**
 * Trailing arguments of `loadScoreStandings`. Their COUNT is significant:
 *
 * - `[]` → `f(id)` (the dashboard reports crosstable reads all rounds this way);
 * - `[round]` → `f(id, round)`, even when `round` is `undefined`;
 * - `[round, scope]` → `f(id, round, scope)` when `scope` is set, otherwise
 *   `f(id, round)` — a classic tournament never sees a third argument.
 * - `[round, scope, view]` — a public surface (team leagues, Phase 5 review
 *   M1): the team table goes through `loadPublicTeamStandings` — the call
 *   above, then only when the table counts a captain result awaiting
 *   approval and the division does not release such results, the held-back
 *   table. The individual calculator never sees it.
 */
export type ScoreStandingsArgs =
  | []
  | [round: number | undefined]
  | [round: number | undefined, scope: StandingsScope | undefined]
  | [round: number | undefined, scope: StandingsScope | undefined, view: { publicView?: boolean } | undefined];

function callScoreCalculator<R>(
  calculator: (id: string, round?: number, scope?: StandingsScope) => Promise<R>,
  tournamentId: string,
  args: ScoreStandingsArgs,
): Promise<R> {
  if (args.length === 0) return calculator(tournamentId);
  const [round, scope] = args;
  return scope ? calculator(tournamentId, round, scope) : calculator(tournamentId, round);
}

/**
 * Score-table standings: `calculateTeamStandings` when `isTeam`, otherwise
 * `calculateStandings`, regardless of the tournament type (a knockout gets the
 * Swiss-style table). See `ScoreStandingsArgs` for how the trailing arguments map
 * onto the calculator call.
 */
export function loadScoreStandings(
  tournamentId: string,
  isTeam: true,
  ...args: ScoreStandingsArgs
): Promise<TeamStandingsResult>;
export function loadScoreStandings(
  tournamentId: string,
  isTeam: false,
  ...args: ScoreStandingsArgs
): Promise<StandingsResult>;
export function loadScoreStandings(
  tournamentId: string,
  isTeam: boolean,
  ...args: ScoreStandingsArgs
): Promise<TeamStandingsResult | StandingsResult>;
export function loadScoreStandings(
  tournamentId: string,
  isTeam: boolean,
  ...args: ScoreStandingsArgs
): Promise<TeamStandingsResult | StandingsResult> {
  if (isTeam && args.length === 3 && args[2]?.publicView) {
    return loadPublicTeamStandings(tournamentId, args[0], args[1]);
  }
  return isTeam
    ? callScoreCalculator(calculateTeamStandings, tournamentId, args)
    : callScoreCalculator(calculateStandings, tournamentId, args);
}

/**
 * The team table of a public surface (team leagues, Phase 5 review M1): the
 * table every surface reads (the same calculator call, `(id, round[, scope])`),
 * and — only when it counts a captain result awaiting approval
 * (`reportCounts.unconfirmed`) — the division's release flag: off, the table
 * again with those results held back (`publicView`; `reportCounts.held`
 * tells the caller's crosstable / progress / round list to hold them back
 * too). A tournament without a captain report (every non-league one) makes
 * no other call.
 */
export async function loadPublicTeamStandings(
  tournamentId: string,
  round?: number,
  scope?: StandingsScope,
): Promise<TeamStandingsResult> {
  const table = await callScoreCalculator(calculateTeamStandings, tournamentId, scope ? [round, scope] : [round]);
  if (!table.reportCounts || table.reportCounts.unconfirmed === 0) return table;
  const t = await db.tournament.findUnique({ where: { id: tournamentId }, select: { leagueReleaseResults: true } });
  if (t?.leagueReleaseResults !== false) return table;
  return calculateTeamStandings(tournamentId, round, scope, { publicView: true });
}
