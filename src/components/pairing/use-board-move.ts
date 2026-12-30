"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { moveBoard } from "./round-api";
import type { RoundDataState } from "./use-round-data";

/** PairingsView: a pairing goes to another board; one already taken changes places with it. */
export function useBoardMove({
  tournamentId,
  round,
}: {
  tournamentId: string;
  round: Pick<RoundDataState, "roundData" | "setRoundData" | "roundCache" | "claimRound">;
}) {
  const t = useTranslations("pairing");
  const { roundData, setRoundData, roundCache, claimRound } = round;

  async function handleMoveBoard(pairingId: string, board: number) {
    if (!roundData) return;
    const from = roundData.pairings.find((p) => p.id === pairingId)?.boardNumber;
    try {
      const res = await moveBoard(tournamentId, roundData.roundNumber, pairingId, board);
      if (!res.ok) {
        toast.error(res.body.error || t("board.failed"));
        return;
      }
      const updated = res.data.round;
      roundCache.current.set(updated.roundNumber, updated);
      if (claimRound(updated.roundNumber)) setRoundData(updated);
      if (res.data.swapped && from !== undefined) toast.success(t("board.swapped", { a: from, b: board }));
    } catch {
      toast.error(t("board.failed"));
    }
  }

  return { handleMoveBoard };
}
