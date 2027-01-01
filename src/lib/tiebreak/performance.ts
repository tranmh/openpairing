import { getRatingDifference } from "@/lib/fide/fide-tables";
import { effectiveRating } from "@/lib/pairing/rating-snapshot";
import { applyUnratedPolicy } from "@/lib/pairing/unrated";
import type { TournamentContext } from "./types";

/**
 * Tournament Performance Rating (TPR, FIDE C.07 art. 10.2, effective
 * 1 March 2026): ARO + dp. ARO (art. 10.1) is the average rating of the
 * opponents played over the board, rounded to the nearest whole number
 * (0.5 rounded up); dp converts the fractional score (points over the board ÷
 * games over the board) with Table 8.1.1 of the FIDE Rating Regulations
 * (`getRatingDifference`: p rounded to .01; 75 % → +193, 100 % → +800,
 * 0 % → −800). Forfeits, byes and games not played do not count.
 */
export function calculatePerformance(
  ctx: TournamentContext,
  playerId: string,
  _params?: Record<string, unknown>,
): number {
  const opponents = ctx.playerOpponents.get(playerId) ?? [];
  const nonForfeit = opponents.filter((o) => !o.isForfeit);

  if (nonForfeit.length === 0) return 0;

  const policy = {
    unratedHandling: ctx.tournament.unratedHandling ?? "ESTIMATE_REQUIRED",
    unratedDefaultRating: ctx.tournament.unratedDefaultRating ?? null,
  };

  let totalRating = 0;
  let totalScore = 0;
  // An encounter counts with each game played (`OpponentResult.games`).
  let gameCount = 0;

  for (const opp of nonForfeit) {
    const oppData = ctx.players.get(opp.opponentId);
    if (!oppData) continue;
    const raw = effectiveRating(oppData, ctx.tournament.sortingDisplay);
    const games = (opp.games ?? [opp]).filter((g) => !g.isForfeit);
    totalRating += applyUnratedPolicy(raw, policy) * games.length;
    gameCount += games.length;
    // Use the normalized 1/0.5/0 result — never the tournament-scaled score,
    // which would push scorePercent above 1 and inflate the performance rating.
    for (const game of games) totalScore += game.gameScore;
  }

  if (gameCount === 0) return 0;

  // ARO rounded half up (art. 10.1); the table's dp is a whole number.
  const aro = Math.floor(totalRating / gameCount + 0.5);
  return aro + getRatingDifference(totalScore / gameCount);
}

/**
 * Average opponent performance ("Ø Leistung der Gegner"): the mean of each
 * opponent's own performance rating, rounded. Single-level — it averages the
 * opponents' performance, it does NOT recurse into the opponents' opponents.
 * The player's own forfeited games are excluded. No opponents → 0.
 */
export function calculateAvgOpponentPerformance(
  ctx: TournamentContext,
  playerId: string,
  _params?: Record<string, unknown>,
): number {
  const opponents = ctx.playerOpponents.get(playerId) ?? [];
  const nonForfeit = opponents.filter((o) => !o.isForfeit);

  if (nonForfeit.length === 0) return 0;

  let total = 0;
  for (const opp of nonForfeit) {
    total += calculatePerformance(ctx, opp.opponentId);
  }
  return Math.round(total / nonForfeit.length);
}
