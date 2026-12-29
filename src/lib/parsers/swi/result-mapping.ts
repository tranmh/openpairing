import type { ResultCode } from "@echecs/trf";
import { GameResult } from "@/generated/prisma/client";
import { mapTrfResult } from "@/lib/trf/result-mapping";

/**
 * SWI-XML `<pairing result=.../>` tokens are two-sided chess notation
 * ("1-0", "0-1", "1/2-1/2", …) — unlike TRF's one-character,
 * one-player-perspective result codes. Rather than duplicating the
 * win/draw/forfeit → GameResult decision table, each recognized token is
 * decomposed into the equivalent (color: "w", ResultCode) pair from
 * White's point of view and handed to `mapTrfResult`
 * (`src/lib/trf/result-mapping.ts`) — the single source of truth for that
 * decision.
 */
export interface SwiResultMapping {
  result: GameResult;
  /** True when the token wasn't one of the recognized forms — result is
   *  NOT_PLAYED and the caller should surface a warning. */
  unrecognized: boolean;
}

// Every entry maps to a ResultCode understood by mapTrfResult when called
// with hasOpponent: true and color: "w" (see result-mapping.ts's checks for
// "1" | "0" | "=" | "+" | "-" | "F").
const SWI_TOKEN_TO_TRF_CODE: Record<string, ResultCode> = {
  "1-0": "1",
  "0-1": "0",
  "1/2-1/2": "=",
  "0.5-0.5": "=",
  "½-½": "=",
  "=": "=",
  // Forfeit wins: "+/-" reads as "White +, Black -" (White wins by forfeit),
  // "-/+" the reverse. Feeding color="w" with code "+"/"-" into mapTrfResult
  // reproduces exactly that: code "+" → WHITE_WIN_FORFEIT, code "-" →
  // BLACK_WIN_FORFEIT (see result-mapping.ts).
  "+/-": "+",
  "-/+": "-",
  // Double forfeit / both absent.
  "0-0": "F",
  "F-F": "F",
  "-/-": "F",
};

export function mapSwiResult(token: string): SwiResultMapping {
  const trimmed = token.trim();
  const code = SWI_TOKEN_TO_TRF_CODE[trimmed];
  if (!code) {
    return { result: GameResult.NOT_PLAYED, unrecognized: true };
  }
  const mapped = mapTrfResult({ color: "w", result: code, hasOpponent: true });
  return { result: mapped.result, unrecognized: false };
}
