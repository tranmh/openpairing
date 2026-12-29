"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { isFideModeLocked } from "@/components/tournament/fide-mode-break-glass-dialog";
import type { RoundData } from "./pairing-types";
import { deleteLaterRound, deleteRound, reopenRound, type DeleteRoundBody } from "./round-api";
import { forceCompleteRound } from "@/components/blocks/blocks-api";
import type { BlockedAction } from "@/components/blocks/use-blocked-action";

/**
 * How a view deletes the round on show. The three pairing views differ here,
 * and each difference is one option, so it stays visible in one place:
 *
 * - `confirm`: ask with the browser's `confirm(deleteRoundConfirm)` first
 *   (KnockoutView; PairingsView and TeamPairingsView ask in their own dialog
 *   before calling the handler).
 * - `throughBlocks`: send the DELETE through the BlockedActionDialog, so an
 *   explained block (DELETE_SCHEDULE_WITH_RESULTS) asks and accepting resends
 *   with the acknowledgement (PairingsView, TeamPairingsView). Otherwise one
 *   plain DELETE (KnockoutView).
 * - `fideBreakGlass`: a FIDE-mode lock answer — of the round on show or of
 *   the later round of the `deleteRound` way out — opens the break-glass
 *   confirmation (`fideDeleteBreakGlassOpen`; confirming calls
 *   `confirmFideBreakGlass()`, which resends that DELETE with breakGlass)
 *   instead of the error toast (PairingsView, KnockoutView).
 * - `busy`: the deletion and the delete-later way out set `busy` too
 *   (KnockoutView: one flag disables reopen and delete); otherwise only a
 *   reopen does.
 */
export interface RoundDeletionMode {
  confirm: boolean;
  throughBlocks: boolean;
  fideBreakGlass: boolean;
  busy: boolean;
}

export type DeleteSource = "shown" | "later";

/**
 * The round lifecycle actions of a pairing view: reopen the round on show,
 * delete it (FIDE break-glass where the view has it), delete a later round
 * (the `deleteRound` way out of KO_RESULT_LATER_ROUND, F-A9) and force-complete
 * a stuck round (the FORCE_COMPLETE_ROUND block first; open games get 0–0
 * forfeits). Requests, confirmations and toasts are the same in every view;
 * what a view does with an answer is its callback:
 *
 * - `onReopened(data, roundNumber)`: the reopened round (the PATCH answer),
 *   in the view's round shape `R` (an individual or a team round; the
 *   lifecycle itself reads nothing of it).
 * - `onDeleted(roundNumber, scope, source)`: a deleted round; `scope` is the
 *   DELETE answer's (`package`: the whole schedule), `source` says whether it
 *   was the round on show or a later round (the way out).
 * - `onForceCompleted(roundNumber)`: before the readiness reload and the
 *   success toast.
 * - `refreshPage`: a view whose rounds come from the server page
 *   (KnockoutView: `router.refresh()`), called last after every success.
 */
