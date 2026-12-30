import type { TiebreakType } from "@/generated/prisma/client";
import type { TiebreakFn } from "./types";
import { calculateBuchholz, calculateBuchholzSum } from "./buchholz";
import { calculateSonnebornBerger } from "./sonneborn-berger";
import { calculateProgressiveScore } from "./progressive";
import { calculateDirectEncounter } from "./direct-encounter";
import {
  calculatePerformance,
  calculateAvgOpponentPerformance,
} from "./performance";
import {
  calculatePoints,
  calculateVictories,
  calculateGamesAsBlack,
  calculateRatingSumOpponents,
  calculateRatingAvgOpponents,
  calculateManuallyInput,
} from "./simple";
import { calculateKoya } from "./koya";
import { calculateEncounterGameDifference } from "./encounter-difference";

export const tiebreakRegistry: Partial<Record<TiebreakType, TiebreakFn>> = {
  POINTS: calculatePoints,
  BUCHHOLZ: calculateBuchholz,
  BUCHHOLZ_CUT1: (ctx, playerId, params) =>
    calculateBuchholz(ctx, playerId, { cutWorst: 1, ...params }),
  SONNEBORN_BERGER: calculateSonnebornBerger,
  PROGRESSIVE_SCORE: calculateProgressiveScore,
  DIRECT_ENCOUNTER: calculateDirectEncounter,
  PERFORMANCE: calculatePerformance,
  GREATER_NUMBER_OF_VICTORIES: calculateVictories,
  MOST_GAMES_AS_BLACK: calculateGamesAsBlack,
  RATING_SUM_OPPONENTS: calculateRatingSumOpponents,
  RATING_AVG_OPPONENTS: calculateRatingAvgOpponents,
  KOYA: calculateKoya,
  MANUALLY_INPUT: calculateManuallyInput,
  SUM_BUCHHOLZ_VARIABLE: calculateBuchholzSum,
  AVG_RECURSIVE_PERFORMANCE: calculateAvgOpponentPerformance,
  // Added in front of the chain by the calculator (MATCH_THEN_GAME_DIFFERENCE).
  ENCOUNTER_GAME_DIFFERENCE: calculateEncounterGameDifference,
};
