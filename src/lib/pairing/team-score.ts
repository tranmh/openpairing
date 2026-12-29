import type { GameResult } from "@/generated/prisma/client";
import { gameResultToScore } from "./converter";

/** The columns of a board that decide which team its white player sat for. */
export interface BoardSideInput {
  whitePlayerId: string;
  blackPlayerId: string | null;
  /**
   * `BoardPairing.whiteIsHome`: the side recorded when the board was seated.
   * `null` / absent only on rows a writer left it out of.
   */
  whiteIsHome?: boolean | null;
}

const NO_MEMBERS: ReadonlySet<string> = new Set();

/**
 * Whether a board's white player plays for the home team (altbach-day
 * FINDING-15). The side recorded on the row (`whiteIsHome`, written when the
 * board was seated) decides: a roster change after the board was played must
 * not move its point to the other team. Without a recorded side, the current
 * rosters are asked — white on the home roster, white on the away roster,
 * black on the away roster, black on the home roster, in that order (the
 * migration's backfill uses the same order) — and a board neither roster
 * knows counts as the away team's white board unless the match is a bye
 * (`isBye`: every board of a bye is the home team's).
 */
export function boardWhiteIsHome(
  board: BoardSideInput,
  homePlayerIds: ReadonlySet<string>,
  awayPlayerIds: ReadonlySet<string> = NO_MEMBERS,
  isBye = false,
): boolean {
  if (board.whiteIsHome === true || board.whiteIsHome === false) return board.whiteIsHome;
  if (homePlayerIds.has(board.whitePlayerId)) return true;
  if (awayPlayerIds.has(board.whitePlayerId)) return false;
  if (board.blackPlayerId !== null) {
    if (awayPlayerIds.has(board.blackPlayerId)) return true;
    if (homePlayerIds.has(board.blackPlayerId)) return false;
  }
  return isBye;
}

/**
 * The result a board counts with in the team scores (team leagues, Phase 5):
 * the official score the director set (`BoardPairing.officialResult`, Portal64
 * `WertAnzID`), else the result played. Standings and team tiebreaks count it;
 * the DWZ export, the player statistics and every per-player surface read
 * `result`, the game actually played.
 */
export function boardScoringResult(board: { result: GameResult; officialResult?: GameResult | null }): GameResult {
  return board.officialResult ?? board.result;
}

/**
 * Calculate team match score from board pairing results — each board's
 * scoring result (`boardScoringResult`: the official score when the director
 * set one). The side of each board comes from `boardWhiteIsHome`: the
 * recorded side, else the rosters.
 */
export function calculateTeamMatchScore(
  boardPairings: readonly (BoardSideInput & { result: GameResult; officialResult?: GameResult | null })[],
  homePlayerIds: ReadonlySet<string>,
  awayPlayerIds: ReadonlySet<string> = NO_MEMBERS,
): { homeScore: number; awayScore: number } {
  let homeScore = 0;
  let awayScore = 0;

  for (const bp of boardPairings) {
    const result = boardScoringResult(bp);
    if (result === "NOT_PLAYED" || result === "DOUBLE_FORFEIT") {
      continue;
    }

    const whiteScore = gameResultToScore(result);
    const blackScore = 1 - whiteScore;
    const isHomeWhite = boardWhiteIsHome(bp, homePlayerIds, awayPlayerIds);

    if (isHomeWhite) {
      homeScore += whiteScore;
      awayScore += blackScore;
    } else {
      homeScore += blackScore;
      awayScore += whiteScore;
    }
  }

  return { homeScore, awayScore };
}
