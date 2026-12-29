"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { patchResult } from "./round-api";
import { blockOf } from "@/components/blocks/blocks-logic";
import type { RoundDataState } from "./use-round-data";
import type { BlockedAction } from "@/components/blocks/use-blocked-action";

/**
 * PairingsView's result entry on the round on show (the team and knockout
 * views enter results their own way): optimistic update, PATCH, then the
 * answer or the rollback of this game only (result-entry.ts).
 */
export function useResultChange({
  tournamentId,
  round,
  blocked,
}: {
  tournamentId: string;
  round: Pick<RoundDataState, "roundData" | "invalidateScoresAfter" | "enterResult">;
  /**
   * The view's BlockedActionDialog: a result entry refused with an explained
   * block (KO_RESULT_LATER_ROUND) is explained there, with its ways out (F-A9).
   */
  blocked?: Pick<BlockedAction, "present">;
}) {
  const t = useTranslations("pairing");
  const { roundData, invalidateScoresAfter, enterResult } = round;

  async function handleResultChange(pairingId: string, result: string) {
    if (!roundData) return;
    const roundNumber = roundData.roundNumber;

    try {
      // Optimistic update, PATCH, then the answer (cache, view while the
      // round is on show, status chip) or the rollback of this game only;
      // overlapping entries end on the server state (result-entry.ts).
      const res = await enterResult({
        roundNumber,
        cellId: pairingId,
        result,
        view: roundData,
        request: () => patchResult(tournamentId, roundNumber, pairingId, result),
      });

      if (!res.ok) {
        const data = res.body;
        const block = res.status === 409 ? blockOf(data) : null;
        if (block && blocked) {
          // Not acceptable (class ii): the dialog offers the ways out.
          blocked.present({ block, sent: [], retry: async () => {} });
          return;
        }
        toast.error(data.error || t("failedSaveResult"));
        return;
      }

      invalidateScoresAfter(roundNumber);
    } catch {
      toast.error(t("failedSaveResult"));
    }
  }

  return { handleResultChange };
}
