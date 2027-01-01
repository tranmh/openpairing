/**
 * What the Swiss engines need to pair a tournament by its table where the
 * table does not count one point per game won: encounters
 * (docs/plans/swiss-encounters.md) and sections of rounds with a weight
 * (`round-phases/phases.ts`). Null otherwise — the callers then build the
 * engine input exactly as before.
 */
import type { GameResult } from "@/generated/prisma/client";
import { roundPoints } from "@/lib/match-format/sections";
import { gameResultToBlackScore, gameResultToScore, getByeResult } from "@/lib/pairing/converter";
import { phaseIndexOf, phaseOfRound, roundPhasesOf, type PhasesTournament } from "@/lib/round-phases/phases";
import { isForfeit } from "@/lib/tiebreak/score";
import { encounterConfigOf, encounterConfigOfRound, type EncounterColumns } from "./config";
import { encounterPoints, type EncounterRow } from "./points";

type TableTournament = Partial<EncounterColumns> & PhasesTournament & { type: string };

/** A round as the table scores read it. */
export interface TableScoreRound {
  roundNumber: number;
  pairingSystem?: string | null;
  pairings: readonly (EncounterRow & { whitePlayerId: string })[];
}

/** Whether the engines are given table scores of their own (and each round's system must be read). */
export const pairsByTable = (tournament: TableTournament): boolean => encounterConfigOf(tournament) !== null || roundPhasesOf(tournament) !== null;

/**
 * The table points before each round of the list and before `nextRound`:
 * entry 0 = everybody on 0, the last entry = what `nextRound` is paired by.
 * Sections that start from zero: only the rounds of the same section count.
 */
export function tableScoreHistory(tournament: TableTournament, rounds: readonly TableScoreRound[], nextRound: number): Map<string, number>[] {
  const phases = roundPhasesOf(tournament);
  const phaseOf = (roundNumber: number) => (phases?.restart ? phaseIndexOf(phases, roundNumber) : 0);
  const numbers = [...rounds.map((r) => r.roundNumber), nextRound];
  let scores = new Map<string, number>();
  const history = [scores];
  rounds.forEach((round, i) => {
    const encounter = encounterConfigOfRound(tournament, round);
    const weight = phaseOfRound(tournament, round)?.weight ?? 1;
    scores = new Map(scores);
    const add = (id: string, row: EncounterRow, isWhite: boolean) => {
      const points = encounter ? encounterPoints(row, isWhite, encounter) : isWhite ? gameResultToScore(row.result) : gameResultToBlackScore(row.result);
      scores.set(id, roundPoints((scores.get(id) ?? 0) + weight * points));
    };
    for (const p of round.pairings) {
      add(p.whitePlayerId, p, true);
      if (p.blackPlayerId) add(p.blackPlayerId, p, false);
    }
    if (phaseOf(numbers[i + 1]) !== phaseOf(round.roundNumber)) scores = new Map();
    history.push(scores);
  });
  return history;
}

/** The points `nextRound` is paired by, after `rounds`; null where a game won is one point. */
export function tableScores(tournament: TableTournament, rounds: readonly TableScoreRound[], nextRound: number): Map<string, number> | null {
  return pairsByTable(tournament) ? tableScoreHistory(tournament, rounds, nextRound)[rounds.length] : null;
}

export interface TableEngineInput {
  /** `PairingInput.scoreHistory`. */
  scoreHistory: Map<string, number>[];
  /** The table points the round is paired by. */
  scores: Map<string, number>;
  /**
   * Pairs whose encounter was not played (forfeits). An encounter drawn once
   * does not come again; the engines would allow it after a forfeit (FIDE
   * C.04.2 Art. 3.5), so these are forbidden like the arbiter's own pairs.
   */
  metPairs: { player1Id: string; player2Id: string }[];
}

export function tableEngineInput(tournament: TableTournament, rounds: readonly TableScoreRound[], nextRound: number): TableEngineInput | null {
  if (!pairsByTable(tournament)) return null;
  const scoreHistory = tableScoreHistory(tournament, rounds, nextRound);
  return {
    scoreHistory,
    scores: scoreHistory[rounds.length],
    metPairs: encounterConfigOf(tournament)
      ? rounds.flatMap((round) =>
          round.pairings.flatMap((p) => (p.blackPlayerId && isForfeit(p.result) ? [{ player1Id: p.whitePlayerId, player2Id: p.blackPlayerId }] : [])),
        )
      : [],
  };
}

/** The result of a pairing-allocated bye: a won encounter, whatever `pointsForBye` says. */
export function allocatedByeResult(tournament: Partial<EncounterColumns> & { pointsForBye: number }) {
  return encounterConfigOf(tournament) ? "BYE" : getByeResult(tournament.pointsForBye);
}
