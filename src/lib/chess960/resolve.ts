export type Chess960Mode = "TOURNAMENT" | "ROUND" | "GAME";

export interface Chess960TournamentFields {
  chess960: boolean;
  chess960Mode: Chess960Mode;
  chess960Sp: number | null;
}

/**
 * Resolve the starting position for a display surface. The storage level
 * follows the tournament's mode: TOURNAMENT → Tournament.chess960Sp,
 * ROUND → Round.chess960Sp, GAME → Pairing/BoardPairing.chess960Sp.
 * Returns null when Chess960 is off or the relevant level is undrawn.
 */
export function resolveChess960Sp({
  tournament,
  round,
  game,
}: {
  tournament: Chess960TournamentFields;
  round?: { chess960Sp: number | null };
  game?: { chess960Sp: number | null };
}): number | null {
  if (!tournament.chess960) return null;
  switch (tournament.chess960Mode) {
    case "TOURNAMENT":
      return tournament.chess960Sp;
    case "ROUND":
      return round?.chess960Sp ?? null;
    case "GAME":
      return game?.chess960Sp ?? null;
  }
}
