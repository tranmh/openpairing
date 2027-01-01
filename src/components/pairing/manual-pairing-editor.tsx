"use client";

import { useTranslations } from "next-intl";
import { ArrowLeftRight, GripVertical, Lock, X } from "lucide-react";
import { DndContext, closestCenter } from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { findRematches } from "@/lib/pairing/rematch-check";
import { isLockedGame } from "@/lib/pairing/locked-games";
import { AddPlayerPanel } from "./add-player-panel";
import { ScoreBefore } from "./score-before";
import { getDisplayRating, type RoundData } from "./pairing-types";
import type { PairingEditor } from "./use-pairing-editor";

// --- Sortable row for drag-to-reorder ---

function SortableRow({
  id,
  children,
}: {
  id: string;
  children: React.ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <tr ref={setNodeRef} style={style} {...attributes}>
      <td style={{ width: 32, cursor: "grab", padding: "4px 8px" }} {...listeners}>
        <GripVertical className="h-4 w-4" style={{ color: "var(--bg-muted)" }} />
      </td>
      {children}
    </tr>
  );
}

/**
 * PairingsView's manual pairing editor (edit mode of a PAIRED or IN_PROGRESS
 * round): hint, selection indicator, the drag-and-drop board table with swap
 * / remove / bye-picker cells and rematch warnings, and the add-player panel.
 * In a round under way a game with a result is locked: shown with its lock,
 * its players neither selectable nor removable, its colours fixed (it may
 * still move to another board).
 */
