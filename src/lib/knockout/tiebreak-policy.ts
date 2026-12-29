import type { KoTiebreakPolicy, KoTiebreakStage } from "@/generated/prisma/client";

/**
 * Decide which tiebreak stage to generate next when a KO match is tied.
 *
 * `currentStage` is the stage of the round that was just completed (`null`
 * for a classical round). Returns the next stage to play, or `null` if the
 * policy chain is exhausted (or doesn't auto-advance at all). When `null`
 * is returned the caller MUST fall through to the manual-resolve path,
 * NEVER silently pick a winner by color.
 */
export function nextTiebreakStage(
  currentStage: KoTiebreakStage | null,
  policy: KoTiebreakPolicy,
): KoTiebreakStage | null {
  switch (policy) {
    case "MANUAL":
      return null;
    case "ARMAGEDDON":
      return currentStage === null ? "ARMAGEDDON" : null;
    case "BLITZ_ARMAGEDDON":
      if (currentStage === null) return "BLITZ";
      if (currentStage === "BLITZ") return "ARMAGEDDON";
      return null;
    case "FIDE_FULL":
      if (currentStage === null) return "RAPID";
      if (currentStage === "RAPID") return "BLITZ";
      if (currentStage === "BLITZ") return "ARMAGEDDON";
      return null;
    default:
      return null;
  }
}

/**
 * Number of games per match in a tiebreak stage. Rapid/blitz are
 * symmetric two-game blocks; Armageddon is a single asymmetric game.
 */
export function gamesForStage(stage: KoTiebreakStage): number {
  return stage === "ARMAGEDDON" ? 1 : 2;
}

/**
 * Apply Armageddon draw-odds: white must win, draw counts as a black win.
 *
 * Used when aggregating an Armageddon game's score so the existing tied-
 * match detector sees a decisive (0,1) instead of a draw (0.5,0.5).
 */
export function applyArmageddonScoring(scores: {
  whiteScore: number;
  blackScore: number;
}): { whiteScore: number; blackScore: number } {
  if (scores.whiteScore === 0.5 && scores.blackScore === 0.5) {
    return { whiteScore: 0, blackScore: 1 };
  }
  return scores;
}
