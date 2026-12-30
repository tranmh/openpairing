/**
 * Pure state transformation functions for the manual pairing editor.
 * Extracted from pairings-view.tsx for testability.
 */

import { isSystem } from "@/lib/tournament-types";
import { isLockedGame } from "@/lib/pairing/locked-games";

interface WithId {
  id: string;
}

interface PairingLike {
  whitePlayer: WithId;
  blackPlayer: WithId | null;
  result: string;
  /** The online game (online play): a started one locks the game too. */
  onlineGame?: { status: string } | null;
}

/**
 * Whether the player sits on a game with an entered result (or a started
 * online game, `isLockedGame`): in a round under
 * way such a game is locked (src/lib/pairing/locked-games.ts) — the editor
 * neither moves its players nor changes its colours.
 */
export function isPlayerLocked(pairings: readonly PairingLike[], playerId: string): boolean {
  return pairings.some(
    (p) => isLockedGame(p) && (p.whitePlayer.id === playerId || p.blackPlayer?.id === playerId),
  );
}

/**
 * Swap two players across pairings.
 * Returns new pairings array, or null if either player not found or sits on
 * a locked game.
 */
export function swapPlayers<T extends PairingLike>(
  pairings: T[],
  playerId1: string,
  playerId2: string
): T[] | null {
  const updated = pairings.map((p) => ({
    ...p,
    whitePlayer: { ...p.whitePlayer },
    blackPlayer: p.blackPlayer ? { ...p.blackPlayer } : null,
  }));

  let pos1: { index: number; side: "white" | "black" } | null = null;
  let pos2: { index: number; side: "white" | "black" } | null = null;

  for (let i = 0; i < updated.length; i++) {
    if (updated[i].whitePlayer.id === playerId1) pos1 = { index: i, side: "white" };
    if (updated[i].blackPlayer?.id === playerId1) pos1 = { index: i, side: "black" };
    if (updated[i].whitePlayer.id === playerId2) pos2 = { index: i, side: "white" };
    if (updated[i].blackPlayer?.id === playerId2) pos2 = { index: i, side: "black" };
  }

  if (!pos1 || !pos2) return null;
  if (isLockedGame(updated[pos1.index]) || isLockedGame(updated[pos2.index])) return null;

  const player1 = pos1.side === "white" ? updated[pos1.index].whitePlayer : updated[pos1.index].blackPlayer!;
  const player2 = pos2.side === "white" ? updated[pos2.index].whitePlayer : updated[pos2.index].blackPlayer!;

  if (pos1.side === "white") updated[pos1.index] = { ...updated[pos1.index], whitePlayer: player2 };
  else updated[pos1.index] = { ...updated[pos1.index], blackPlayer: player2 };

  if (pos2.side === "white") updated[pos2.index] = { ...updated[pos2.index], whitePlayer: player1 };
  else updated[pos2.index] = { ...updated[pos2.index], blackPlayer: player1 };

  return updated;
}

/**
 * Swap white and black players within a pairing.
 * No-op if pairing is a bye.
 */
export function swapColors<T extends PairingLike>(
  pairings: T[],
  pairingIndex: number
): T[] {
  const pairing = pairings[pairingIndex];
  if (!pairing.blackPlayer || isLockedGame(pairing)) return pairings;

  const updated = [...pairings];
  updated[pairingIndex] = {
    ...pairing,
    whitePlayer: pairing.blackPlayer,
    blackPlayer: pairing.whitePlayer,
  };
  return updated;
}

/**
 * Remove a player from a pairing.
 */
export function removePlayer<T extends PairingLike>(
  pairings: T[],
  pairingIndex: number,
  side: "white" | "black"
): T[] {
  const p = pairings[pairingIndex];
  // A game with a result stays as it is.
  if (isLockedGame(p)) return pairings;
  const updated = [...pairings];

  if (side === "black") {
    if (!p.blackPlayer) {
      updated.splice(pairingIndex, 1);
    } else {
      updated[pairingIndex] = { ...p, blackPlayer: null, result: "BYE" };
    }
  } else {
    if (p.blackPlayer) {
      updated[pairingIndex] = { ...p, whitePlayer: p.blackPlayer, blackPlayer: null, result: "BYE" };
    } else {
      updated.splice(pairingIndex, 1);
    }
  }

  return updated;
}

