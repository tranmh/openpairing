/**
 * Pure decisions of TeamPairingsView's boards: which player sits for the home
 * team (the board's result reads home–away, the API stores it white–black),
 * and the board order changes of a player swap.
 */
import { RESULT_DISPLAY, getResultLabel } from "@/lib/pairing/result-display";
import { boardWhiteIsHome } from "@/lib/pairing/team-score";
import type { BoardPairingData, PlayerInfo, TeamPairingData, TeamRoundData } from "./pairing-types";

/** The home and the away player of a board (null: a board the team cannot staff, or the bye). */
export function boardSides(
  bp: BoardPairingData,
  tp: TeamPairingData,
): { isWhiteHome: boolean; homePlayer: PlayerInfo | null; awayPlayer: PlayerInfo | null } {
  // Which player is home and which is away: the side recorded
  // on the board, else the rosters (as the match score counts it).
  const isWhiteHome = boardWhiteIsHome(
    { whitePlayerId: bp.whitePlayer.id, blackPlayerId: bp.blackPlayer?.id ?? null, whiteIsHome: bp.whiteIsHome },
    new Set(tp.homeTeam.members?.map((m) => m.player.id) ?? []),
    new Set(tp.awayTeam?.members?.map((m) => m.player.id) ?? []),
    tp.awayTeam === null,
  );
  const homePlayer = isWhiteHome ? bp.whitePlayer : bp.blackPlayer;
  const awayPlayer = isWhiteHome ? bp.blackPlayer : bp.whitePlayer;
  return { isWhiteHome, homePlayer, awayPlayer };
}

// Flip result display so it reads home-away instead of white-black
export function homeAwayResultLabel(result: string, isWhiteHome: boolean): string {
  if (isWhiteHome) return getResultLabel(result);
  switch (result) {
    case "WHITE_WIN": return RESULT_DISPLAY.BLACK_WIN;
    case "BLACK_WIN": return RESULT_DISPLAY.WHITE_WIN;
    case "WHITE_WIN_FORFEIT": return RESULT_DISPLAY.BLACK_WIN_FORFEIT;
    case "BLACK_WIN_FORFEIT": return RESULT_DISPLAY.WHITE_WIN_FORFEIT;
    default: return getResultLabel(result);
  }
}

// Map home-perspective result value to the actual white/black value for the API
export function homeResultToApiResult(homeResult: string, isWhiteHome: boolean): string {
  if (isWhiteHome) return homeResult;
  switch (homeResult) {
    case "WHITE_WIN": return "BLACK_WIN";
    case "BLACK_WIN": return "WHITE_WIN";
    case "WHITE_WIN_FORFEIT": return "BLACK_WIN_FORFEIT";
    case "BLACK_WIN_FORFEIT": return "WHITE_WIN_FORFEIT";
    default: return homeResult;
  }
}

export function apiResultToHomeResult(apiResult: string, isWhiteHome: boolean): string {
  if (isWhiteHome) return apiResult;
  switch (apiResult) {
    case "WHITE_WIN": return "BLACK_WIN";
    case "BLACK_WIN": return "WHITE_WIN";
    case "WHITE_WIN_FORFEIT": return "BLACK_WIN_FORFEIT";
    case "BLACK_WIN_FORFEIT": return "WHITE_WIN_FORFEIT";
    default: return apiResult;
  }
}

/** One board's new seating (PATCH body of the board order). */
export interface BoardSwapUpdate {
  boardPairingId: string;
  whitePlayerId: string;
  blackPlayerId: string;
}

/**
 * The boards a player swap changes: `newPlayerId` takes `side` of board `bp`;
 * when they are seated on another board of the match, the displaced player
 * takes their spot there (two updates).
 */
export function boardSwapUpdates(
  tp: TeamPairingData,
  bp: BoardPairingData,
  side: "white" | "black",
  newPlayerId: string,
): BoardSwapUpdate[] {
  const boardPairingId = bp.id;
  // Check if the new player is already on another board in this match
  const existingBoard = tp.boardPairings.find(
    (b) =>
      b.id !== boardPairingId &&
      (b.whitePlayer.id === newPlayerId || b.blackPlayer?.id === newPlayerId)
  );

  const updates: BoardSwapUpdate[] = [];

  // A board the other team cannot staff (no black player, the forfeit written
  // with the match) has no seat to swap against: only the clicked board is
  // sent, and the server answers why (the player would sit twice in the
  // match). Swapping with it used to throw on its missing black player.
  if (existingBoard && existingBoard.blackPlayer) {
    // Two-way swap: the displaced player takes the current player's spot
    const currentPlayerId = side === "white" ? bp.whitePlayer.id : bp.blackPlayer!.id;
    const isSwapOnWhite = existingBoard.whitePlayer.id === newPlayerId;

    updates.push({
      boardPairingId: bp.id,
      whitePlayerId: side === "white" ? newPlayerId : bp.whitePlayer.id,
      blackPlayerId: side === "black" ? newPlayerId : bp.blackPlayer!.id,
    });
    updates.push({
      boardPairingId: existingBoard.id,
      whitePlayerId: isSwapOnWhite ? currentPlayerId : existingBoard.whitePlayer.id,
      blackPlayerId: isSwapOnWhite ? existingBoard.blackPlayer!.id : currentPlayerId,
    });
  } else {
    updates.push({
      boardPairingId: bp.id,
      whitePlayerId: side === "white" ? newPlayerId : bp.whitePlayer.id,
      blackPlayerId: side === "black" ? newPlayerId : bp.blackPlayer!.id,
    });
  }
  return updates;
}

/**
 * The round with match `teamPairingId` re-seated by `updates` (the optimistic
 * update of a swap): players are taken from the two rosters; a player the
 * rosters do not hold leaves the seat as it was.
 */
export function applyBoardSwap<R extends TeamRoundData>(
  prev: R,
  teamPairingId: string,
  updates: readonly BoardSwapUpdate[],
): R {
  return {
    ...prev,
    teamPairings: prev.teamPairings.map((t) => {
      if (t.id !== teamPairingId) return t;
      return {
        ...t,
        boardPairings: t.boardPairings.map((b) => {
          const upd = updates.find((u) => u.boardPairingId === b.id);
          if (!upd) return b;
          const allPlayers = [
            ...(t.homeTeam.members?.map((m) => m.player) ?? []),
            ...(t.awayTeam?.members?.map((m) => m.player) ?? []),
          ];
          const newWhite = allPlayers.find((p) => p.id === upd.whitePlayerId) ?? b.whitePlayer;
          const newBlack = allPlayers.find((p) => p.id === upd.blackPlayerId) ?? b.blackPlayer;
          return { ...b, whitePlayer: newWhite, blackPlayer: newBlack };
        }),
      };
    }),
  };
}
