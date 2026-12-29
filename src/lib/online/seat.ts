// Which seat of a game a visitor holds. Pure part; the reads are in
// `visitor.ts`.

import type { Seat } from "./types";

export interface SeatedGame {
  whitePlayerId: string;
  blackPlayerId: string | null;
}

/**
 * The seat of a visitor who is one of `playerIds`. A visitor who is both
 * players (one account, two rows) gets no seat: nobody plays against
 * themselves.
 */
export function seatOf(game: SeatedGame, playerIds: ReadonlySet<string>): Seat | null {
  const white = playerIds.has(game.whitePlayerId);
  const black = game.blackPlayerId !== null && playerIds.has(game.blackPlayerId);
  if (white === black) return null;
  return white ? "WHITE" : "BLACK";
}
