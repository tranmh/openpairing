"use client";

import { useState } from "react";
import {
  findRematches,
  deserializeOpponentHistory,
  type OpponentHistory,
  type Rematch,
  type SerializedOpponentHistory,
} from "@/lib/pairing/rematch-check";
import { apiFetch } from "@/lib/client/api-fetch";

export interface RematchCandidate {
  whitePlayerId: string;
  blackPlayerId: string | null;
}

/**
 * Fetch + deserialize a tournament's opponent history. Plain async function
 * (not a hook) so it is directly unit-testable by mocking `global.fetch` —
 * mirrors pairings-view.tsx's original `fetchOpponentHistory` body minus the
 * `setOpponentHistory` call.
 *
 * `excludeRound`, when given, drops that round from the history query — pass
 * the round currently being generated/edited so a pairing under edit (e.g. a
 * color swap) never matches its own pre-edit row and produces a false
 * rematch warning (`findRematches` is deliberately color-agnostic).
 */
export async function fetchOpponentHistoryData(
  tournamentId: string,
  excludeRound?: number,
): Promise<OpponentHistory | null> {
  try {
    const url =
      excludeRound !== undefined
        ? `/api/tournaments/${tournamentId}/opponent-history?excludeRound=${excludeRound}`
        : `/api/tournaments/${tournamentId}/opponent-history`;
    const res = await apiFetch<SerializedOpponentHistory>(url, {
      errorBody: "skip",
    });
    if (res.ok) {
      return deserializeOpponentHistory(res.data);
    }
  } catch {
    // Non-fatal: the rematch warning is advisory; editing still works.
  }
  return null;
}

/**
 * The rematches a set of proposed pairings would create against known
 * opponent history — or null when there's no history yet (no gate) or none
 * of the pairings repeat. Extracted verbatim from `handleSaveChanges`'s
 * inline rematch check.
 */
export function findBlockingRematches(
  opponentHistory: OpponentHistory | null,
  pairings: RematchCandidate[]
): Rematch[] | null {
  if (!opponentHistory) return null;
  const rematches = findRematches(pairings, opponentHistory);
  return rematches.length > 0 ? rematches : null;
}

/**
 * Opponent-history + pending-rematch-confirmation state for manual pairing.
 * Extracted from pairings-view.tsx unchanged: same two state variables
 * (`opponentHistory`, `pendingRematches`) and the same non-blocking-warning
 * behavior on save.
 */
export function useRematchWarnings(tournamentId: string) {
  const [opponentHistory, setOpponentHistory] = useState<OpponentHistory | null>(null);
  const [pendingRematches, setPendingRematches] = useState<Rematch[] | null>(null);

  async function fetchOpponentHistory(excludeRound?: number) {
    const history = await fetchOpponentHistoryData(tournamentId, excludeRound);
    if (history) setOpponentHistory(history);
  }

  /**
   * Returns true (and stages the confirmation dialog) when the given
   * pairings repeat an earlier opponent. Mirrors the original
   * `!skipRematchCheck && opponentHistory` guard: with no history yet, this
   * always returns false, same as before.
   */
  function checkForRematches(pairings: RematchCandidate[]): boolean {
    const rematches = findBlockingRematches(opponentHistory, pairings);
    if (rematches) {
      setPendingRematches(rematches);
      return true;
    }
    return false;
  }

  return {
    opponentHistory,
    pendingRematches,
    setPendingRematches,
    fetchOpponentHistory,
    checkForRematches,
  };
}
