import type { GameResult, HighlightType } from "@/generated/prisma/client";

export interface HighlightInput {
  /** Full ratingNational of the player */
  playerRating: number;
  /** Full ratingNational of the opponent (0 if no rating) */
  opponentRating: number;
  /** True if the player won this game */
  playerWon: boolean;
  /** True if both players belong to the same club (matched on clubNumber) */
  sameClub: boolean;
  /** Round number of this game (1-based) */
  roundNumber: number;
  /** Total rounds in the tournament */
  totalRounds: number;
  /** Player's results in prior rounds (most recent last). Same encoding as Pairing.result. */
  priorResults: GameResult[];
  /**
   * Team play only: true when this player was the only winner on the team in this round.
   * Caller computes (false for individual play).
   */
  isOnlyTeamWin: boolean;
}

export interface DetectedHighlight {
  type: HighlightType;
  /** Per-type metadata that the OG card and toast renderer can use */
  payload: Record<string, unknown>;
}

const WIN_RESULTS: GameResult[] = ["WHITE_WIN", "BLACK_WIN", "WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT"];

function priorWinStreak(results: GameResult[], playerColorEachRound?: ("WHITE" | "BLACK")[]): number {
  // priorResults are encoded as raw Pairing.result; without color context we can't tell who won.
  // For simplicity, pass priorResults already filtered to "did the player win" semantics:
  // callers pass "WHITE_WIN" when player was white and won, etc. We just count consecutive wins
  // from the end. (See test fixtures.)
  void playerColorEachRound;
  let streak = 0;
  for (let i = results.length - 1; i >= 0; i--) {
    if (WIN_RESULTS.includes(results[i])) streak++;
    else break;
  }
  return streak;
}

/** A prior game of the player as stored: the raw result, who had White, its round. */
export interface PriorGameRow {
  result: GameResult;
  whitePlayerId: string | null;
  roundNumber: number;
}

/**
 * The player's earlier games as `HighlightInput.priorResults` expects them:
 * rounds before `currentRound`, oldest first, a decisive result recoded from
 * the player's side. A win reads as `WHITE_WIN` / `WHITE_WIN_FORFEIT`; a loss
 * reads as `ZERO_POINT_BYE` (no point for the player: it breaks a win streak
 * and an undefeated run). A raw `BLACK_WIN` of a game the player lost with
 * White would otherwise count as one of the player's wins.
 */
export function priorResultsForPlayer(
  rows: readonly PriorGameRow[],
  playerId: string,
  currentRound: number,
): GameResult[] {
  return rows
    .filter((row) => row.roundNumber < currentRound)
    .sort((a, b) => a.roundNumber - b.roundNumber)
    .map((row) => {
      const white = row.whitePlayerId === playerId;
      switch (row.result) {
        case "WHITE_WIN":
          return white ? "WHITE_WIN" : "ZERO_POINT_BYE";
        case "BLACK_WIN":
          return white ? "ZERO_POINT_BYE" : "WHITE_WIN";
        case "WHITE_WIN_FORFEIT":
          return white ? "WHITE_WIN_FORFEIT" : "ZERO_POINT_BYE";
        case "BLACK_WIN_FORFEIT":
          return white ? "ZERO_POINT_BYE" : "WHITE_WIN_FORFEIT";
        default:
          return row.result;
      }
    });
}

export function detectHighlights(input: HighlightInput): DetectedHighlight[] {
  const out: DetectedHighlight[] = [];

  if (!input.playerWon) return out;

  const ratingDelta = input.opponentRating - input.playerRating;

  if (ratingDelta >= 300) {
    out.push({
      type: "UPSET_GIANT_SLAYER",
      payload: { ratingDelta, opponentRating: input.opponentRating, playerRating: input.playerRating },
    });
  } else if (ratingDelta >= 150) {
    out.push({
      type: "GIANT_SLAYER",
      payload: { ratingDelta, opponentRating: input.opponentRating, playerRating: input.playerRating },
    });
  }

  // Streaks — playerWon implies +1 in current round, plus prior streak
  const totalStreak = priorWinStreak(input.priorResults) + 1;
  if (totalStreak >= 5) out.push({ type: "STREAK_5", payload: { length: totalStreak } });
  else if (totalStreak >= 3) out.push({ type: "STREAK_3", payload: { length: totalStreak } });

  // Comeback: lost the immediately prior round, won this one
  const last = input.priorResults[input.priorResults.length - 1];
  const lostLast =
    last === "WHITE_WIN" || last === "BLACK_WIN"
      ? false // depends on player color — caller passes encoded "did the player lose last round"
      : last === "DRAW"
        ? false
        : false;
  // We rely on the caller to pre-filter: priorResults uses generic raw pairing results.
  // For comeback detection we need a separate signal — caller can compute and pass via a flag.
  void lostLast;
  // (Comeback omitted from this default detector; surface via test fixtures + a boolean prop.)

  if (input.sameClub) {
    out.push({ type: "CLUB_DERBY", payload: { sameClub: true } });
  }

  // Perfect half: undefeated through round = ceil(total/2)
  const halfRound = Math.ceil(input.totalRounds / 2);
  if (input.roundNumber === halfRound) {
    const undefeated = input.priorResults.every(
      (r) =>
        WIN_RESULTS.includes(r) ||
        r === "DRAW" ||
        r === "DRAW_FORFEIT" ||
        r === "HALF_POINT_BYE" ||
        r === "BYE"
    );
    if (undefeated) out.push({ type: "PERFECT_HALF", payload: { round: halfRound } });
  }

  if (input.isOnlyTeamWin) {
    out.push({ type: "BOARD_HERO", payload: { roundNumber: input.roundNumber } });
  }

  return out;
}
