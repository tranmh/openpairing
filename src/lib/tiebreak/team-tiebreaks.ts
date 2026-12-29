import { isMiniTableDirectEncounter, teamBuchholz, teamDirectEncounter, teamSonnebornBerger } from "./team-unplayed-rounds";
import type { TeamTiebreakFn } from "./team-types";

/** Return cumulative match points. */
export const calculateTeamMatchPoints: TeamTiebreakFn = (ctx, teamId) => {
  return (ctx.teamMatchPoints.get(teamId) ?? 0) + (ctx.totalsAdjustment?.get(teamId)?.matchPoints ?? 0);
};

/**
 * Return cumulative board game points — with the team's own deductions
 * (`totalsAdjustment`: penalties, the SVW § 15 (6) deduction), as its row.
 */
export const calculateTeamGamePoints: TeamTiebreakFn = (ctx, teamId) => {
  return (ctx.teamGamePoints.get(teamId) ?? 0) + (ctx.totalsAdjustment?.get(teamId)?.gamePoints ?? 0);
};

/**
 * Team Buchholz: the sum of the opponents' match points. Unplayed rounds
 * (bye, not paired, a match one team did not come to) follow FIDE C.07
 * art. 15 / 16 like the individual Buchholz (`team-unplayed-rounds.ts`).
 */
export const calculateTeamBuchholz: TeamTiebreakFn = (ctx, teamId) => teamBuchholz(ctx, teamId);

/**
 * Team Sonneborn-Berger: the sum of (opponent's match points × match result),
 * the result 1 / ½ / 0 from the board points (`teamMatchOutcome`: a 0–0
 * match is a loss for both). Unplayed rounds follow FIDE C.07 art. 15 / 16
 * (`team-unplayed-rounds.ts`): in a Swiss round a dummy with the team's own
 * match points (capped), with the result the awarded match points stand for.
 */
export const calculateTeamSonnebornBerger: TeamTiebreakFn = (ctx, teamId) =>
  teamSonnebornBerger(ctx, teamId);

/**
 * Team direct encounter (FIDE C.07 art. 13.3 / 6): among the teams tied
 * before it, the number of tied teams this team is ranked ahead of by their
 * matches against each other — match points first, board points when match
 * points separate nobody; groups of any size; only what the standings credit.
 */
export const calculateTeamDirectEncounter: TeamTiebreakFn = (ctx, teamId, params) =>
  teamDirectEncounter(ctx, teamId, (params?.groupTeamIds as string[] | undefined) ?? [], {
    miniTable: isMiniTableDirectEncounter(params),
  });
