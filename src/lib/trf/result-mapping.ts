import type { ResultCode } from "@echecs/trf";
import { GameResult } from "@/generated/prisma/client";

export interface MapResultArgs {
  color: "w" | "b" | "-";
  result: ResultCode;
  hasOpponent: boolean;
}

export interface MappedResult {
  result: GameResult;
  warning?: { code: "BARE_DASH_AS_WITHDRAWAL"; message: string };
}

export function mapTrfResult({ color, result, hasOpponent }: MapResultArgs): MappedResult {
  if (hasOpponent) {
    if (result === "1") return { result: color === "w" ? GameResult.WHITE_WIN : GameResult.BLACK_WIN };
    if (result === "0") return { result: color === "w" ? GameResult.BLACK_WIN : GameResult.WHITE_WIN };
    if (result === "=") return { result: GameResult.DRAW };
    // TRF16 'D' = draw, not rated (game not played) → forfeit draw.
    if (result === "D") return { result: GameResult.DRAW_FORFEIT };
    if (result === "+" || result === "W") return { result: color === "w" ? GameResult.WHITE_WIN_FORFEIT : GameResult.BLACK_WIN_FORFEIT };
    if (result === "-" || result === "L") return { result: color === "w" ? GameResult.BLACK_WIN_FORFEIT : GameResult.WHITE_WIN_FORFEIT };
    if (result === "F") return { result: GameResult.DOUBLE_FORFEIT };
    return { result: GameResult.NOT_PLAYED };
  }

  if (result === "H") return { result: GameResult.HALF_POINT_BYE };
  // TRF16 (FIDE C.04 Annex-2): F = full-point bye, U = pairing-allocated bye
  // (1 point); '+' without an opponent is a producer dialect of the same.
  if (result === "U" || result === "F" || result === "+") return { result: GameResult.BYE };
  if (result === "Z") return { result: GameResult.ZERO_POINT_BYE };
  if (result === "-") {
    return {
      result: GameResult.ZERO_POINT_BYE,
      warning: {
        code: "BARE_DASH_AS_WITHDRAWAL",
        message: "Bare '-' result without opponent treated as zero-point bye (Lichess/SwissChess withdrawal dialect)",
      },
    };
  }

  return { result: GameResult.NOT_PLAYED };
}