/**
 * Assign a player to a bye pairing's black slot.
 */
export function assignToBye<T extends PairingLike>(
  pairings: T[],
  pairingIndex: number,
  player: WithId
): T[] {
  const updated = [...pairings];
  updated[pairingIndex] = {
    ...updated[pairingIndex],
    blackPlayer: player,
    result: "NOT_PLAYED",
  };
  return updated;
}

interface DiffablePairing {
  id: string;
  whitePlayer: WithId;
  blackPlayer: WithId | null;
}

export interface PairingDiff {
  updates: { pairingId: string; whitePlayerId: string; blackPlayerId: string | null; boardNumber: number }[];
  deletions: string[];
  additions: { whitePlayerId: string; blackPlayerId: string | null; boardNumber: number }[];
}

/**
 * Diff the editor's local pairings against the round as loaded — the body of
 * `PATCH /rounds/[n]/pairings`. Board numbers follow the local list order;
 * rows whose id starts with `new-` are additions. A round whose boards are
 * not simply 1, 2, 3 … (a fixed board, a board the director changed) keeps
 * them: every row stays on its board and an added one takes the first free.
 */
export function computePairingDiff<T extends DiffablePairing & { boardNumber: number }>(
  original: readonly T[],
  local: readonly DiffablePairing[],
): PairingDiff {
  const originalById = new Map(original.map((p) => [p.id, p]));
  const localIds = new Set(local.map((p) => p.id));
  const diff: PairingDiff = { updates: [], deletions: [], additions: [] };

  for (const orig of original) {
    if (!localIds.has(orig.id)) diff.deletions.push(orig.id);
  }
  const ownBoards = original.some((p, i) => p.boardNumber !== i + 1);
  const used = new Set(local.flatMap((p) => originalById.get(p.id)?.boardNumber ?? []));
  const firstFree = () => {
    let board = 1;
    while (used.has(board)) board++;
    used.add(board);
    return board;
  };
  for (const [index, row] of local.entries()) {
    const boardNumber = ownBoards ? (originalById.get(row.id)?.boardNumber ?? firstFree()) : index + 1;
    const whitePlayerId = row.whitePlayer.id;
    const blackPlayerId = row.blackPlayer?.id ?? null;
    if (row.id.startsWith("new-")) {
      diff.additions.push({ whitePlayerId, blackPlayerId, boardNumber });
      continue;
    }
    const orig = originalById.get(row.id);
    if (!orig) continue;
    if (
      orig.whitePlayer.id !== whitePlayerId ||
      (orig.blackPlayer?.id ?? null) !== blackPlayerId ||
      orig.boardNumber !== boardNumber
    ) {
      diff.updates.push({ pairingId: row.id, whitePlayerId, blackPlayerId, boardNumber });
    }
  }
  return diff;
}

export function isEmptyPairingDiff(diff: PairingDiff): boolean {
  return diff.updates.length === 0 && diff.deletions.length === 0 && diff.additions.length === 0;
}

/**
 * Players sitting alone on a row — candidates for "pair the rest
 * automatically". Approximate on purpose: requested-bye rows look the same
 * here; the server (selectKeepPaired) is authoritative and answers 400
 * keepPairedTooFew when fewer than 2 are really left.
 */
export function countUnpairedPlayers(pairings: readonly { blackPlayer: WithId | null }[]): number {
  return pairings.filter((p) => p.blackPlayer === null).length;
}

/**
 * Tournament types offering "pair the rest automatically" — mirrors
 * KEEP_PAIRED_TOURNAMENT_TYPES on the server (individual Swiss only).
 */
export function canPairRemainingType(tournamentType: string): boolean {
  return isSystem(tournamentType, "SWISS");
}
