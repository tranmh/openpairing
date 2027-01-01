/**
 * A player's figures from their games (docs/plans/live-preview-group-knockout-slips-stats.md, 5).
 * Wins, draws and losses count every game with a result, a forfeit included,
 * a bye not. The balance per colour, the opponents' average and the
 * performance (FIDE C.07 art. 10.2, as `tiebreak/performance.ts`) count games
 * over the board. Pure, browser-safe.
 */
import { getRatingDifference } from "@/lib/fide/fide-tables";
import type { PlayerCardGame } from "./player-card";

export interface Balance {
  wins: number;
  draws: number;
  losses: number;
}

export interface PlayerSummary extends Balance {
  white: Balance;
  black: Balance;
  /** Forfeits among the results. */
  forfeits: number;
  /** Null: no game over the board against a rated opponent. */
  averageOpponent: number | null;
  performance: number | null;
}

type Outcome = "wins" | "draws" | "losses";

/** The outcome from the player's side; null = no result, or a bye. */
function outcomeOf(g: PlayerCardGame): { outcome: Outcome; forfeit: boolean } | null {
  switch (g.colour === null ? "BYE" : g.result) {
    case "WHITE_WIN":
      return { outcome: "wins", forfeit: false };
    case "BLACK_WIN":
      return { outcome: "losses", forfeit: false };
    case "DRAW":
      // A drawn Armageddon is won by Black.
      return { outcome: g.bracket?.koTiebreakStage !== "ARMAGEDDON" ? "draws" : g.colour === "black" ? "wins" : "losses", forfeit: false };
    case "WHITE_WIN_FORFEIT":
      return { outcome: "wins", forfeit: true };
    case "BLACK_WIN_FORFEIT":
    case "DOUBLE_FORFEIT":
      return { outcome: "losses", forfeit: true };
    case "DRAW_FORFEIT":
      return { outcome: "draws", forfeit: true };
    default:
      return null;
  }
}

const SCORE: Record<Outcome, number> = { wins: 1, draws: 0.5, losses: 0 };
const none = (): Balance => ({ wins: 0, draws: 0, losses: 0 });

export function summaryOf(games: readonly PlayerCardGame[]): PlayerSummary {
  const all = none();
  const colours = { white: none(), black: none() };
  let forfeits = 0;
  let rated = 0;
  let ratings = 0;
  let score = 0;
  for (const g of games) {
    const o = outcomeOf(g);
    if (!o) continue;
    all[o.outcome] += 1;
    if (o.forfeit) {
      forfeits += 1;
      continue;
    }
    colours[g.colour!][o.outcome] += 1;
    if (g.opponentRating) {
      rated += 1;
      ratings += g.opponentRating;
      score += SCORE[o.outcome];
    }
  }
  const average = rated > 0 ? Math.floor(ratings / rated + 0.5) : null;
  return { ...all, ...colours, forfeits, averageOpponent: average, performance: average === null ? null : average + getRatingDifference(score / rated) };
}
