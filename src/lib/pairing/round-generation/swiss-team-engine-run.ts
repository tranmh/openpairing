import type { NextResponse } from "next/server";
import { isLineupDivision } from "@/lib/league/lineup-mode";
import type { PairingEngineType, Tournament } from "@/generated/prisma/client";
import { teamMatchOutcome, teamRoundsToPastGames, teamsToPairingInput } from "@/lib/pairing/converter";
import type { TeamCreditBoard } from "@/lib/tiebreak/withdrawal";
import { getPairingEngine } from "@/lib/pairing/engine";
import { validatePairingInput, type PreflightError } from "@/lib/pairing/preflight-validation";
import type { PairingOutput } from "@/lib/pairing/types";
import type { stageSwissOverridesFromConfig } from "@/lib/stages/stage-pairing-overrides";
import { teamByeEngineScore, teamScoringRule } from "@/lib/team/bye-points";
import type { RoundTranslators } from "./context";
import type { TeamEntrant } from "./team-entrants";

export type SwissTeamEngineRound = {
  teamPairings: {
    homeTeamId: string;
    awayTeamId: string | null;
    homeScore: number;
    awayScore: number;
    /** The boards: a match a team did not come to reaches the engine as unplayed. */
    boardPairings?: readonly TeamCreditBoard[];
  }[];
};

export type SwissTeamEngineRunResult =
  | { ok: true; output: PairingOutput }
  | { ok: false; response: NextResponse };

/**
 * One Swiss team engine run (bbpPairings / JaVaFo), the twin of
 * `runSwissEngine` (swiss-engine-run.ts) for SWISS_TEAM: the engine input of
 * every team (the ineligible ones marked withdrawn), the game history and
 * cumulative match scores of the COMPLETED rounds, the controls, the
 * round-1 rating preflight, then the engine. Board ordering and the rows are
 * left to the caller (`planSwissTeamRound`).
 */
