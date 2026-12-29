// src/lib/dwz/official/botwinnik.ts
//
// Port of portal64godwz `internal/utils/rating.go` — BotwinnikCalculator.
//
// Phase order (Go `Calculate`): prepare → stage1 → stage2 → mainIteration →
// mainIteration (yes, twice — that double pass is what makes it "Botwinnik")
// → handleIgnoredPlayers → calculateNewRatings.
//
// Every function here MUTATES the player objects it is given, like the Go
// pointer slice it was ported from.

import { goFormatFixed, goRound, goTruncToInt } from "./go-numerics";
import { getOfficialPERating, getOfficialProbability } from "./lookup-table";
import type {
  OfficialCalculatorConfig,
  OfficialPlayerGameData,
  OfficialRatingLookupTable,
} from "./types";

/** Port of Go `NewBotwinnikCalculator(lookupTable)`. */
export function createBotwinnikCalculator(
  lookupTable: OfficialRatingLookupTable,
): OfficialCalculatorConfig {
  return {
    lookupTable,
    maxIterations: 50,
    roundTo: 2,
    debugEnabled: false,
  };
}

/**
 * Port of Go `(*BotwinnikCalculator).prepare`.
 * Sets the J coefficient by age (WeO 4.9.2) and resets per-run state.
 */
export function botwinnikPrepare(
  calculator: OfficialCalculatorConfig,
  players: OfficialPlayerGameData[],
): void {
  void calculator;
  for (const player of players) {
    if (player.age <= 20) {
      player.jCoefficient = 5;
    } else if (player.age <= 25) {
      player.jCoefficient = 10;
    } else {
      player.jCoefficient = 15;
    }

    player.newRating = 0;
    player.isIgnored = false;
  }
}

/**
 * Port of Go `(*BotwinnikCalculator).stage1`.
 * First rating for unrated players (WeO 4.7.2.1) — needs ≥5 rated opponents
 * and a positive score.
 */
export function botwinnikStage1(
  calculator: OfficialCalculatorConfig,
  players: OfficialPlayerGameData[],
): void {
  for (const player of players) {
    if (player.oldRating > 0) continue; // Skip players who already have ratings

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

    // Need at least 5 games against rated opponents.
    if (ratedOpponents < 5 || totalPoints <= 0) continue;

    const averageOpponentRating = totalOpponentRating / ratedOpponents;
    const scorePercentage = totalPoints / ratedOpponents;

    let newRating: number;
    if (totalPoints === 0) {
      // Dead branch in the Go source too: `totalPoints <= 0` already skipped
      // above. Kept for structural fidelity (WeO 4.7.2.1.2).
      newRating = averageOpponentRating - 677;
    } else if (ratedOpponents === goTruncToInt(totalPoints)) {
      // Perfect score (WeO 4.7.2.1.2).
      newRating = averageOpponentRating + 677;
    } else {
      // Normal calculation (WeO 4.7.2.1.1).
      const peRating = getOfficialPERating(
        calculator.lookupTable,
        scorePercentage,
      );
      newRating = averageOpponentRating + peRating;
    }

    player.newRating = goRound(newRating);
    player.gamesCount = ratedOpponents;
    player.points = totalPoints;
  }
}

/**
 * Port of Go `(*BotwinnikCalculator).stage2` — a no-op in the Go source
 * ("Implementation depends on specific WeO requirements"). Kept so the phase
 * sequence stays visible and a future WP can fill it in.
 */
export function botwinnikStage2(
  calculator: OfficialCalculatorConfig,
  players: OfficialPlayerGameData[],
): void {
  void calculator;
  void players;
}

/**
 * Port of Go `(*BotwinnikCalculator).mainIteration`.
 *
 * Iterates all players who have either an old or a stage1 rating until the
 * per-player result fingerprints stop changing, or `maxIterations` passes.
 * Unrated opponents borrow the previous pass's rating from the shared map.
 */
