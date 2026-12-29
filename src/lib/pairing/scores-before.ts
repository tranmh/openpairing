import type { StagePairingSystem } from "@/generated/prisma/client";
import { scoresGoingIntoRound } from "@/lib/public/pairing-points";
import { calculateTeamStandings } from "@/lib/tiebreak/team-calculator";

/**
 * Points each entrant takes INTO a round, for the arbiter's pairing list and
 * manual-pairing editor (the public pairings page shows the same figure via
 * `scoresGoingIntoRound`).
 *
 * - `individual` — Swiss / Round-Robin / WAM: the player's standings score
 *   after round n-1 (byes, forfeits, points systems handled exactly like the
 *   standings table).
 * - `team` — Swiss-team / RR-team: the team's match points after round n-1.
 * - `null` — knockout brackets and placement brackets: a running score is
 *   meaningless when a match decides who goes on, so nothing is computed.
 */
export type ScoresBeforeKind = "individual" | "team" | null;

export function scoresBeforeKind(system: StagePairingSystem): ScoresBeforeKind {
  switch (system) {
    case "SWISS":
    case "ROUND_ROBIN":
    case "WAM":
      return "individual";
    case "SWISS_TEAM":
    case "RR_TEAM":
      return "team";
    case "KNOCKOUT":
    case "KNOCKOUT_TEAM":
    case "PLACEMENT_BRACKET":
      return null;
  }
}

export interface ScoresBeforePayload {
  /** playerId → points before the round (individual list systems). */
  scoresBefore?: Record<string, number>;
  /** teamId → match points before the round (team list systems). */
  teamScoresBefore?: Record<string, number>;
}

/**
 * Team match points carried into `round` (standings after round n-1) — the
 * points the teams are paired on: without point deductions (Phase 2b review
 * finding 13, decided). The Swiss team engine pairs on the matches'
 * outcomes; a deduction is a matter of the table (the standings show it,
 * with its footnote), so the pairing list and the engine agree.
 */
async function teamMatchPointsGoingIntoRound(
  tournamentId: string,
  round: number,
): Promise<Record<string, number>> {
  if (round <= 1) return {};
  const standings = await calculateTeamStandings(tournamentId, round - 1, undefined, { penalties: false });
  return Object.fromEntries(standings.rows.map((r) => [r.teamId, r.matchPoints]));
}

/**
 * The scores-before payload for one round. One standings computation at most;
 * round 1 and brackets compute nothing.
 */
export async function loadScoresBefore(
  tournamentId: string,
  roundNumber: number,
  system: StagePairingSystem,
): Promise<ScoresBeforePayload> {
  const kind = scoresBeforeKind(system);
  if (kind === "individual") {
    const scores = await scoresGoingIntoRound(tournamentId, roundNumber);
    return { scoresBefore: Object.fromEntries(scores) };
  }
  if (kind === "team") {
    return { teamScoresBefore: await teamMatchPointsGoingIntoRound(tournamentId, roundNumber) };
  }
  return {};
}
