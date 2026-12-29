import { getPlayerScore } from "./score";
import { creditsUnplayed } from "./withdrawal";
import type { TournamentContext } from "./types";

/**
 * Progressive Score (FIDE C.07 art. 7.5): sum of cumulative scores after each round.
 * E.g., if a player scores 1, 0.5, 1 in rounds 1-3,
 * their cumulative scores are 1, 1.5, 2.5 → progressive = 5.
 *
 * Points the arbiter added or deducted (`pointsAdd`) belong to no round: they
 * count once, in the score after the last round, so that score equals the
 * score column (+1 added → progressive +1, not +1 per round).
 */
export function calculateProgressiveScore(
  ctx: TournamentContext,
  playerId: string,
  _params?: Record<string, unknown>,
): number {
  let cumulative = 0;
  let progressive = 0;

  for (const round of ctx.rounds) {
    const pairing = round.pairings.find(
      (p) =>
        p.whitePlayerId === playerId || p.blackPlayerId === playerId,
    );

    // A withdrawn player's bye / forfeit after the withdrawal is not in their
    // score (`buildContext`), so it is not in their running score either.
    if (pairing && creditsUnplayed(pairing.result, round.roundNumber, ctx.creditCutoffs?.get(playerId))) {
      const isWhite = pairing.whitePlayerId === playerId;
      cumulative += getPlayerScore(
        pairing.result,
        isWhite || pairing.blackPlayerId === null,
        ctx.tournament.pairingsAccordingTo,
      );
    }

    progressive += cumulative;
  }

  const added = ctx.players.get(playerId)?.pointsAdd ?? 0;
  return ctx.rounds.length > 0 ? progressive + added : progressive;
}
