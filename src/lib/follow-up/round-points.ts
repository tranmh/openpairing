/** What a pairing of a round gives in the table, and the most it can give. Pure. */
import type { GameResult, PairingsAccordingTo } from "@/generated/prisma/client";
import { encounterConfigOf, isEncounterRound, type EncounterColumns } from "@/lib/encounter/config";
import { encounterPoints, maxEncounterPoints } from "@/lib/encounter/points";
import { roundPoints } from "@/lib/match-format/sections";
import { phaseOfRound } from "@/lib/round-phases/phases";
import { pointsForOutcome, getScoreForBlack, getScoreForWhite } from "@/lib/tiebreak/score";

interface Round {
  roundNumber: number;
  pairingSystem?: string | null;
}
interface Row {
  blackPlayerId: string | null;
  result: GameResult;
  encounterResults?: unknown;
}

export interface RoundScoring {
  points: (round: Round, row: Row, isWhite: boolean) => number;
  most: (round: Round) => number;
}

export function roundScoringOf(tournament: Partial<EncounterColumns> & { type: string; roundPhases?: unknown; pairingsAccordingTo?: PairingsAccordingTo | null }): RoundScoring {
  const encounter = encounterConfigOf(tournament);
  const inEncounter = (round: Round) => (encounter && isEncounterRound(round, tournament.type, encounter) ? encounter : null);
  const weighed = (round: Round, points: number) => roundPoints(points * (phaseOfRound(tournament, round)?.weight ?? 1));
  return {
    points: (round, row, isWhite) => {
      const config = inEncounter(round);
      if (config) return encounterPoints(row, isWhite, config);
      return weighed(round, (isWhite ? getScoreForWhite : getScoreForBlack)(row.result, tournament.pairingsAccordingTo));
    },
    most: (round) => {
      const config = inEncounter(round);
      return config ? maxEncounterPoints(config) : weighed(round, pointsForOutcome("win", tournament.pairingsAccordingTo));
    },
  };
}
