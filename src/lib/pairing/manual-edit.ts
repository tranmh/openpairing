/**
 * Pure helpers of the individual pairing editor's save
 * (PATCH /api/tournaments/[id]/rounds/[roundNumber]/pairings) for the rounds
 * whose rows carry more than who plays whom: knockout bracket slots and WAM
 * groups (docs/plans/arbiter-flexibility.md, Phase 2).
 */
import {
  assignKoSlots,
  koMatchKey,
  type KoSlotAssignment,
  type KoSlotErrorCode,
} from "@/lib/knockout/manual-slots";
import { isEnteredGameResult } from "@/lib/pairing/keep-paired";

export interface EditableRow {
  id: string;
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  koBracketSlot?: number | null;
  koMatchNumber?: number | null;
  isManual?: boolean;
}

export interface EditMutation {
  updates: readonly { pairingId: string; whitePlayerId: string; blackPlayerId: string | null; boardNumber: number }[];
  deletions: readonly string[];
  additions: readonly { whitePlayerId: string; blackPlayerId: string | null; boardNumber: number }[];
}

/** The ids the structural checks read of an edit (`pairingEditStructuralError`). */
export type PairingMutation = {
  updates: readonly { pairingId: string; whitePlayerId: string; blackPlayerId: string | null }[];
  deletions: readonly string[];
  additions: readonly { whitePlayerId: string; blackPlayerId: string | null }[];
};

export type PairingEditStructuralCode = "pairingNotInRound" | "duplicatePlayerInRound";

/** Every `tournamentApi` key `pairingEditStructuralError` can answer, for the i18n key test. */
export const PAIRING_EDIT_STRUCTURAL_CODES: readonly PairingEditStructuralCode[] = [
  "pairingNotInRound",
  "duplicatePlayerInRound",
];

export type PairingEditStructuralError =
  | { code: "pairingNotInRound"; params: { pairingId: string } }
  | { code: "duplicatePlayerInRound"; params?: undefined };

/**
 * The structural checks of a manual edit against the round's pairings, in
 * their historical order: every deleted and every updated row belongs to the
 * round (pairingNotInRound), and no player appears twice across the
 * updates, the additions and the rows left unchanged
 * (duplicatePlayerInRound). `null` when the edit is acceptable. The route
 * answers a code with 400 and runs this on the pre-transaction read and again
 * on the pairings read under the round lock.
 */
export function pairingEditStructuralError(
  pairings: readonly { id: string; whitePlayerId: string; blackPlayerId: string | null }[],
  { updates, deletions, additions }: PairingMutation,
  /**
   * A knockout bracket round: one match may have several games between the
   * same two players, so a player appears on several rows — the
   * one-match-per-player rule is `koSlotsAfterEdit`'s instead.
   */
  knockout = false,
): PairingEditStructuralError | null {
  // Validate deletion IDs belong to this round
  const roundPairingIds = new Set(pairings.map((p) => p.id));
  for (const delId of deletions) {
    if (!roundPairingIds.has(delId)) {
      return { code: "pairingNotInRound", params: { pairingId: delId } };
    }
  }

  // Validate update IDs belong to this round
  for (const upd of updates) {
    if (!roundPairingIds.has(upd.pairingId)) {
      return { code: "pairingNotInRound", params: { pairingId: upd.pairingId } };
    }
  }

  if (knockout) return null;

  // Check no player appears more than once across all mutations
  const allPlayerIds: string[] = [];
  for (const upd of updates) {
    allPlayerIds.push(upd.whitePlayerId);
    if (upd.blackPlayerId) allPlayerIds.push(upd.blackPlayerId);
  }
  for (const add of additions) {
    allPlayerIds.push(add.whitePlayerId);
    if (add.blackPlayerId) allPlayerIds.push(add.blackPlayerId);
  }
  // Include unchanged pairings (not in updates or deletions)
  const updatedIds = new Set(updates.map((u) => u.pairingId));
  const deletedIds = new Set(deletions);
  for (const p of pairings) {
    if (!updatedIds.has(p.id) && !deletedIds.has(p.id)) {
      allPlayerIds.push(p.whitePlayerId);
      if (p.blackPlayerId) allPlayerIds.push(p.blackPlayerId);
    }
  }
  const uniquePlayerIds = new Set(allPlayerIds);
  if (uniquePlayerIds.size !== allPlayerIds.length) {
    return { code: "duplicatePlayerInRound" };
  }
  return null;
}

/**
 * Seating a black player on a bye row (the manual round starts with one per
 * player) turns it into a game: drop the placeholder bye result, otherwise
 * the game reads as decided and the round could complete without it ever
 * getting a result. `prevResult` is the row's result as read under the round
 * lock (NOT_PLAYED for a row that is not there).
 */
export function resetsByeResult(prevResult: string, blackPlayerId: string | null): boolean {
  return blackPlayerId !== null && prevResult !== "NOT_PLAYED" && !isEnteredGameResult(prevResult);
}

/**
 * Taking the black player off a game (the editor's "remove", which shows the
 * row as a bye) leaves the player alone on the row: a game that never got a
 * result (NOT_PLAYED) becomes a BYE, as an added bye row does
 * (`additionResult`). Without it the row is a bye scored 0 that the round
 * waits for forever (a NOT_PLAYED row keeps the round from completing).
 * `prevResult` as in `resetsByeResult`; a bye result already there stays.
 */
