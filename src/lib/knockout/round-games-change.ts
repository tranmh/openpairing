/**
 * Another number of games for a bracket round that is paired already: which
 * games join and which go (docs/plans/knockout-live-tree.md). Pure. A game
 * with a result is never dropped: the change is refused instead.
 */
export interface RoundGameRow {
  id: string;
  boardNumber: number;
  result: string;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  whitePlayerId: string;
  blackPlayerId: string | null;
  /** Played online: its row is in use. */
  online?: boolean;
}

export interface NewGame {
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string;
  koBracketSlot: number | null;
  koMatchNumber: number;
}

export type RoundGamesChange =
  | { ok: true; add: NewGame[]; removeIds: string[] }
  | { ok: false; error: "koGamesPlayed" };

export function planRoundGames(rows: readonly RoundGameRow[], games: number): RoundGamesChange {
  const matches = new Map<string, RoundGameRow[]>();
  for (const r of rows) {
    if (r.blackPlayerId === null) continue;
    const key = r.koBracketSlot === null ? `board:${r.boardNumber}` : `slot:${r.koBracketSlot}`;
    matches.set(key, [...(matches.get(key) ?? []), r]);
  }
  const add: NewGame[] = [];
  const removeIds: string[] = [];
  for (const own of matches.values()) {
    own.sort((a, b) => (a.koMatchNumber ?? 1) - (b.koMatchNumber ?? 1));
    const surplus = own.filter((r) => (r.koMatchNumber ?? 1) > games);
    if (surplus.some((r) => r.result !== "NOT_PLAYED" || r.online)) return { ok: false, error: "koGamesPlayed" };
    removeIds.push(...surplus.map((r) => r.id));
    const [first] = own;
    for (let n = Math.max(...own.map((r) => r.koMatchNumber ?? 1)) + 1; n <= games; n++) {
      // The colours alternate from game 1 on, as the generator deals them.
      const asFirst = n % 2 === (first.koMatchNumber ?? 1) % 2;
      add.push({
        boardNumber: first.boardNumber,
        whitePlayerId: asFirst ? first.whitePlayerId : first.blackPlayerId!,
        blackPlayerId: asFirst ? first.blackPlayerId! : first.whitePlayerId,
        koBracketSlot: first.koBracketSlot,
        koMatchNumber: n,
      });
    }
  }
  return { ok: true, add, removeIds };
}
