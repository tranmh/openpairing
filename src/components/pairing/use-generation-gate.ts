"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { isSystem } from "@/lib/tournament-types";
import type { RoundData, RoundSummary } from "./pairing-types";
import { generateManualRound } from "./round-api";
import { blockOf } from "@/components/blocks/blocks-logic";
import type { BlockedAction } from "@/components/blocks/use-blocked-action";
import type { RoundDataState } from "./use-round-data";
import type { PairingEditor } from "./use-pairing-editor";
import { useGenerationFlow } from "./use-generation-flow";

/**
 * PairingsView's round generation and the gates in front of it: the pre-R1
 * sort warning (409 PARTICIPANTS_NOT_SORTED), the round-1 unrated lottery
 * prompt (409 NO_RATING_FOR_DISPLAY offering the draw) and every other explained block (409
 * `block`: the BlockedActionDialog, whose "accept" resends with the
 * acknowledgement) — the shared flow, use-generation-flow.ts — plus the
 * hand-paired round.
 */
export function useGenerationGate({
  tournamentId,
  tournamentType,
  rrMode,
  rrAuto,
  round,
  editor,
  blocked,
}: {
  tournamentId: string;
  tournamentType: string;
  rrMode: string;
  rrAuto: boolean;
  round: Pick<RoundDataState, "rounds" | "setRounds" | "selectRound">;
  editor: Pick<PairingEditor, "setLocalPairings" | "setSelectedPlayerId" | "setEditMode" | "rematchWarnings">;
  blocked: Pick<BlockedAction, "present">;
}) {
  const t = useTranslations("pairing");
  const { rounds, setRounds, selectRound } = round;
  const { setLocalPairings, setSelectedPlayerId, setEditMode, rematchWarnings } = editor;

  const flow = useGenerationFlow<unknown>({
    tournamentId,
    isTeam: false,
    rounds,
    // Swiss round 1 blocked by unrated players: offer the lottery instead
    // of a dead-end toast (individual Swiss only).
    unratedLottery: isSystem(tournamentType, "SWISS"),
    blocked,
    // Whatever went wrong, a round made by hand is offered right from the
    // error toast (all types, docs/plans/arbiter-flexibility.md).
    pairManually: () => handleGenerateManualRound(),
    onSuccess: (data, opts) => {
      if (isSystem(tournamentType, "WAM") || rrAuto) {
        // WAM / Standard/Scheveningen/Simultaneous RR returns array of round summaries
        const newRounds = data as RoundSummary[];
        setRounds(newRounds);
        if (newRounds.length > 0) {
          selectRound(newRounds[0].roundNumber);
        }
      } else if (isSystem(tournamentType, "ROUND_ROBIN") && rrMode === "manual") {
        // Manual RR returns a single round object
        const newRound = data as RoundSummary;
        setRounds((prev) => [...prev, newRound]);
        selectRound(newRound.roundNumber);
      } else {
        // Swiss returns single round with pairings
        const newRoundData = data as RoundData;
        const newRoundSummary: RoundSummary = {
          id: newRoundData.id,
          roundNumber: newRoundData.roundNumber,
          status: newRoundData.status,
          createdAt: newRoundData.createdAt,
        };
        setRounds((prev) => [...prev, newRoundSummary]);
        // Generation moves the selection to the new round (cached, so it is
        // shown without a GET; round-loader.ts).
        selectRound(newRoundData.roundNumber, newRoundData);
        if (opts.unratedLottery) {
          toast.success(t("unratedLotteryApplied"));
        }
      }
    },
    onError: (data, pairManually) =>
      toast.error(data.error || t("failedGenerate"), {
        description: data.details?.join("; "),
        duration: 10000,
        action: pairManually,
      }),
    onThrow: () => toast.error(t("failedGenerate")),
    onSortError: (message) =>
      toast.error(message || t("failedGenerate"), { duration: 10000 }),
  });
  const { setGenerating } = flow;

  // Create a round the arbiter pairs by hand (engine skipped), for every
  // system of this view (docs/plans/arbiter-flexibility.md, Phase 2): Swiss
  // seeds one bye row per active player, a round robin / WAM round comes back
  // empty (an extra round after the schedule) and is filled with "add
  // player". We drop straight into edit mode. A block a hand-made round may
  // accept (an unfinished round, a finished schedule) opens the dialog.
  async function handleGenerateManualRound(acknowledge: string[] = []) {
    setGenerating(true);
    try {
      const res = await generateManualRound(tournamentId, undefined, { acknowledge });
      if (!res.ok) {
        const data = res.body;
        const block = res.status === 409 ? blockOf(data) : null;
        if (block) {
          blocked.present({
            block,
            sent: acknowledge,
            retry: (next) => handleGenerateManualRound(next),
          });
          return;
        }
        toast.error(data.error || t("failedGenerate"), { duration: 10000 });
        return;
      }
      const newRoundData: RoundData = res.data;
      const newRoundSummary: RoundSummary = {
        id: newRoundData.id,
        roundNumber: newRoundData.roundNumber,
        status: newRoundData.status,
        createdAt: newRoundData.createdAt,
      };
      setRounds((prev) => [...prev, newRoundSummary]);
      // The selection moves to the new round (cached, shown without a GET).
      selectRound(newRoundData.roundNumber, newRoundData);
      // Enter edit mode on the fresh round directly (state updates are async,
      // so seed from newRoundData rather than relying on roundData).
      setLocalPairings((newRoundData.pairings ?? []).map((p) => ({ ...p })));
      setSelectedPlayerId(null);
      setEditMode(true);
      rematchWarnings.fetchOpponentHistory(newRoundData.roundNumber);
    } catch {
      // Network failure: the request rejects from fetch itself.
      toast.error(t("failedGenerate"));
    } finally {
      setGenerating(false);
    }
  }

  return {
    generating: flow.generating,
    sortWarning: flow.sortWarning,
    setSortWarning: flow.setSortWarning,
    sortWorking: flow.sortWorking,
    unratedWarning: flow.unratedWarning,
    setUnratedWarning: flow.setUnratedWarning,
    handleGenerateRound: flow.generate,
    handleUnratedLotteryConfirm: flow.handleUnratedLotteryConfirm,
    handleGenerateManualRound,
    handleSortAndContinue: flow.handleSortAndContinue,
    handleContinueAnyway: flow.handleContinueAnyway,
  };
}