export function ManualPairingEditor({
  roundData,
  sortingDisplay,
  currentScores,
  scoreBeforeLabel,
  editor,
}: {
  roundData: RoundData;
  sortingDisplay: string;
  currentScores: Record<string, number>;
  scoreBeforeLabel: string;
  editor: Pick<
    PairingEditor,
    | "selectedPlayerId"
    | "setSelectedPlayerId"
    | "localPairings"
    | "sensors"
    | "handleDragEnd"
    | "rematchWarnings"
    | "handlePlayerClick"
    | "handleRemovePlayer"
    | "handleSwapColors"
    | "handleByeCellClick"
    | "byePickerIndex"
    | "addPlayer"
    | "handleAssignFromPicker"
  >;
}) {
  const t = useTranslations("pairing");
  const tc = useTranslations("common");
  const {
    selectedPlayerId,
    setSelectedPlayerId,
    localPairings,
    sensors,
    handleDragEnd,
    rematchWarnings,
    handlePlayerClick,
    handleRemovePlayer,
    handleSwapColors,
    handleByeCellClick,
    byePickerIndex,
    addPlayer,
    handleAssignFromPicker,
  } = editor;

  return (
          <>
            {/* Instruction banner */}
            <div
              className="bg-panel"
              style={{
                padding: "8px 16px",
                fontSize: "0.8125rem",
                marginBottom: 12,
                borderTopColor: "var(--bg-accent)",
              }}
            >
              {t("editHint")}
              {localPairings.some((p) => isLockedGame(p)) && (
                <div style={{ marginTop: 4 }} data-testid="pairing-editor-locked-hint">
                  {t("editLockedHint")}
                </div>
              )}
            </div>
            {/* Selection indicator */}
            {selectedPlayerId && (() => {
              const sel = localPairings.flatMap((p) => [p.whitePlayer, p.blackPlayer]).find((p) => p?.id === selectedPlayerId);
              return sel ? (
                <div
                  className="bg-panel live"
                  style={{
                    padding: "8px 16px",
                    fontSize: "0.8125rem",
                    marginBottom: 12,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <span>{t("selectedPlayer", { name: sel.name })}</span>
                  <button
                    type="button"
                    className="bg-btn link sm"
                    onClick={() => setSelectedPlayerId(null)}
                  >
                    {tc("cancel")}
                  </button>
                </div>
              ) : null;
            })()}
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <div style={{ border: "1px solid var(--bg-rule)", overflowX: "auto" }}>
                <table className="bg-table">
                  <thead>
                    <tr>
                      <th style={{ width: 32 }} />
                      <th className="rank">{t("bd")}</th>
                      <th>{tc("white")}</th>
                      <th className="center">{t("colors")}</th>
                      <th>{tc("black")}</th>
                    </tr>
                  </thead>
                  <SortableContext
                    items={localPairings.map((p) => p.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    <tbody>
                      {localPairings.map((pairing, index) => {
                        const isBye = pairing.blackPlayer === null;
                        // A game with a result or a started online game (a round under way): locked.
                        const locked = isLockedGame(pairing);
                        const isWhiteSelected = selectedPlayerId === pairing.whitePlayer.id;
                        const isBlackSelected = selectedPlayerId === pairing.blackPlayer?.id;

                        const orig = roundData.pairings.find((p) => p.id === pairing.id);
                        const isNew = pairing.id.startsWith("new-");
                        const isModified = orig && (
                          orig.whitePlayer.id !== pairing.whitePlayer.id ||
                          (orig.blackPlayer?.id ?? null) !== (pairing.blackPlayer?.id ?? null)
                        );
                        const rowBg: string | undefined = isNew
                          ? "color-mix(in srgb, var(--bg-ok) 12%, transparent)"
                          : isModified
                            ? "color-mix(in srgb, var(--bg-warn) 18%, transparent)"
                            : undefined;
                        const cellStyle: React.CSSProperties = rowBg ? { background: rowBg } : {};

                        // Non-blocking rematch warning: rounds in which these
                        // two players already met (null when first-time or bye).
                        const rematchRounds =
                          !isBye && rematchWarnings.opponentHistory
                            ? findRematches(
                                [
                                  {
                                    whitePlayerId: pairing.whitePlayer.id,
                                    blackPlayerId: pairing.blackPlayer!.id,
                                  },
                                ],
                                rematchWarnings.opponentHistory
                              )[0]?.rounds ?? null
                            : null;

                        return (
                          <SortableRow key={pairing.id} id={pairing.id}>
                            <td className="num" style={{ color: "var(--bg-muted)", ...cellStyle }}>
                              {index + 1}
                            </td>
                            <td
                              style={{
                                cursor: locked ? "default" : "pointer",
                                outline: isWhiteSelected ? "2px solid var(--bg-accent)" : undefined,
                                outlineOffset: -2,
                                ...cellStyle,
                              }}
                              onClick={() => !locked && handlePlayerClick(pairing.whitePlayer.id)}
                            >
                              <div style={{ display: "flex", alignItems: "center", gap: 4 }} className="group">
                                <div style={{ flex: 1 }}>
                                  <span style={{ fontWeight: 500 }}>{pairing.whitePlayer.name}</span>
                                  <span className="num" style={{ marginLeft: 8, color: "var(--bg-muted)" }}>
                                    ({getDisplayRating(pairing.whitePlayer, sortingDisplay)})
                                  </span>
                                  <ScoreBefore score={currentScores[pairing.whitePlayer.id]} label={scoreBeforeLabel} />
                                </div>
                                {!locked && (
                                <button
                                  type="button"
                                  className="opacity-0 group-hover:opacity-100 transition-opacity"
                                  style={{
                                    background: "transparent",
                                    border: 0,
                                    padding: 2,
                                    color: "var(--bg-err)",
                                    cursor: "pointer",
                                  }}
                                  onClick={(e) => { e.stopPropagation(); handleRemovePlayer(index, "white"); }}
                                  title={t("removeFromPairings")}
                                  aria-label={t("removeFromPairings")}
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                                )}
                              </div>
                            </td>
                            <td className="center" style={cellStyle}>
                              {locked ? (
                                <span
                                  title={t("lockedGame")}
                                  data-testid={`pairing-editor-locked-${index}`}
                                  style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--bg-muted)", fontSize: "0.6875rem" }}
                                >
                                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span className="sr-only">{t("lockedGame")}</span>
                                </span>
                              ) : !isBye ? (
                                <button
                                  type="button"
                                  style={{
                                    background: "transparent",
                                    border: 0,
                                    padding: 4,
                                    cursor: "pointer",
                                  }}
                                  onClick={() => handleSwapColors(index)}
                                  title={t("swapColors")}
                                  aria-label={t("swapColors")}
                                >
                                  <ArrowLeftRight className="h-4 w-4" />
                                </button>
                              ) : (
                                <span className="mono" style={{ color: "var(--bg-muted)", fontSize: "0.6875rem" }}>
                                  {t("bye")}
                                </span>
                              )}
                            </td>
                            <td
                              style={{
                                cursor: locked ? "default" : "pointer",
                                outline: isBlackSelected ? "2px solid var(--bg-accent)" : undefined,
                                outlineOffset: -2,
                                ...cellStyle,
                              }}
                              onClick={() => {
                                if (locked) return;
                                if (isBye) handleByeCellClick(index);
                                else if (pairing.blackPlayer) handlePlayerClick(pairing.blackPlayer.id);
                              }}
                            >
                              {isBye ? (
                                <span
                                  style={{
                                    color: "var(--bg-accent)",
                                    textDecoration: "underline",
                                    fontSize: "0.8125rem",
                                  }}
                                >
                                  {t("clickToAssign")}
                                </span>
                              ) : (
                                <div style={{ display: "flex", alignItems: "center", gap: 4 }} className="group">
                                  <div style={{ flex: 1 }}>
                                    <span style={{ fontWeight: 500 }}>{pairing.blackPlayer!.name}</span>
                                    <span className="num" style={{ marginLeft: 8, color: "var(--bg-muted)" }}>
                                      ({getDisplayRating(pairing.blackPlayer!, sortingDisplay)})
                                    </span>
                                    <ScoreBefore score={currentScores[pairing.blackPlayer!.id]} label={scoreBeforeLabel} />
                                    {rematchRounds && (
                                      <span
                                        style={{
                                          marginLeft: 8,
                                          color: "var(--bg-warn)",
                                          fontSize: "0.75rem",
                                          whiteSpace: "nowrap",
                                        }}
                                      >
                                        ⚠ {t("rematchWarningRow", { round: rematchRounds.join(", R") })}
                                      </span>
                                    )}
                                  </div>
                                  {!locked && (
                                  <button
                                    type="button"
                                    className="opacity-0 group-hover:opacity-100 transition-opacity"
                                    style={{
                                      background: "transparent",
                                      border: 0,
                                      padding: 2,
                                      color: "var(--bg-err)",
                                      cursor: "pointer",
                                    }}
                                    onClick={(e) => { e.stopPropagation(); handleRemovePlayer(index, "black"); }}
                                    title={t("removeFromPairings")}
                                    aria-label={t("removeFromPairings")}
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                  )}
                                </div>
                              )}
                              {byePickerIndex === index && (
                                <div
                                  style={{
                                    marginTop: 4,
                                    background: "var(--bg-surface)",
                                    border: "1px solid var(--bg-rule2)",
                                    boxShadow: "0 6px 24px rgba(0,0,0,.08)",
                                    padding: 6,
                                    maxHeight: 144,
                                    overflowY: "auto",
                                  }}
                                >
                                  {addPlayer.availablePlayers
                                    .filter((p) => !localPairings.some((lp) => lp.whitePlayer.id === p.id || lp.blackPlayer?.id === p.id))
                                    .map((player) => (
                                      <button
                                        key={player.id}
                                        type="button"
                                        style={{
                                          display: "flex",
                                          width: "100%",
                                          alignItems: "center",
                                          justifyContent: "space-between",
                                          padding: "4px 8px",
                                          fontSize: "0.75rem",
                                          background: "transparent",
                                          border: 0,
                                          cursor: "pointer",
                                        }}
                                        onClick={(e) => { e.stopPropagation(); handleAssignFromPicker(index, player); }}
                                      >
                                        <span>{player.name}</span>
                                        <span className="num" style={{ color: "var(--bg-muted)" }}>
                                          ({getDisplayRating(player, sortingDisplay)})
                                          <ScoreBefore score={currentScores[player.id]} label={scoreBeforeLabel} />
                                        </span>
                                      </button>
                                    ))}
                                </div>
                              )}
                            </td>
                          </SortableRow>
                        );
                      })}
                    </tbody>
                  </SortableContext>
                </table>
              </div>
            </DndContext>
            <div style={{ marginTop: 8 }}>
              <AddPlayerPanel
                show={addPlayer.showAddPlayer}
                onOpen={addPlayer.handleOpenAddPlayer}
                loadingPlayers={addPlayer.loadingPlayers}
                availablePlayers={addPlayer.availablePlayers}
                localPairings={localPairings}
                addPlayerSearch={addPlayer.addPlayerSearch}
                onSearchChange={addPlayer.setAddPlayerSearch}
                onClose={addPlayer.closeAddPlayer}
                onAdd={addPlayer.handleAddPlayer}
                sortingDisplay={sortingDisplay}
                getDisplayRating={getDisplayRating}
                t={t}
                tc={tc}
                scoresBefore={currentScores}
                scoreLabel={scoreBeforeLabel}
              />
            </div>
          </>
  );
}
