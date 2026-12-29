import type { GameResult } from "@/generated/prisma/client";
import { gameResultToBlackScore, gameResultToScore } from "./converter";

/**
 * Cumulative per-player score (1 / ½ / 0 scale) over a list of rounds — the
 * input club-protection thresholds use to release high scorers
 * (`buildPairingControls`). Shared by Swiss round generation and round
 * regeneration so both apply the same engine scoring map:
 * `gameResultToScore` for white, `gameResultToBlackScore` for black (not
 * `1 - white`: DOUBLE_FORFEIT / NOT_PLAYED score 0 for both, DRAW_FORFEIT ½
 * for both). Byes have no black player and credit the present player only.
 *
 * Pure: no I/O, no mutation of inputs. Players never seen in any pairing are
 * absent from the map.
 */
export function playerScoresFromRounds(
  rounds: readonly {
    pairings: readonly {
      whitePlayerId: string | null;
      blackPlayerId: string | null;
      result: GameResult;
    }[];
  }[],
): Map<string, number> {
  const scores = new Map<string, number>();
  const add = (id: string, points: number) =>
    scores.set(id, (scores.get(id) ?? 0) + points);

  for (const round of rounds) {
    for (const p of round.pairings) {
      if (p.whitePlayerId) add(p.whitePlayerId, gameResultToScore(p.result));
      if (p.blackPlayerId) add(p.blackPlayerId, gameResultToBlackScore(p.result));
    }
  }
  return scores;
}
