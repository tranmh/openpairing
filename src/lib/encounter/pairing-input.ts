/**
 * What the Swiss engines need to pair a tournament with encounters by its
 * table (docs/plans/swiss-encounters.md): the table points before every round,
 * and the pairs that already met. Null with one game per round — the callers
 * then build the engine input exactly as before.
 */
import type { GameResult } from "@/generated/prisma/client";
import { gameResultToBlackScore, gameResultToScore, getByeResult } from "@/lib/pairing/converter";
import { isForfeit } from "@/lib/tiebreak/score";
import { encounterConfigOf, type EncounterColumns } from "./config";
import { encounterScoreHistory, type EncounterScoreRound } from "./points";

type EncounterTournament = Partial<EncounterColumns> & { type: string };

const ordinaryScore = (result: GameResult, isWhite: boolean) =>
  isWhite ? gameResultToScore(result) : gameResultToBlackScore(result);

/** The table points after `rounds`; null with one game per round. */
export function encounterTableScores(
  tournament: EncounterTournament,
  rounds: readonly EncounterScoreRound[],
): Map<string, number> | null {
  const config = encounterConfigOf(tournament);
  return config && encounterScoreHistory(rounds, tournament.type, config, ordinaryScore)[rounds.length];
}

export interface EncounterEngineInput {
  /** `PairingInput.scoreHistory`. */
  scoreHistory: Map<string, number>[];
  /** The table points the round is paired by. */
  scores: Map<string, number>;
  /**
   * Pairs whose encounter was not played (forfeits). A pairing drawn once does
   * not come again; the engines would allow it after a forfeit (FIDE C.04.2
   * Art. 3.5), so these are forbidden like the arbiter's own pairs.
   */
  metPairs: { player1Id: string; player2Id: string }[];
}

export function encounterEngineInput(
  tournament: EncounterTournament,
  rounds: readonly EncounterScoreRound[],
): EncounterEngineInput | null {
  const config = encounterConfigOf(tournament);
  if (!config) return null;
  const scoreHistory = encounterScoreHistory(rounds, tournament.type, config, ordinaryScore);
  return {
    scoreHistory,
    scores: scoreHistory[rounds.length],
    metPairs: rounds.flatMap((round) =>
      round.pairings.flatMap((p) =>
        p.blackPlayerId && isForfeit(p.result) ? [{ player1Id: p.whitePlayerId, player2Id: p.blackPlayerId }] : [],
      ),
    ),
  };
}

/** The result of a pairing-allocated bye: a won encounter, whatever `pointsForBye` says. */
export function allocatedByeResult(tournament: Partial<EncounterColumns> & { pointsForBye: number }) {
  return encounterConfigOf(tournament) ? "BYE" : getByeResult(tournament.pointsForBye);
}