export function useRoundLifecycle<R extends { roundNumber: number; status: string } = RoundData>({
  tournamentId,
  rounds,
  reopenTarget,
  deleteTarget,
  blocked,
  reloadReadiness,
  deletion,
  onReopened,
  onDeleted,
  onForceCompleted,
  refreshPage,
}: {
  tournamentId: string;
  /** The round list: the delete-later way out reopens the named round first when it is completed. */
  rounds: readonly { roundNumber: number; status: string }[];
  /** The round "reopen" acts on; null: nothing to reopen (the handler returns at once). */
  reopenTarget: number | null;
  /** The round "delete" acts on; null: nothing to delete (the handler returns at once). */
  deleteTarget: number | null;
  /** The view's BlockedActionDialog (force-complete; the deletion with `throughBlocks`). */
  blocked: Pick<BlockedAction, "run">;
  /** The why-blocked panel's reload (after a force-complete). */
  reloadReadiness: () => void;
  deletion: RoundDeletionMode;
  onReopened?: (data: R, roundNumber: number) => void;
  onDeleted?: (roundNumber: number, scope: DeleteRoundBody["scope"], source: DeleteSource) => void;
  onForceCompleted?: (roundNumber: number) => void;
  refreshPage?: () => void;
}) {
  const t = useTranslations("pairing");
  const tb = useTranslations("blocks");

  // True while a reopen runs — and, with `deletion.busy`, while a deletion runs.
  const [busy, setBusy] = useState(false);
  // Deleting a round with recorded results is FIDE-mode-locked; confirming
  // re-sends the DELETE with breakGlass: true — the round on show, or the
  // later round the way out named (review F7: it is reopened already).
  const [fideDeleteBreakGlassOpen, setFideDeleteBreakGlassOpen] = useState(false);
  const [fideBreakGlassLater, setFideBreakGlassLater] = useState<number | null>(null);

  async function handleReopenRound() {
    if (reopenTarget === null) return;
    if (!confirm(t("reopenRoundConfirm"))) return;
    const roundNumber = reopenTarget;
    setBusy(true);
    try {
      const res = await reopenRound<R>(tournamentId, roundNumber);

      if (!res.ok) {
        const data = res.body;
        toast.error(data.error || t("failedReopenRound"));
        return;
      }

      onReopened?.(res.data, roundNumber);
      refreshPage?.();
    } catch {
      toast.error(t("failedReopenRound"));
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteRound(breakGlass = false) {
    if (deleteTarget === null) return;
    const roundNumber = deleteTarget;
    // The break-glass resend was confirmed in its own dialog: not asked again.
    if (deletion.confirm && !breakGlass && !confirm(t("deleteRoundConfirm"))) return;
    if (deletion.busy) setBusy(true);

    // Deleting a round-robin / WAM schedule that holds results is an
    // explained block (DELETE_SCHEDULE_WITH_RESULTS): the dialog asks, and
    // accepting re-sends the DELETE with the acknowledgement.
    const attempt = (acks: string[]) => deleteRound(tournamentId, roundNumber, breakGlass, undefined, acks);
    const onError = (res: { body: { error?: string } }) => {
      const data = res.body;
      // FIDE-mode hard lock: deleting a round with recorded results
      // requires the explicit break-glass confirmation (irreversibly
      // revokes FIDE mode).
      if (deletion.fideBreakGlass && isFideModeLocked(data)) {
        setFideBreakGlassLater(null);
        setFideDeleteBreakGlassOpen(true);
        return;
      }
      toast.error(data.error || t("failedDeleteRound"));
    };
    const onSuccess = (data: DeleteRoundBody | undefined) => {
      onDeleted?.(roundNumber, data?.scope, "shown");
      refreshPage?.();
    };
    try {
      if (deletion.throughBlocks) {
        await blocked.run(attempt, { onSuccess, onError });
        return;
      }
      const res = await attempt([]);
      if (!res.ok) {
        onError(res);
        return;
      }
      onSuccess(res.data);
    } catch {
      // A request that throws (network failure, non-JSON error page) must
      // not be silent, in every view.
      toast.error(t("failedDeleteRound"));
    } finally {
      if (deletion.busy) setBusy(false);
    }
  }

  /**
   * The `deleteRound` way out of KO_RESULT_LATER_ROUND (F-A9): delete the
   * later round the block names (a completed one is reopened first), after
   * the arbiter confirms.
   */
  async function handleDeleteLaterRound(roundNumber: number, breakGlass = false) {
    // The break-glass resend was confirmed in its own dialog: not asked
    // again, and the round was reopened by the first attempt.
    if (!breakGlass && !confirm(t("deleteRoundConfirm"))) return;
    const completed = !breakGlass && rounds.find((r) => r.roundNumber === roundNumber)?.status === "COMPLETED";
    if (deletion.busy) setBusy(true);
    try {
      const res = await deleteLaterRound(tournamentId, roundNumber, completed, breakGlass);
      if (!res.ok) {
        // FIDE mode: the same break-glass confirmation as the direct delete.
        if (deletion.fideBreakGlass && !breakGlass && isFideModeLocked(res.body)) {
          setFideBreakGlassLater(roundNumber);
          setFideDeleteBreakGlassOpen(true);
          return;
        }
        toast.error(res.body.error || t("failedDeleteRound"));
        return;
      }
      onDeleted?.(roundNumber, res.data?.scope, "later");
      refreshPage?.();
    } catch {
      toast.error(t("failedDeleteRound"));
    } finally {
      if (deletion.busy) setBusy(false);
    }
  }

  /** The break-glass dialog confirmed: resend the DELETE it was opened for, with breakGlass. */
  async function confirmFideBreakGlass() {
    setFideDeleteBreakGlassOpen(false);
    const later = fideBreakGlassLater;
    setFideBreakGlassLater(null);
    if (later !== null) await handleDeleteLaterRound(later, true);
    else await handleDeleteRound(true);
  }

  // Stuck-round recovery: the server answers the FORCE_COMPLETE_ROUND block
  // first (open games get 0–0 forfeits), accepting it in the dialog resends.
  async function handleForceComplete(roundNumber: number) {
    await blocked.run((acks) => forceCompleteRound(tournamentId, roundNumber, acks), {
      onSuccess: () => {
        onForceCompleted?.(roundNumber);
        reloadReadiness();
        toast.success(tb("forceCompleted", { roundNumber }));
        refreshPage?.();
      },
      onError: (res) => toast.error(res.error || tb("dialog.failed")),
    });
  }

  return {
    busy,
    fideDeleteBreakGlassOpen,
    setFideDeleteBreakGlassOpen,
    handleReopenRound,
    handleDeleteRound,
    handleDeleteLaterRound,
    confirmFideBreakGlass,
    handleForceComplete,
  };
}

export type RoundLifecycle = ReturnType<typeof useRoundLifecycle>;
