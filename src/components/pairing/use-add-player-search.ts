"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/client/api-fetch";
import type { PairingData, PlayerInfo } from "./pairing-types";

// Re-exported for add-player-panel.tsx and this module's tests.
export type { PairingData, PlayerInfo };

/**
 * Fetch the tournament's active players, shaped for the add-player /
 * bye-picker pools. Plain async function (not a hook) so it is directly
 * unit-testable by mocking `global.fetch` — mirrors pairings-view.tsx's
 * original `fetchAvailablePlayers` body minus the loading flag.
 */
export async function fetchAvailablePlayersData(tournamentId: string): Promise<PlayerInfo[] | null> {
  const res = await apiFetch<(PlayerInfo & { active: boolean })[]>(`/api/tournaments/${tournamentId}/players`, {
    errorBody: "skip",
  });
  if (!res.ok) return null;
  const players = res.data;
  return players
    .filter((p: { active: boolean }) => p.active)
    .map(
      (p: {
        id: string;
        name: string;
        ratingNational: number;
        ratingInternational: number;
        startingRank: number;
      }) => ({
        id: p.id,
        name: p.name,
        ratingNational: p.ratingNational,
        ratingInternational: p.ratingInternational,
        startingRank: p.startingRank,
      })
    );
}

/**
 * The candidates for the add-player search box: not already paired, and
 * (when a query is typed) name-matching. Extracted verbatim from the
 * `.filter(...)` chain in the search panel's JSX.
 */
export function filterAvailablePlayers(
  players: PlayerInfo[],
  localPairings: Pick<PairingData, "whitePlayer" | "blackPlayer">[],
  query: string
): PlayerInfo[] {
  return players.filter((p) => {
    const inPairings = localPairings.some(
      (lp) => lp.whitePlayer.id === p.id || lp.blackPlayer?.id === p.id
    );
    if (inPairings) return false;
    if (query) {
      return p.name.toLowerCase().includes(query.toLowerCase());
    }
    return true;
  });
}

/**
 * Build the new BYE pairing row added when the arbiter picks a player from
 * the add-player search. `now` defaults to `Date.now()` exactly like the
 * original inline `Date.now()` call — it's an optional param only so tests
 * can pass a fixed instant.
 */
export function buildAddedPairing(
  player: PlayerInfo,
  boardNumber: number,
  now: number = Date.now()
): PairingData {
  return {
    id: `new-${now}-${player.id}`,
    boardNumber,
    result: "BYE",
    whitePlayer: player,
    blackPlayer: null,
  };
}

/**
 * State + handlers for the "add player to pairing" search panel, plus the
 * available-players pool it shares with the bye-picker (both originally
 * pulled from the same `availablePlayers`/`fetchAvailablePlayers` state in
 * pairings-view.tsx). Extracted unchanged — the parent still uses
 * `availablePlayers`/`loadingPlayers`/`fetchAvailablePlayers` for the
 * bye-picker exactly as before, just via this hook's return value.
 */
export function useAddPlayerSearch(
  tournamentId: string,
  localPairings: PairingData[],
  setLocalPairings: (updater: (prev: PairingData[]) => PairingData[]) => void
) {
  const [availablePlayers, setAvailablePlayers] = useState<PlayerInfo[]>([]);
  const [loadingPlayers, setLoadingPlayers] = useState(false);
  const [showAddPlayer, setShowAddPlayer] = useState(false);
  const [addPlayerSearch, setAddPlayerSearch] = useState("");

  async function fetchAvailablePlayers() {
    setLoadingPlayers(true);
    try {
      const players = await fetchAvailablePlayersData(tournamentId);
      if (players) setAvailablePlayers(players);
    } finally {
      setLoadingPlayers(false);
    }
  }

  function handleAddPlayer(player: PlayerInfo) {
    setLocalPairings((prev) => [...prev, buildAddedPairing(player, localPairings.length + 1)]);
    setShowAddPlayer(false);
    setAddPlayerSearch("");
  }

  function handleOpenAddPlayer() {
    if (availablePlayers.length === 0) {
      fetchAvailablePlayers();
    }
    setShowAddPlayer(true);
    setAddPlayerSearch("");
  }

  function closeAddPlayer() {
    setShowAddPlayer(false);
    setAddPlayerSearch("");
  }

  return {
    availablePlayers,
    loadingPlayers,
    fetchAvailablePlayers,
    showAddPlayer,
    addPlayerSearch,
    setAddPlayerSearch,
    handleAddPlayer,
    handleOpenAddPlayer,
    closeAddPlayer,
  };
}