export async function runSwissTeamEngine(args: {
  tournament: Tournament;
  stageSwissOverrides: ReturnType<typeof stageSwissOverridesFromConfig>;
  /** Every team of the tournament in starting-rank order. */
  teams: TeamEntrant[];
  /** The teams to pair this round. */
  eligibleTeams: TeamEntrant[];
  /** COMPLETED rounds (game history and the TRF scores). */
  completedRounds: SwissTeamEngineRound[];
  roundNumber: number;
  t: Pick<RoundTranslators, "tp">;
  /** The answer to an engine failure (the explained ENGINE_FAILED block). */
  onEngineFailure: (failure: { message: string; engine: PairingEngineType }) => NextResponse;
  /** The answer to a failed round-1 rating preflight (`unratedPreflightAnswer`). */
  onPreflightFailure: (error: PreflightError) => NextResponse;
  /** Stop after the preflight, before the engine runs (the readiness check). Answers an empty output. */
  checkOnly?: boolean;
}): Promise<SwissTeamEngineRunResult> {
  const { tournament, stageSwissOverrides, teams, eligibleTeams, completedRounds, roundNumber: nextRoundNumber } = args;
  const { tp } = args.t;

  // Build engine input — include all teams for correct game history in TRF
  // Mark ineligible teams as withdrawn so they get "Z" in TRF
  const eligibleTeamIds = new Set(eligibleTeams.map((t) => t.id));
  const allTeamsForTrf = teams.map((t) => ({
    id: t.id,
    members: t.members.map((m) => ({
      boardNumber: m.boardNumber,
      player: m.player,
    })),
    withdrawn: !eligibleTeamIds.has(t.id),
  }));
  const pairingPlayers = teamsToPairingInput(
    allTeamsForTrf,
    tournament.boardCount,
    tournament.sortingDisplay,
    {
      unratedHandling: tournament.unratedHandling,
      unratedDefaultRating: tournament.unratedDefaultRating,
    }
  );

  // A team bye is the outcome its match points stand for — the standings give
  // it `matchPointsForBye` (altbach-day FINDING-16; it once counted as a win
  // here whatever the setting).
  const byeScore = teamByeEngineScore(tournament);
  // The division's outcome rule (the "buli" mode: own board points against
  // half the boards), the one the standings score by (src/lib/team/bye-points.ts).
  const scoring = teamScoringRule(tournament);
  const gameHistory = teamRoundsToPastGames(completedRounds, byeScore, scoring);

  // Compute cumulative scores per team for TRF injection.
  // Must use match outcomes (1/0.5/0) to match TRF game result encoding,
  // not raw board points (which would mismatch and cause bbpPairings to reject).
  const cumulativeScores = new Map<string, number>();
  for (const team of teams) {
    let total = 0;
    for (const round of completedRounds) {
      for (const tp of round.teamPairings) {
        // `teamMatchOutcome`: a 0–0 match is lost by both teams, as in the
        // history above and the standings.
        if (tp.homeTeamId === team.id) {
          total += tp.awayTeamId ? teamMatchOutcome(tp.homeScore, tp.awayScore, scoring) : byeScore;
        } else if (tp.awayTeamId === team.id) {
          total += teamMatchOutcome(tp.awayScore, tp.homeScore, scoring);
        }
      }
    }
    cumulativeScores.set(team.id, total);
  }

  // Controls for team Swiss: totalRounds keeps the TRF XXR at the real
  // tournament length (engines apply FIDE last-round rules only when the
  // paired round equals XXR), plus the optional initial-color override.
  const teamInitialColor =
    stageSwissOverrides.initialColor ?? tournament.initialColor;
  const teamControls = {
    ...(tournament.rounds > 0 ? { totalRounds: tournament.rounds } : {}),
    ...(teamInitialColor === "WHITE"
      ? { initialColor: "W" as const }
      : teamInitialColor === "BLACK"
        ? { initialColor: "B" as const }
        : {}),
  };

  // Generate pairings via bbpPairings
  const pairingInput = { players: pairingPlayers, gameHistory, controls: teamControls };

  // Round 1 only, like the individual Swiss run (runSwissEngine): from round
  // 2 on an unrated (late) team is paired as unrated instead of blocking.
  //
  // League mode (team leagues Phase 4 review finding m6): the teams have no
  // roster before their first lineup — every team is unrated, the check would
  // always refuse. The starting rank (the draw) seeds round 1.
  const teamPreflightError =
    nextRoundNumber === 1 && !isLineupDivision(tournament)
      ? validatePairingInput(
          pairingInput.players.filter((p) => !p.withdrawn),
          tournament.sortingDisplay,
          eligibleTeams.map((t) => ({ id: t.id, name: t.name })),
          {
            unratedHandling: tournament.unratedHandling,
            unratedDefaultRating: tournament.unratedDefaultRating,
          }
        )
      : null;
  // Unrated teams in round 1: explained, with the lottery and the settings
  // as ways out (altbach-day FINDING-03).
  if (teamPreflightError) {
    return { ok: false, response: args.onPreflightFailure(teamPreflightError) };
  }
  // The readiness check stops before the engine: nothing refused up to here.
  if (args.checkOnly) return { ok: true, output: { pairings: [], byes: [] } };

  let pairingOutput;
  const teamEngineType = stageSwissOverrides.pairingEngine ?? tournament.pairingEngine;
  try {
    const teamEngine = getPairingEngine(teamEngineType);
    pairingOutput = await teamEngine.generatePairingsWithTrf!(
      pairingInput,
      cumulativeScores
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : tp("generationFailed");
    // Explained, with the hand-made round (`?manual=1`, filled in the team
    // pairing editor) and the other engine as ways out.
    return { ok: false, response: args.onEngineFailure({ message, engine: teamEngineType }) };
  }
  return { ok: true, output: pairingOutput };
}