export function botwinnikMainIteration(
  calculator: OfficialCalculatorConfig,
  players: OfficialPlayerGameData[],
): void {
  const iteratingPlayers = players.filter(
    (player) => player.newRating > 0 || player.oldRating > 0,
  );

  if (iteratingPlayers.length === 0) return;

  let oldRatings = new Map<number, number>();
  const newRatings = new Map<number, number>();

  for (const player of iteratingPlayers) {
    let currentRating = player.oldRating;
    if (player.newRating > 0) currentRating = player.newRating;
    oldRatings.set(player.id, currentRating);
    newRatings.set(player.id, 0);
  }

  let iteration = 1;
  let stable = false;
  let previousResults = new Map<number, string>();

  while (!stable) {
    const currentResults = new Map<number, string>();

    for (const player of iteratingPlayers) {
      const playerRating = oldRatings.get(player.id) ?? 0;

      let actualScore = 0.0;
      let expectedScore = 0.0;
      let validGames = 0;

      for (const game of player.games) {
        let opponentRating = game.opponentRating;
        if (opponentRating === 0) {
          const resolved = oldRatings.get(game.opponentId);
          if (resolved !== undefined) {
            opponentRating = resolved;
          } else {
            continue; // Skip games against unrated opponents
          }
        }

        actualScore += game.result;
        const ratingDiff = playerRating - opponentRating;
        expectedScore += getOfficialProbability(
          calculator.lookupTable,
          ratingDiff,
        );
        validGames++;
      }

      if (validGames === 0) continue;

      const scoreDiff = (actualScore - expectedScore) / validGames;
      let performanceProbability = scoreDiff + 0.5;

      if (performanceProbability > 0.995) performanceProbability = 1.0;
      if (performanceProbability < 0.005) performanceProbability = 0.0;

      const ratingChange = getOfficialPERating(
        calculator.lookupTable,
        performanceProbability,
      );
      const newPlayerRating = playerRating + ratingChange;

      newRatings.set(player.id, newPlayerRating);

      // Convergence fingerprint — mirrors Go's
      // fmt.Sprintf("%d#%.3f#%.3f#%d", …) exactly (Go %.3f semantics).
      currentResults.set(
        player.id,
        `${ratingChange}#${goFormatFixed(expectedScore, 3)}#${goFormatFixed(
          performanceProbability,
          3,
        )}#${newPlayerRating}`,
      );

      player.points = actualScore;
      player.expectedScore = expectedScore;
      player.gamesCount = validGames;
    }

    if (currentResults.size === previousResults.size) {
      let converged = true;
      for (const [id, result] of currentResults) {
        const previous = previousResults.get(id);
        if (previous === undefined || previous !== result) {
          converged = false;
          break;
        }
      }
      stable = converged;
    }

    iteration++;
    if (iteration > calculator.maxIterations) stable = true;

    previousResults = currentResults;
    oldRatings = new Map(newRatings);
  }

  for (const player of iteratingPlayers) {
    const finalRating = newRatings.get(player.id);
    if (finalRating !== undefined) player.newRating = finalRating;
  }
}

/**
 * Port of Go `(*BotwinnikCalculator).handleIgnoredPlayers`.
 * Fewer than 5 games and no rating at all → excluded from the evaluation.
 */
export function botwinnikHandleIgnoredPlayers(
  calculator: OfficialCalculatorConfig,
  players: OfficialPlayerGameData[],
): void {
  void calculator;
  for (const player of players) {
    if (
      player.gamesCount < 5 &&
      player.newRating === 0 &&
      player.oldRating === 0
    ) {
      player.isIgnored = true;
    }
  }
}

/**
 * Port of Go `(*BotwinnikCalculator).calculateNewRatings`.
 * Floor at 100, then rebase brand-new players below 800 onto 700 + R/8.
 */
export function botwinnikCalculateNewRatings(
  calculator: OfficialCalculatorConfig,
  players: OfficialPlayerGameData[],
): void {
  void calculator;
  for (const player of players) {
    if (player.isIgnored) continue;

    if (player.newRating < 100) player.newRating = 100;

    if (player.oldRating === 0 && player.newRating < 800) {
      player.newRating = 700 + goRound(player.newRating / 8.0);
    }
  }
}

/** Port of Go `(*BotwinnikCalculator).Calculate` — the full 7-phase pipeline. */
export function botwinnikCalculate(
  calculator: OfficialCalculatorConfig,
  players: OfficialPlayerGameData[] | null | undefined,
): void {
  const list = players ?? [];

  botwinnikPrepare(calculator, list);
  botwinnikStage1(calculator, list);
  botwinnikStage2(calculator, list);
  // Botwinnik runs the main iteration twice.
  botwinnikMainIteration(calculator, list);
  botwinnikMainIteration(calculator, list);
  botwinnikHandleIgnoredPlayers(calculator, list);
  botwinnikCalculateNewRatings(calculator, list);
}
