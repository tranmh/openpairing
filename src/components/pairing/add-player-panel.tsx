"use client";

import { Plus } from "lucide-react";
import type { PairingData, PlayerInfo } from "./use-add-player-search";
import { filterAvailablePlayers } from "./use-add-player-search";
import { ScoreBefore } from "./score-before";

/**
 * The "add player to pairing" affordance in the manual pairing editor: a
 * ghost button that swaps for a search box + results list once opened.
 * Extracted verbatim from the `{!showAddPlayer ? ... : ...}` block at the
 * bottom of the edit-mode table in pairings-view.tsx.
 */
export function AddPlayerPanel({
  show,
  onOpen,
  loadingPlayers,
  availablePlayers,
  localPairings,
  addPlayerSearch,
  onSearchChange,
  onClose,
  onAdd,
  sortingDisplay,
  getDisplayRating,
  t,
  tc,
  scoresBefore,
  scoreLabel = "",
}: {
  show: boolean;
  onOpen: () => void;
  loadingPlayers: boolean;
  availablePlayers: PlayerInfo[];
  localPairings: PairingData[];
  addPlayerSearch: string;
  onSearchChange: (value: string) => void;
  onClose: () => void;
  onAdd: (player: PlayerInfo) => void;
  sortingDisplay: string;
  getDisplayRating: (player: PlayerInfo, sortingDisplay: string) => number;
  t: (key: string) => string;
  tc: (key: string) => string;
  /** playerId → points before this round (shown after the rating). */
  scoresBefore?: Record<string, number>;
  /** Tooltip / screen-reader label for those points. */
  scoreLabel?: string;
}) {
  if (!show) {
    return (
      <button type="button" className="bg-btn ghost sm" onClick={onOpen}>
        <Plus className="h-4 w-4" /> {t("addPlayerToPairing")}
      </button>
    );
  }

  return (
    <div className="bg-form-card" style={{ marginBottom: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <input
          type="text"
          className="bg-input"
          placeholder={t("searchPlayerByName")}
          value={addPlayerSearch}
          onChange={(e) => onSearchChange(e.target.value)}
          autoFocus
        />
        <button type="button" className="bg-btn ghost sm" onClick={onClose}>
          {tc("cancel")}
        </button>
      </div>
      {loadingPlayers ? (
        <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)", marginTop: 8 }}>{tc("loading")}</p>
      ) : (
        <div style={{ maxHeight: 192, overflowY: "auto", marginTop: 8 }}>
          {filterAvailablePlayers(availablePlayers, localPairings, addPlayerSearch).map((player) => (
            <button
              key={player.id}
              type="button"
              style={{
                display: "flex",
                width: "100%",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "6px 8px",
                fontSize: "0.8125rem",
                background: "transparent",
                border: 0,
                cursor: "pointer",
              }}
              onClick={() => onAdd(player)}
            >
              <span>{player.name}</span>
              <span className="num" style={{ color: "var(--bg-muted)" }}>
                ({getDisplayRating(player, sortingDisplay)})
                <ScoreBefore score={scoresBefore?.[player.id]} label={scoreLabel} />
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
