/** Knockout rounds and games for the KnockoutView behaviour tests. */

export const koPlayer = (id: string, name: string, startingRank: number) => ({ id, name, startingRank });
export const A = koPlayer("p1", "Anna", 1);
export const B = koPlayer("p2", "Bert", 2);
export const C = koPlayer("p3", "Cleo", 3);
export const D = koPlayer("p4", "Dirk", 4);

type P = ReturnType<typeof koPlayer>;

export function game(
  id: string,
  slot: number,
  match: number,
  white: P,
  black: P | null,
  result = "NOT_PLAYED",
  extra: Record<string, unknown> = {},
) {
  return { id, boardNumber: slot * 10 + match, result, koBracketSlot: slot, koMatchNumber: match, whitePlayer: white, blackPlayer: black, ...extra };
}

export function koRound(
  n: number,
  status: string,
  extra: { koBracketType?: string; koRoundIndex?: number; koTiebreakStage?: string | null; chess960Sp?: number | null; koParentRoundNumber?: number | null } = {},
) {
  return {
    id: `k${n}`,
    roundNumber: n,
    status,
    koBracketType: extra.koBracketType ?? "WINNER",
    koRoundIndex: extra.koRoundIndex ?? n - 1,
    koTiebreakStage: extra.koTiebreakStage ?? null,
    chess960Sp: extra.chess960Sp ?? null,
    koParentRoundNumber: extra.koParentRoundNumber ?? null,
  };
}

/** Semi-finals (round 1): Anna–Dirk (slot 1), Bert–Cleo (slot 2). */
export const semis = (status: string, r1 = "NOT_PLAYED", r2 = "NOT_PLAYED") => ({
  round: koRound(1, status),
  pairings: { roundId: "k1", pairings: [game("g1", 1, 1, A, D, r1), game("g2", 2, 1, B, C, r2)] },
});
