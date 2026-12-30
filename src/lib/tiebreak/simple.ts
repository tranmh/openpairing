import { effectiveRating } from "@/lib/pairing/rating-snapshot";
import { applyUnratedPolicy } from "@/lib/pairing/unrated";
import { expandEncounter } from "@/lib/encounter/single-games";
import { isNonForfeitWin } from "./score";
import type { TournamentContext } from "./types";

function policyFromCtx(ctx: TournamentContext) {
  return {
    unratedHandling: ctx.tournament.unratedHandling ?? "ESTIMATE_REQUIRED",
    unratedDefaultRating: ctx.tournament.unratedDefaultRating ?? null,
  };
}

/** Points: total game points (already in playerScores) */
export function calculatePoints(
  ctx: TournamentContext,
  playerId: string,
  _params?: Record<string, unknown>,
): number {
  return ctx.playerScores.get(playerId) ?? 0;
}

/** Greater Number of Victories: count of non-forfeit wins (of an encounter: one, for its outcome) */
export function calculateVictories(
  ctx: TournamentContext,
  playerId: string,
  _params?: Record<string, unknown>,
): number {
  let count = 0;
  for (const round of ctx.rounds) {
    for (const pairing of round.pairings) {
      if (!pairing.blackPlayerId) continue;
      const isWhite = pairing.whitePlayerId === playerId;
      const isBlack = pairing.blackPlayerId === playerId;
      if (!isWhite && !isBlack) continue;
      if (isNonForfeitWin(pairing.result, isWhite)) count++;
    }
  }
  return count;
}

/** Results of a game played at the board (not a forfeit, bye or open game). */
const PLAYED_AT_BOARD: ReadonlySet<string> = new Set(["WHITE_WIN", "BLACK_WIN", "DRAW"]);

/**
 * Most Games as Black: count of games the player played with black. Per the
 * FIDE Tie-Break Regulations (C.07, "games played with black") an unplayed
 * game — any forfeit, the forfeit draw, a game left NOT_PLAYED — counts with
 * neither colour.
 */
export function calculateGamesAsBlack(
  ctx: TournamentContext,
  playerId: string,
  _params?: Record<string, unknown>,
): number {
  let count = 0;
  for (const round of ctx.rounds) {
    for (const pairing of round.pairings) {
      if (pairing.whitePlayerId !== playerId && pairing.blackPlayerId !== playerId) continue;
      for (const game of expandEncounter(pairing)) {
        if (game.blackPlayerId === playerId && PLAYED_AT_BOARD.has(game.result)) count++;
      }
    }
  }
  return count;
}

/**
 * Rating Sum of Opponents: sum of opponents' ratings from games actually
 * played over the board. Forfeited (unplayed) games are excluded — mirrors
 * calculatePerformance in performance.ts, which filters `isForfeit` from the
 * same ctx.playerOpponents list.
 */
export function calculateRatingSumOpponents(
  ctx: TournamentContext,
  playerId: string,
  _params?: Record<string, unknown>,
): number {
  const opponents = ctx.playerOpponents.get(playerId) ?? [];
  const nonForfeit = opponents.filter((o) => !o.isForfeit);
  const policy = policyFromCtx(ctx);
  let sum = 0;
  for (const opp of nonForfeit) {
    const oppData = ctx.players.get(opp.opponentId);
    if (!oppData) continue;
    const raw = effectiveRating(oppData, ctx.tournament.sortingDisplay);
    sum += applyUnratedPolicy(raw, policy);
  }
  return sum;
}

/**
 * Rating Average of Opponents: average of opponents' ratings from games
 * actually played over the board. Forfeited (unplayed) games are excluded —
 * mirrors calculatePerformance in performance.ts. No played opponents → 0.
 */
export function calculateRatingAvgOpponents(
  ctx: TournamentContext,
  playerId: string,
  _params?: Record<string, unknown>,
): number {
  const opponents = ctx.playerOpponents.get(playerId) ?? [];
  const nonForfeit = opponents.filter((o) => !o.isForfeit);
  if (nonForfeit.length === 0) return 0;
  const policy = policyFromCtx(ctx);
  let sum = 0;
  for (const opp of nonForfeit) {
    const oppData = ctx.players.get(opp.opponentId);
    if (!oppData) continue;
    const raw = effectiveRating(oppData, ctx.tournament.sortingDisplay);
    sum += applyUnratedPolicy(raw, policy);
  }
  return Math.round(sum / nonForfeit.length);
}

/** Manually Input: player's rankCorrection field value */
export function calculateManuallyInput(
  ctx: TournamentContext,
  playerId: string,
  _params?: Record<string, unknown>,
): number {
  const player = ctx.players.get(playerId);
  return player?.rankCorrection ?? 0;
}
