import { isGameNotPlayed } from "./score";
import { buchholzContributions, sumWithCuts } from "./unplayed-rounds";
import type { TournamentContext, BuchholzParams } from "./types";

const DEFAULT_PARAMS: BuchholzParams = {
  cutBest: 0,
  cutWorst: 0,
  unplayedAs: "opponent_score",
};

/**
 * Buchholz (FIDE C.07 art. 8.1): the sum of the opponents' scores.
 *
 * Unplayed rounds follow the tiebreak setting "Unplayed as" (`unplayedAs`):
 * - `opponent_score` (the default, every tournament that never changed it):
 *   FIDE C.07 art. 15 / 16 (`unplayed-rounds.ts`) — in Swiss rounds an
 *   unplayed round is a dummy opponent with the player's own score, capped
 *   (by the scheduled opponent's score for a forfeit, by draw × rounds
 *   otherwise), opponents' scores are read with a final-rounds requested bye
 *   as a draw, and a cut takes a voluntary unplayed round first; in rounds
 *   of a schedule (round robin) a forfeit counts as a game.
 * - `own_score`: the former convention — every unplayed round (bye, forfeit,
 *   round not paired) is a virtual opponent with the player's own final
 *   score, uncapped; opponents' scores as they stand.
 * - `fixed`: every unplayed round counts `fixedValue`.
 * `cutWorst` / `cutBest` drop the lowest / highest values (art. 14).
 */
export function calculateBuchholz(
  ctx: TournamentContext,
  playerId: string,
  params?: Record<string, unknown>,
): number {
  const config: BuchholzParams = {
    ...DEFAULT_PARAMS,
    ...(params as Partial<BuchholzParams>),
  };

  if (config.unplayedAs !== "own_score" && config.unplayedAs !== "fixed") {
    return sumWithCuts(buchholzContributions(ctx, playerId), config.cutWorst, config.cutBest);
  }

  const roundScores: number[] = [];

  for (const round of ctx.rounds) {
    const pairing = round.pairings.find(
      (p) =>
        p.whitePlayerId === playerId || p.blackPlayerId === playerId,
    );

    // Bye, not paired, a forfeit (incl. forfeit draw) or a game left
    // NOT_PLAYED: the configured virtual opponent.
    if (!pairing || pairing.blackPlayerId === null || isGameNotPlayed(pairing.result)) {
      roundScores.push(getVirtualScore(ctx, playerId, config));
      continue;
    }

    const isWhite = pairing.whitePlayerId === playerId;
    const opponentId = isWhite
      ? pairing.blackPlayerId!
      : pairing.whitePlayerId;
    roundScores.push(ctx.playerScores.get(opponentId) ?? 0);
  }

  return sumWithCuts(
    roundScores.map((value) => ({ value, vur: false })),
    config.cutWorst,
    config.cutBest,
  );
}

/**
 * Buchholz-sum ("Buchholzsumme"): the sum, over the player's opponents, of
 * each opponent's RAW Buchholz value. A score-based tiebreak (it never reads
 * ratings), so it is NOT rating-dependent. The player's own forfeited games
 * are excluded — a forfeit opponent does not contribute. No opponents → 0.
 */
export function calculateBuchholzSum(
  ctx: TournamentContext,
  playerId: string,
  _params?: Record<string, unknown>,
): number {
  const opponents = ctx.playerOpponents.get(playerId) ?? [];
  let sum = 0;
  for (const opp of opponents) {
    if (opp.isForfeit) continue;
    sum += calculateBuchholz(ctx, opp.opponentId, {});
  }
  return sum;
}

/**
 * Score of the virtual opponent of the former convention (`unplayedAs`
 * `own_score` / `fixed`): the player's own score, or the fixed value. The
 * FIDE rule in force (C.07 art. 16) is `unplayed-rounds.ts`.
 */
export function getVirtualScore(
  ctx: TournamentContext,
  playerId: string,
  config?: Pick<BuchholzParams, "unplayedAs" | "fixedValue">,
): number {
  switch (config?.unplayedAs ?? "opponent_score") {
    case "opponent_score":
    case "own_score":
      return ctx.playerScores.get(playerId) ?? 0;
    case "fixed":
      return config?.fixedValue ?? 0;
    default:
      return ctx.playerScores.get(playerId) ?? 0;
  }
}
