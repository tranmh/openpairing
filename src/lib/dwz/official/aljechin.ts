// src/lib/dwz/official/aljechin.ts
//
// Port of portal64godwz `internal/utils/rating.go` — AljechinCalculator.
//
// Differences from Botwinnik, all faithful to the Go source:
//   * J coefficients 8 / 12 / 18 with the youth boundary at 18 (not 20).
//   * stage1 needs only 4 rated opponents; extremes use ±600 (not ±677) and
//     the PE contribution is damped by 0.9.
//   * ONE main-iteration pass, non-iterative: a single linear
//     `scoreDiff · 400 · dampening` step, truncated toward zero. It never
//     resolves unrated opponents (those games are simply skipped) and
//     `maxIterations` is therefore unused — kept only for config parity.
//   * Ignore threshold 4 games; low-rating rebase 750 + R/10 below 750.
//
// Every function here MUTATES the player objects it is given.

import { goRound, goTruncToInt } from "./go-numerics";
import { getOfficialPERating, getOfficialProbability } from "./lookup-table";
import type {
  OfficialCalculatorConfig,
  OfficialPlayerGameData,
  OfficialRatingLookupTable,
} from "./types";

/** Port of Go `NewAljechinCalculator(lookupTable)`. */
export function createAljechinCalculator(
  lookupTable: OfficialRatingLookupTable,
): OfficialCalculatorConfig {
  return {
    lookupTable,
    maxIterations: 30,
    roundTo: 2,
    debugEnabled: false,
  };
}

/** Port of Go `(*AljechinCalculator).prepare`. */
export function aljechinPrepare(
  calculator: OfficialCalculatorConfig,
  players: OfficialPlayerGameData[],
): void {
  void calculator;
  for (const player of players) {
    if (player.age <= 18) {
      player.jCoefficient = 8;
    } else if (player.age <= 25) {
      player.jCoefficient = 12;
    } else {
      player.jCoefficient = 18;
    }

    player.newRating = 0;
    player.isIgnored = false;
  }
}

/** Port of Go `(*AljechinCalculator).stage1`. */
export function aljechinStage1(
  calculator: OfficialCalculatorConfig,
  players: OfficialPlayerGameData[],
): void {
  for (const player of players) {
    if (player.oldRating > 0) continue;

    let ratedOpponents = 0;
    let totalOpponentRating = 0;
    let totalPoints = 0.0;

    for (const game of player.games) {
      if (game.opponentRating > 0) {
        ratedOpponents++;
        totalOpponentRating += game.opponentRating;
        totalPoints += game.result;
      }
    }

    // Aljechin needs only 4 games.
    if (ratedOpponents < 4 || totalPoints <= 0) continue;

    const averageOpponentRating = totalOpponentRating / ratedOpponents;
    const scorePercentage = totalPoints / ratedOpponents;

    let newRating: number;
    if (totalPoints === 0) {
      // Dead branch in the Go source (`totalPoints <= 0` skipped above).
      newRating = averageOpponentRating - 600; // Different from Botwinnik's 677
    } else if (ratedOpponents === goTruncToInt(totalPoints)) {
      newRating = averageOpponentRating + 600;
    } else {
      const peRating = getOfficialPERating(
        calculator.lookupTable,
        scorePercentage,
      );
      newRating = averageOpponentRating + peRating * 0.9; // Dampening factor
    }

    player.newRating = goRound(newRating);
    player.gamesCount = ratedOpponents;
    player.points = totalPoints;
  }
}

/** Port of Go `(*AljechinCalculator).stage2` — no-op in the Go source. */
export function aljechinStage2(
  calculator: OfficialCalculatorConfig,
  players: OfficialPlayerGameData[],
): void {
  void calculator;
  void players;
}

/**
 * Port of Go `(*AljechinCalculator).mainIteration`.
 * Single pass, no convergence loop; unrated opponents are skipped outright.
 */
export function aljechinMainIteration(
  calculator: OfficialCalculatorConfig,
  players: OfficialPlayerGameData[],
): void {
  const iteratingPlayers = players.filter(
    (player) => player.newRating > 0 || player.oldRating > 0,
  );

  if (iteratingPlayers.length === 0) return;

  for (const player of iteratingPlayers) {
    let currentRating = player.oldRating;
    if (player.newRating > 0) currentRating = player.newRating;

    let actualScore = 0.0;
    let expectedScore = 0.0;
    let validGames = 0;

    for (const game of player.games) {
      const opponentRating = game.opponentRating;
      if (opponentRating === 0) continue; // Skip unrated opponents in Aljechin

      actualScore += game.result;
      const ratingDiff = currentRating - opponentRating;
      expectedScore += getOfficialProbability(
        calculator.lookupTable,
        ratingDiff,
      );
      validGames++;
    }

    if (validGames === 0) continue;

    const scoreDiff = (actualScore - expectedScore) / validGames;

    const dampening = calculateAljechinDampening(player, validGames);
    const ratingChange = goTruncToInt(scoreDiff * 400 * dampening);

    player.newRating = currentRating + ratingChange;
    player.points = actualScore;
    player.expectedScore = expectedScore;
    player.gamesCount = validGames;
  }
}

/**
 * Port of Go `(*AljechinCalculator).calculateAljechinDampening`.
 * Base 0.08, raised for unrated (0.20) and sub-1500 (0.12) players, then
 * multiplied by 1.1 from 9 games on.
 */
export function calculateAljechinDampening(
  player: Pick<OfficialPlayerGameData, "oldRating">,
  gameCount: number,
): number {
  let baseDampening = 0.08;

  if (player.oldRating === 0) {
    baseDampening = 0.2; // New players
  } else if (player.oldRating < 1500) {
    baseDampening = 0.12;
  }

  if (gameCount >= 9) {
    baseDampening *= 1.1;
  }

  return baseDampening;
}

/** Port of Go `(*AljechinCalculator).handleIgnoredPlayers` (threshold 4). */
export function aljechinHandleIgnoredPlayers(
  calculator: OfficialCalculatorConfig,
  players: OfficialPlayerGameData[],
): void {
  void calculator;
  for (const player of players) {
    if (
      player.gamesCount < 4 &&
      player.newRating === 0 &&
      player.oldRating === 0
    ) {
      player.isIgnored = true;
    }
  }
}

/** Port of Go `(*AljechinCalculator).calculateNewRatings`. */
export function aljechinCalculateNewRatings(
  calculator: OfficialCalculatorConfig,
  players: OfficialPlayerGameData[],
): void {
  void calculator;
  for (const player of players) {
    if (player.isIgnored) continue;

    if (player.newRating < 100) player.newRating = 100;

    // Aljechin has different low rating handling.
    if (player.oldRating === 0 && player.newRating < 750) {
      player.newRating = 750 + goRound(player.newRating / 10.0);
    }
  }
}

/** Port of Go `(*AljechinCalculator).Calculate` — the full 6-phase pipeline. */
export function aljechinCalculate(
  calculator: OfficialCalculatorConfig,
  players: OfficialPlayerGameData[] | null | undefined,
): void {
  const list = players ?? [];

  aljechinPrepare(calculator, list);
  aljechinStage1(calculator, list);
  aljechinStage2(calculator, list);
  aljechinMainIteration(calculator, list);
  aljechinHandleIgnoredPlayers(calculator, list);
  aljechinCalculateNewRatings(calculator, list);
}
