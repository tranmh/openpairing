/**
 * Bracket slots of a knockout round edited by hand
 * (docs/plans/arbiter-flexibility.md, Phase 2). Pure.
 *
 * Advancement reads a bracket round by `Pairing.koBracketSlot`: every game of
 * one match shares a slot (`koMatchNumber` numbers the games), a bye row is a
 * slot of its own, and the winners move on in slot order (slot 1 meets slot
 * 2, 3 meets 4, …). The pairing editor only knows rows and board numbers, so
 * after every edit the slots are derived here:
 *
 * - A round whose rows were all placed by hand (`isManual`, e.g. a round made
 *   with `?manual=1`): slots follow the editor's board order — the first
 *   match on the board list is slot 1.
 * - Otherwise (an automatic round the arbiter touched): every match keeps the
 *   slot its rows already carry, so the bracket shape (where the byes sit)
 *   survives; a new match takes the first free slot.
 *
 * A row's match is the unordered pair of its two players (a bye: the player
 * alone). A player in two matches, a second bye row, or more games in a match
 * than the tournament plays per match would corrupt advancement and is
 * refused with a bare `tournamentApi` key the route translates.
 */

export interface KoSlotRow {
  id: string;
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  koBracketSlot: number | null;
  /** The games of one match share a board: their stored order (a new game: after them, in the order given). */
  koMatchNumber?: number | null;
  isManual: boolean;
}

export interface KoSlotAssignment {
  koBracketSlot: number;
  koMatchNumber: number;
}

export type KoSlotErrorCode = "koPlayerInTwoMatches" | "koTooManyGames";

/** Every `tournamentApi` key this module can answer, for the i18n key test. */
export const KO_SLOT_ERROR_CODES: readonly KoSlotErrorCode[] = ["koPlayerInTwoMatches", "koTooManyGames"];

export type KoSlotResult =
  | { assignments: Map<string, KoSlotAssignment>; slotCount: number }
  | { error: { code: KoSlotErrorCode; playerId: string } };

/** The bracket rounds whose rows carry slots the editor must keep consistent (not the placement bracket). */
const EDITABLE_KO_BRACKET_TYPES: ReadonlySet<string> = new Set([
  "WINNER",
  "LOSER",
  "THIRD_PLACE",
  "GRAND_FINAL",
  "GRAND_FINAL_RESET",
]);

export function isEditableKoBracketType(koBracketType: string | null | undefined): boolean {
  return koBracketType != null && EDITABLE_KO_BRACKET_TYPES.has(koBracketType);
}

/** The match a row belongs to: the unordered pair, or the bye player alone. */
export function koMatchKey(row: { whitePlayerId: string; blackPlayerId: string | null }): string {
  if (row.blackPlayerId === null) return `bye:${row.whitePlayerId}`;
  return [row.whitePlayerId, row.blackPlayerId].sort().join("|");
}

/** Board order; the games of one match (one board) in their stored order, new ones last; then the id ("new-2" before "new-10"). */
export function byBoardAndGame(
  a: Pick<KoSlotRow, "id" | "boardNumber" | "koMatchNumber">,
  b: Pick<KoSlotRow, "id" | "boardNumber" | "koMatchNumber">,
): number {
  return (
    a.boardNumber - b.boardNumber ||
    (a.koMatchNumber ?? 1e6) - (b.koMatchNumber ?? 1e6) ||
    a.id.localeCompare(b.id, "en", { numeric: true })
  );
}

export function assignKoSlots(
  rows: readonly KoSlotRow[],
  opts: { gamesPerMatch?: number } = {},
): KoSlotResult {
  const ordered = [...rows].sort(byBoardAndGame);

  // Group the rows into matches, in the order their first game appears.
  const groups = new Map<string, KoSlotRow[]>();
  const matchOfPlayer = new Map<string, string>();
  for (const row of ordered) {
    const key = koMatchKey(row);
    const players = row.blackPlayerId === null ? [row.whitePlayerId] : [row.whitePlayerId, row.blackPlayerId];
    for (const playerId of players) {
      const seen = matchOfPlayer.get(playerId);
      if (seen !== undefined && (seen !== key || key.startsWith("bye:"))) {
        return { error: { code: "koPlayerInTwoMatches", playerId } };
      }
      matchOfPlayer.set(playerId, key);
    }
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }

  if (opts.gamesPerMatch !== undefined) {
    for (const group of groups.values()) {
      if (group[0].blackPlayerId !== null && group.length > opts.gamesPerMatch) {
        return { error: { code: "koTooManyGames", playerId: group[0].whitePlayerId } };
      }
    }
  }

  const matches = [...groups.values()];
  const slotOfMatch = new Map<KoSlotRow[], number>();
  const byBoardOrder = ordered.every((row) => row.isManual);
  if (byBoardOrder) {
    matches.forEach((m, i) => slotOfMatch.set(m, i + 1));
  } else {
    // Keep the slot a match already carries (the first claim wins), then fill
    // the free slots, lowest first, in board order.
    const taken = new Set<number>();
    for (const m of matches) {
      const slot = m.find((row) => row.koBracketSlot !== null)?.koBracketSlot ?? null;
      if (slot !== null && !taken.has(slot)) {
        taken.add(slot);
        slotOfMatch.set(m, slot);
      }
    }
    let next = 1;
    for (const m of matches) {
      if (slotOfMatch.has(m)) continue;
      while (taken.has(next)) next++;
      taken.add(next);
      slotOfMatch.set(m, next);
    }
  }

  const assignments = new Map<string, KoSlotAssignment>();
  for (const m of matches) {
    const slot = slotOfMatch.get(m)!;
    m.forEach((row, i) => assignments.set(row.id, { koBracketSlot: slot, koMatchNumber: i + 1 }));
  }
  return { assignments, slotCount: matches.length };
}
