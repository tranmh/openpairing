"use client";

import type { Dispatch, SetStateAction } from "react";
import {
  SortWarningDialog,
  type SortWarningState,
} from "@/components/pairing/sort-warning-dialog";
import {
  UnratedLotteryDialog,
  type UnratedLotteryWarning,
} from "@/components/pairing/unrated-lottery-dialog";

/**
 * The two dialogs in front of round generation — the pre-R1 sort warning and
 * the round-1 unrated-lottery prompt — as the individual and the team view
 * mount them (they differ only in `kind`). Mounted in every render branch so
 * both checks always have a UI.
 */
export function GenerationDialogs({
  sortWarning,
  setSortWarning,
  canChangeSortCriterion,
  handleSortAndContinue,
  handleContinueAnyway,
  sortWorking,
  unratedWarning,
  setUnratedWarning,
  kind,
  handleUnratedLotteryConfirm,
  generating,
}: {
  sortWarning: SortWarningState | null;
  setSortWarning: Dispatch<SetStateAction<SortWarningState | null>>;
  canChangeSortCriterion: boolean;
  handleSortAndContinue: () => Promise<void>;
  handleContinueAnyway: () => Promise<void>;
  sortWorking: boolean;
  unratedWarning: UnratedLotteryWarning | null;
  setUnratedWarning: Dispatch<SetStateAction<UnratedLotteryWarning | null>>;
  kind: "players" | "teams";
  handleUnratedLotteryConfirm: () => Promise<void>;
  generating: boolean;
}) {
  return (
    <>
      <SortWarningDialog
        open={sortWarning !== null}
        onOpenChange={(open) => {
          if (!open) setSortWarning(null);
        }}
        warning={sortWarning}
        canChangeCriterion={canChangeSortCriterion}
        onSelectedCriterionChange={(selectedCriterion) =>
          setSortWarning((w) => (w ? { ...w, selectedCriterion } : w))
        }
        onSortAndContinue={handleSortAndContinue}
        onContinueAnyway={handleContinueAnyway}
        working={sortWorking}
      />
      <UnratedLotteryDialog
        open={unratedWarning !== null}
        onOpenChange={(open) => {
          if (!open) setUnratedWarning(null);
        }}
        warning={unratedWarning}
        kind={kind}
        onConfirm={handleUnratedLotteryConfirm}
        working={generating}
      />
    </>
  );
}
