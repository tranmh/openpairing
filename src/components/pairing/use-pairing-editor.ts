"use client";

import { useState, useRef } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  swapPlayers as swapPlayersLogic,
  swapColors as swapColorsLogic,
  removePlayer as removePlayerLogic,
  assignToBye as assignToByeLogic,
  isPlayerLocked,
  computePairingDiff,
  isEmptyPairingDiff,
} from "./pairing-editor-logic";
import { useAddPlayerSearch } from "./use-add-player-search";
import { useRematchWarnings } from "./use-rematch-warnings";
import { useDragToReorder } from "./use-drag-to-reorder";
import { isFideModeLocked } from "@/components/tournament/fide-mode-break-glass-dialog";
import type { PairingData, PlayerInfo, RoundData } from "./pairing-types";
import { pairRemaining, patchPairings, regenerateRound } from "./round-api";
import type { RoundDataState } from "./use-round-data";
import { blockOf } from "@/components/blocks/blocks-logic";
import type { BlockedAction } from "@/components/blocks/use-blocked-action";

/**
 * PairingsView's manual pairing editor: edit-mode state, the add-player /
 * rematch / drag-to-reorder hooks it owns, save (rematch confirm, FIDE
 * break-glass), regenerate, "pair the rest" and the local board edits. The
 * handlers are plain functions recreated on every render, reading that
 * render's state.
 */
