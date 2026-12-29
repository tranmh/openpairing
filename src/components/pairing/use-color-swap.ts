"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { isFideModeLocked } from "@/components/tournament/fide-mode-break-glass-dialog";
import type { RoundData } from "./pairing-types";
import { swapPairingColors } from "./round-api";
import type { RoundDataState } from "./use-round-data";

/**
 * PairingsView's narrow colour swap on the round on show: the confirmation
 * dialog's staged game, the swap request and its FIDE break-glass re-send.
 * Individual games only — the team and knockout views have no colour swap.
 */
export function useColorSwap({
  tournamentId,
  round,
}: {
  tournamentId: string;
  round: Pick<RoundDataState, "setRounds" | "roundData" | "setRoundData" | "roundCache" | "claimRound">;
}) {
  const t = useTranslations("pairing");
  const { setRounds, roundData, setRoundData, roundCache, claimRound } = round;

  // --- Narrow color correction (swap White/Black on a single game) ---
  // `colorSwapPairingId` drives the confirmation dialog; the break-glass id is
  // held separately so a 409 can re-send the exact same swap after the arbiter
  // confirms revoking FIDE mode.
  const [colorSwapPairingId, setColorSwapPairingId] = useState<string | null>(null);
  const [colorSwapBreakGlassId, setColorSwapBreakGlassId] = useState<string | null>(null);
  const [fideColorSwapBreakGlassOpen, setFideColorSwapBreakGlassOpen] = useState(false);
  const [colorSwapping, setColorSwapping] = useState(false);

  /** Stage a pairing for the color-swap confirmation dialog. */
  function requestColorSwap(pairingId: string) {
    setColorSwapPairingId(pairingId);
  }

  /**
   * Swap White/Black on one game. The server mirrors the stored result with the
   * seats (`Pairing.result` is white-relative), so no player's score changes,
   * and re-locks the round to COMPLETED when every game is resulted.
   */
  async function submitColorSwap(pairingId: string, breakGlass = false) {
    if (!roundData) return;
    setColorSwapping(true);
    try {
      const res = await swapPairingColors(tournamentId, roundData.roundNumber, pairingId, breakGlass);

      if (!res.ok) {
        const data = res.body;
        // FIDE-mode hard lock: colors are pairing output, so a manual flip
        // needs the explicit break-glass confirmation (irreversibly revokes
        // FIDE mode).
        if (isFideModeLocked(data)) {
          setColorSwapBreakGlassId(pairingId);
          setFideColorSwapBreakGlassOpen(true);
          return;
        }
        toast.error(data.error || t("failedSwapColors"));
        return;
      }

      const updatedRound: RoundData = res.data;
      roundCache.current.set(updatedRound.roundNumber, updatedRound);
      // Shown only while its round is still on show (round-loader.ts).
      if (claimRound(updatedRound.roundNumber)) setRoundData(updatedRound);
      // The swap can re-lock the round, so refresh the status chip in the tab
      // list the same way result entry does.
      setRounds((prev) =>
        prev.map((r) =>
          r.roundNumber === updatedRound.roundNumber
            ? { ...r, status: updatedRound.status }
            : r,
        ),
      );
    } catch {
      toast.error(t("failedSwapColors"));
    } finally {
      setColorSwapping(false);
    }
  }

  return {
    colorSwapPairingId,
    setColorSwapPairingId,
    colorSwapBreakGlassId,
    fideColorSwapBreakGlassOpen,
    setFideColorSwapBreakGlassOpen,
    colorSwapping,
    requestColorSwap,
    submitColorSwap,
  };
}

export type ColorSwap = ReturnType<typeof useColorSwap>;
