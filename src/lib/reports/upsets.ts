/**
 * The biggest upsets of a tournament: games won over the board by the lower
 * rated player, the biggest difference first (docs/plans/knockout-live-tree.md).
 * Both ratings are those of the tournament's start and of the same kind (DWZ
 * or Elo); a game without two such ratings is left out, and so is a forfeit.
 * Pure; the reads are in ./upsets-load.ts.
 */
export interface UpsetPlayer {
  id: string;
  name: string;
  ratingNational: number;
  ratingInternational: number;
  ratingNationalAtStart: number | null;
  ratingInternationalAtStart: number | null;
}

export interface UpsetGame {
  id: string;
  /** The tournament of the two player rows: one of the stages. */
  tournamentId?: string;
  /** Sort key of equal differences: the round, then the board. */
  roundNumber: number;
  round: string;
  board: number;
  result: string;
  white: UpsetPlayer | null;
  black: UpsetPlayer | null;
}

export type RatingKind = "DWZ" | "ELO";

export interface Upset {
  id: string;
  round: string;
  kind: RatingKind;
  tournamentId?: string;
  winner: { id: string; name: string; rating: number; white: boolean };
  loser: { id: string; name: string; rating: number };
  /** The stored result, White first. */
  result: string;
  difference: number;
}

/** How many are shown before "show all". */
export const TOP_UPSETS = 10;

function ratingOf(p: UpsetPlayer, kind: RatingKind): number {
  return kind === "DWZ" ? (p.ratingNationalAtStart ?? p.ratingNational) : (p.ratingInternationalAtStart ?? p.ratingInternational);
}

/** `first`: the kind of rating the tournament sorts by; the other one where a player has only that. */
export function upsetsOf(games: readonly UpsetGame[], first: RatingKind = "DWZ"): Upset[] {
  const kinds: RatingKind[] = first === "DWZ" ? ["DWZ", "ELO"] : ["ELO", "DWZ"];
  return games
    .flatMap((g) => {
      if (!g.white || !g.black || (g.result !== "WHITE_WIN" && g.result !== "BLACK_WIN")) return [];
      const whiteWon = g.result === "WHITE_WIN";
      const [winner, loser] = whiteWon ? [g.white, g.black] : [g.black, g.white];
      const kind = kinds.find((k) => ratingOf(winner, k) > 0 && ratingOf(loser, k) > 0);
      if (!kind) return [];
      const difference = ratingOf(loser, kind) - ratingOf(winner, kind);
      if (difference <= 0) return [];
      return [{
        order: [difference, g.roundNumber, g.board] as const,
        upset: {
          id: g.id,
          round: g.round,
          tournamentId: g.tournamentId,
          kind,
          winner: { id: winner.id, name: winner.name, rating: ratingOf(winner, kind), white: whiteWon },
          loser: { id: loser.id, name: loser.name, rating: ratingOf(loser, kind) },
          result: g.result,
          difference,
        } satisfies Upset,
      }];
    })
    .sort((x, y) => y.order[0] - x.order[0] || x.order[1] - y.order[1] || x.order[2] - y.order[2])
    .map(({ upset }) => upset);
}