export function usePairingEditor(
  tournamentId: string,
  round: Pick<
    RoundDataState,
    "roundData" | "setRoundData" | "roundCache" | "invalidateScoresAfter" | "claimRound" | "refreshRound"
  >,
  /**
   * The view's explained-block dialog: a save or regenerate the server answers
   * with an acceptable block (a WAM game across groups, pairings made by hand
   * being replaced) is offered there and resent with the acknowledgement.
   */
  blocked?: Pick<BlockedAction, "present">,
) {
  const t = useTranslations("pairing");
  const { roundData, setRoundData, roundCache, invalidateScoresAfter, claimRound, refreshRound } = round;

  // --- Edit mode state ---
  const [editMode, setEditMode] = useState(false);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [localPairings, setLocalPairings] = useState<PairingData[]>([]);
  const [saving, setSaving] = useState(false);
  // FIDE-mode break-glass confirmation for manual pairing edits (opened when
  // the save came back 409 + FIDE_MODE_LOCKED; local pairings stay in edit
  // mode so a confirm can re-send the same diff with breakGlass: true).
  const [fideBreakGlassOpen, setFideBreakGlassOpen] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  // "Rest automatisch paaren" (Swiss): keep the hand-paired boards, let the
  // engine pair everyone else. When unsaved edits exist they are saved first
  // through handleSaveChanges; this ref tells that save path (including its
  // rematch-confirm and FIDE break-glass continuations) to stay in edit mode
  // and continue with the engine call instead of closing the editor.
  const [pairingRemaining, setPairingRemaining] = useState(false);
  const pairRemainingAfterSaveRef = useRef(false);
  const [byePickerIndex, setByePickerIndex] = useState<number | null>(null);
  const [forbiddenPairsOpen, setForbiddenPairsOpen] = useState(false);

  // Add-player search panel + the available-players pool it shares with the
  // bye-picker below (src/components/pairing/use-add-player-search.ts).
  const addPlayer = useAddPlayerSearch(tournamentId, localPairings, setLocalPairings);
  // Rematch awareness for manual pairing: opponent history (who has met whom)
  // drives a non-blocking warning surfaced on save
  // (src/components/pairing/use-rematch-warnings.ts).
  const rematchWarnings = useRematchWarnings(tournamentId);

  // Drag-to-reorder wiring for the manual pairing editor's board list
  // (src/components/pairing/use-drag-to-reorder.ts).
  const { sensors, handleDragEnd } = useDragToReorder<PairingData>(setLocalPairings);

  function enterEditMode() {
    if (!roundData) return;
    setLocalPairings(roundData.pairings.map((p) => ({ ...p })));
    setSelectedPlayerId(null);
    setEditMode(true);
    rematchWarnings.fetchOpponentHistory(roundData.roundNumber);
  }

  function exitEditMode() {
    pairRemainingAfterSaveRef.current = false;
    setEditMode(false);
    setSelectedPlayerId(null);
    setLocalPairings([]);
    addPlayer.closeAddPlayer();
  }

  async function handleSaveChanges(skipRematchCheck = false, breakGlass = false, acknowledge: string[] = []) {
    if (!roundData) return;

    // Non-blocking rematch gate: if any pairing repeats an earlier opponent,
    // surface a confirmation listing them. The arbiter can always proceed —
    // manual pairing intentionally overrides the no-rematch rule.
    if (
      !skipRematchCheck &&
      rematchWarnings.checkForRematches(
        localPairings.map((p) => ({
          whitePlayerId: p.whitePlayer.id,
          blackPlayerId: p.blackPlayer?.id ?? null,
        }))
      )
    ) {
      return;
    }

    setSaving(true);
    try {
      const { updates, deletions, additions } = computePairingDiff(
        roundData.pairings,
        localPairings,
      );

      if (updates.length === 0 && deletions.length === 0 && additions.length === 0) {
        if (pairRemainingAfterSaveRef.current) {
          pairRemainingAfterSaveRef.current = false;
          void runPairRemaining(roundData.roundNumber);
          return;
        }
        exitEditMode();
        return;
      }

      const res = await patchPairings(
        tournamentId,
        roundData.roundNumber,
        { updates, deletions, additions },
        breakGlass,
        undefined,
        acknowledge,
      );

      if (!res.ok) {
        const data = res.body;
        // FIDE-mode hard lock: manual pairing edits require the explicit
        // break-glass confirmation (irreversibly revokes FIDE mode).
        if (isFideModeLocked(data)) {
          setFideBreakGlassOpen(true);
          return;
        }
        // An explained block (e.g. a WAM game across groups): accepting it
        // resends the same edit with the acknowledgement.
        const block = res.status === 409 && blocked ? blockOf(data) : null;
        if (block && blocked) {
          blocked.present({
            block,
            sent: acknowledge,
            retry: (next) => handleSaveChanges(true, breakGlass, next),
          });
          return;
        }
        // Save failed → the chained "pair the rest" must not run.
        pairRemainingAfterSaveRef.current = false;
        toast.error(data.error || t("failedSavePairings"));
        return;
      }

      const updatedRound: RoundData = res.data;
      roundCache.current.set(updatedRound.roundNumber, updatedRound);
      // Shown (and mirrored into the editor) only while its round is still
      // on show (round-loader.ts).
      const shown = claimRound(updatedRound.roundNumber);
      if (shown) setRoundData(updatedRound);
      // Byes assigned in the editor carry points into later rounds.
      invalidateScoresAfter(updatedRound.roundNumber);
      if (pairRemainingAfterSaveRef.current) {
        // Saved as the first half of "pair the rest automatically": stay in
        // the editor and continue with the engine.
        pairRemainingAfterSaveRef.current = false;
        if (shown) {
          setLocalPairings(updatedRound.pairings.map((p) => ({ ...p })));
          setSelectedPlayerId(null);
        }
        void runPairRemaining(updatedRound.roundNumber);
        return;
      }
      exitEditMode();
    } finally {
      setSaving(false);
    }
  }

  // The toolbar's "Save changes" button: a plain save, never the first half
  // of "pair the rest".
  function handleSaveClick() {
    pairRemainingAfterSaveRef.current = false;
    void handleSaveChanges();
  }

  async function handleRegenerate(acknowledge: string[] = []) {
    if (!roundData) return;
    if (acknowledge.length === 0 && !confirm(t("regenerateConfirm"))) return;
    setRegenerating(true);
    try {
      const res = await regenerateRound(tournamentId, roundData.roundNumber, undefined, acknowledge);
      if (!res.ok) {
        const data = res.body;
        // Pairings made by hand would be replaced: the explained block says
        // so, accepting resends with the acknowledgement.
        const block = res.status === 409 && blocked ? blockOf(data) : null;
        if (block && blocked) {
          blocked.present({ block, sent: acknowledge, retry: (next) => handleRegenerate(next) });
          return;
        }
        toast.error(data.error || t("failedRegenerate"));
        return;
      }
      const updatedRound: RoundData = res.data;
      roundCache.current.set(updatedRound.roundNumber, updatedRound);
      // Shown (and mirrored into the editor) only while its round is still
      // on show (round-loader.ts).
      const shown = claimRound(updatedRound.roundNumber);
      if (shown) setRoundData(updatedRound);
      invalidateScoresAfter(updatedRound.roundNumber);
      if (editMode && shown) {
        setLocalPairings(updatedRound.pairings.map((p) => ({ ...p })));
        setSelectedPlayerId(null);
      }
    } finally {
      setRegenerating(false);
    }
  }

  // Reload a round from its GET (pairings with all display fields +
  // scoresBefore) and mirror it into the open editor — through the round
  // loader, quietly (the editor stays visible), and only while the round is
  // still on show; its cache entry is dropped either way.
  async function reloadRoundIntoEditor(roundNumber: number) {
    try {
      const data = await refreshRound(roundNumber, { quiet: true });
      if (!data) return;
      setLocalPairings(data.pairings.map((p) => ({ ...p })));
      setSelectedPlayerId(null);
    } catch {
      // Best effort — the editor keeps what it shows.
    }
  }

  // "Rest automatisch paaren": unsaved edits go through the normal save path
  // first (rematch confirm, FIDE break-glass); only a successful save
  // continues with the engine call (see pairRemainingAfterSaveRef).
  function handlePairRemaining() {
    if (!roundData) return;
    const diff = computePairingDiff(roundData.pairings, localPairings);
    if (isEmptyPairingDiff(diff)) {
      pairRemainingAfterSaveRef.current = false;
      void runPairRemaining(roundData.roundNumber);
      return;
    }
    pairRemainingAfterSaveRef.current = true;
    void handleSaveChanges();
  }

  async function runPairRemaining(roundNumber: number) {
    setPairingRemaining(true);
    try {
      const res = await pairRemaining(tournamentId, roundNumber);
      if (!res.ok) {
        const data = res.body;
        // An explained block (round 1 the rating display cannot rank, F-A4):
        // the dialog with its ways out, as for a regenerate or a generation.
        const block = res.status === 409 && blocked ? blockOf(data) : null;
        if (block && blocked) {
          blocked.present({ block, sent: [], retry: () => runPairRemaining(roundNumber) });
          return;
        }
        // Nothing was written server-side: the boards stay as they are and
        // the arbiter can keep pairing by hand (same spirit as the
        // generation-failure toast's manual fallback).
        toast.error(data.error || t("pairRemainingFailed"), {
          description: t("pairRemainingFailedHint"),
          duration: 10000,
        });
        return;
      }
      await reloadRoundIntoEditor(roundNumber);
      invalidateScoresAfter(roundNumber);
      toast.success(t("pairRemainingSuccess"));
    } catch {
      toast.error(t("pairRemainingFailed"), {
        description: t("pairRemainingFailedHint"),
        duration: 10000,
      });
    } finally {
      setPairingRemaining(false);
    }
  }

  function handlePlayerClick(playerId: string) {
    if (!editMode) return;
    // A player of a game with a result is not moved (a round under way).
    if (isPlayerLocked(localPairings, playerId)) return;

    if (selectedPlayerId === null) {
      setSelectedPlayerId(playerId);
      return;
    }

    if (selectedPlayerId === playerId) {
      setSelectedPlayerId(null);
      return;
    }

    // Swap the two players
    setLocalPairings((prev) => swapPlayersLogic(prev, selectedPlayerId, playerId) ?? prev);

    setSelectedPlayerId(null);
  }

  function handleSwapColors(pairingIndex: number) {
    setLocalPairings((prev) => swapColorsLogic(prev, pairingIndex));
  }

  function handleRemovePlayer(pairingIndex: number, side: "white" | "black" = "black") {
    const pairing = localPairings[pairingIndex];
    // Clear selection if the removed player was selected
    if (
      selectedPlayerId === pairing.whitePlayer.id ||
      selectedPlayerId === pairing.blackPlayer?.id
    ) {
      setSelectedPlayerId(null);
    }

    setLocalPairings((prev) => removePlayerLogic(prev, pairingIndex, side));
  }

  function handleByeCellClick(pairingIndex: number) {
    if (byePickerIndex === pairingIndex) {
      setByePickerIndex(null);
      return;
    }
    // If a player is selected, assign them to this bye slot
    if (selectedPlayerId) {
      setLocalPairings((prev) => {
        const updated = [...prev];
        // Find and remove the selected player from their current pairing
        for (let i = 0; i < updated.length; i++) {
          if (updated[i].whitePlayer.id === selectedPlayerId) {
            if (updated[i].blackPlayer) {
              updated[i] = { ...updated[i], whitePlayer: updated[i].blackPlayer!, blackPlayer: null, result: "BYE" };
            } else {
              updated.splice(i, 1);
              if (i <= pairingIndex) pairingIndex--;
            }
            break;
          }
          if (updated[i].blackPlayer?.id === selectedPlayerId) {
            updated[i] = { ...updated[i], blackPlayer: null, result: "BYE" };
            break;
          }
        }
        // Assign to the bye cell
        const sourcePlayer = addPlayer.availablePlayers.find((p) => p.id === selectedPlayerId) ??
          roundData?.pairings.flatMap((p) => [p.whitePlayer, p.blackPlayer]).find((p) => p?.id === selectedPlayerId);
        if (sourcePlayer && updated[pairingIndex]) {
          updated[pairingIndex] = {
            ...updated[pairingIndex],
            blackPlayer: sourcePlayer,
            result: "NOT_PLAYED",
          };
        }
        return updated;
      });
      setSelectedPlayerId(null);
      return;
    }
    // Otherwise, open the inline picker
    setByePickerIndex(pairingIndex);
    if (addPlayer.availablePlayers.length === 0) addPlayer.fetchAvailablePlayers();
  }

  function handleAssignFromPicker(pairingIndex: number, player: PlayerInfo) {
    setLocalPairings((prev) => assignToByeLogic(prev, pairingIndex, player));
    setByePickerIndex(null);
  }

  return {
    editMode,
    setEditMode,
    selectedPlayerId,
    setSelectedPlayerId,
    localPairings,
    setLocalPairings,
    saving,
    fideBreakGlassOpen,
    setFideBreakGlassOpen,
    regenerating,
    pairingRemaining,
    byePickerIndex,
    forbiddenPairsOpen,
    setForbiddenPairsOpen,
    addPlayer,
    rematchWarnings,
    sensors,
    handleDragEnd,
    enterEditMode,
    exitEditMode,
    handleSaveChanges,
    handleSaveClick,
    handleRegenerate,
    handlePairRemaining,
    handlePlayerClick,
    handleSwapColors,
    handleRemovePlayer,
    handleByeCellClick,
    handleAssignFromPicker,
  };
}

export type PairingEditor = ReturnType<typeof usePairingEditor>;