export function becomesByeResult(prevResult: string, blackPlayerId: string | null): boolean {
  return blackPlayerId === null && prevResult === "NOT_PLAYED";
}

/** The bye results a pairing row can hold (`getByeResult` of the tournament's pairing-bye setting). */
export type EditorByeResult = "BYE" | "HALF_POINT_BYE" | "ZERO_POINT_BYE";

/**
 * The result a row added by the editor starts with: a game is NOT_PLAYED, a
 * player alone the tournament's pairing bye (`byeResult` =
 * `getByeResult(tournament.pointsForBye)`, as every round generator writes it;
 * a full-point BYE when not given). In a knockout bracket the bye advances
 * whatever its points (`match-status.ts`).
 */
export function additionResult(
  blackPlayerId: string | null,
  byeResult: EditorByeResult = "BYE",
): "NOT_PLAYED" | EditorByeResult {
  return blackPlayerId ? "NOT_PLAYED" : byeResult;
}

/** The key of the i-th addition among the simulated rows. */
export function additionKey(index: number): string {
  return `new-${index}`;
}

/**
 * The round's rows as they will be after the edit: deletions dropped, updates
 * applied (and marked manual, as the save marks them), additions appended
 * under `additionKey(i)`.
 */
export function simulateEdit(rows: readonly EditableRow[], mutation: EditMutation) {
  const deleted = new Set(mutation.deletions);
  const updates = new Map(mutation.updates.map((u) => [u.pairingId, u]));
  const result: {
    id: string;
    boardNumber: number;
    whitePlayerId: string;
    blackPlayerId: string | null;
    koBracketSlot: number | null;
    koMatchNumber: number | null;
    isManual: boolean;
  }[] = [];
  for (const row of rows) {
    if (deleted.has(row.id)) continue;
    const u = updates.get(row.id);
    result.push({
      id: row.id,
      boardNumber: u?.boardNumber ?? row.boardNumber,
      whitePlayerId: u?.whitePlayerId ?? row.whitePlayerId,
      blackPlayerId: u ? u.blackPlayerId : row.blackPlayerId,
      koBracketSlot: row.koBracketSlot ?? null,
      koMatchNumber: row.koMatchNumber ?? null,
      isManual: u ? true : (row.isManual ?? false),
    });
  }
  mutation.additions.forEach((a, i) =>
    result.push({
      id: additionKey(i),
      boardNumber: a.boardNumber,
      whitePlayerId: a.whitePlayerId,
      blackPlayerId: a.blackPlayerId,
      koBracketSlot: null,
      koMatchNumber: null,
      isManual: true,
    }),
  );
  return result;
}

export type KoEditErrorCode = KoSlotErrorCode | "koTiebreakPairNotInMatch";

/** Every `tournamentApi` key `koSlotsAfterEdit` can answer, for the i18n key test. */
export const KO_EDIT_ERROR_CODES: readonly KoEditErrorCode[] = [
  "koPlayerInTwoMatches",
  "koTooManyGames",
  "koTiebreakPairNotInMatch",
];

/**
 * Slots of a knockout round after the edit. A classical bracket round:
 * `assignKoSlots`. A tiebreak sub-round (`parentRows` = its chain head's
 * rows): every game belongs to the parent match between the same two players
 * and takes that match's slot; anything else is refused.
 */
export function koSlotsAfterEdit(
  rows: readonly EditableRow[],
  mutation: EditMutation,
  opts: { gamesPerMatch: number; parentRows?: readonly EditableRow[] | null },
): { assignments: Map<string, KoSlotAssignment> } | { error: KoEditErrorCode } {
  const final = simulateEdit(rows, mutation);
  if (opts.parentRows) {
    const slotOfMatch = new Map<string, number>();
    for (const p of opts.parentRows) {
      if (p.koBracketSlot != null && p.blackPlayerId !== null) slotOfMatch.set(koMatchKey(p), p.koBracketSlot);
    }
    const ordered = [...final].sort((a, b) => a.boardNumber - b.boardNumber);
    const gamesInSlot = new Map<number, number>();
    const assignments = new Map<string, KoSlotAssignment>();
    for (const row of ordered) {
      const slot = row.blackPlayerId === null ? undefined : slotOfMatch.get(koMatchKey(row));
      if (slot === undefined) return { error: "koTiebreakPairNotInMatch" };
      const game = (gamesInSlot.get(slot) ?? 0) + 1;
      gamesInSlot.set(slot, game);
      assignments.set(row.id, { koBracketSlot: slot, koMatchNumber: game });
    }
    return { assignments };
  }
  const result = assignKoSlots(final, { gamesPerMatch: opts.gamesPerMatch });
  if ("error" in result) return { error: result.error.code };
  return { assignments: result.assignments };
}

/**
 * The games of a WAM round that pair players of different groups (or a
 * player without one with a player in one): the per-group standings count
 * them nowhere. Byes are never across groups.
 */
export function wamCrossGroupGames<R extends { whitePlayerId: string; blackPlayerId: string | null }>(
  rows: readonly R[],
  groupOf: ReadonlyMap<string, string | null>,
): R[] {
  return rows.filter(
    (row) =>
      row.blackPlayerId !== null &&
      (groupOf.get(row.whitePlayerId) ?? null) !== (groupOf.get(row.blackPlayerId) ?? null),
  );
}
