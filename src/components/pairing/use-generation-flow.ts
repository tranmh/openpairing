"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  sortWarningFromResponse,
  type SortWarningState,
} from "@/components/pairing/sort-warning-dialog";
import { createSortWarningActions } from "@/components/pairing/sort-warning-actions";
import type { UnratedLotteryWarning } from "@/components/pairing/unrated-lottery-dialog";
import { classifyGenerationRefusal, unratedWarningFromResponse } from "./round-logic";
import { generateRound, type GenerateRoundErrorBody } from "./round-api";
import type { GenerateRoundOptions } from "./sort-warning-actions";
import type { BlockedAction } from "@/components/blocks/use-blocked-action";

/** The error toast's "pair manually" action, built by the flow (`onError`). */
export interface PairManuallyAction {
  label: string;
  onClick: () => void;
}

/**
 * The generation flow every pairing view runs in front of the rounds POST
 * (PairingsView through useGenerationGate; the team and knockout views'
 * copies follow the same order): the pre-R1 sort warning (409
 * PARTICIPANTS_NOT_SORTED) → the view's own refusals (`onRefusal`, e.g. the
 * knockout's tied matches) → the round-1 unrated lottery (409
 * NO_RATING_FOR_DISPLAY offering the draw) → any other explained block (the
 * BlockedActionDialog; accepting resends with the acknowledgement) → the
 * error, with "pair manually" offered (see `classifyGenerationRefusal`).
 *
 * What differs per view is a callback, so the toasts keep their literal keys
 * at the call site (src/components/CLAUDE.md):
 *
 * - `onSuccess(data, opts)`: the POST answer (a round, a list of rounds, …).
 * - `onError(data, pairManually)`: the error toast; `pairManually` is the
 *   toast action to pass on (undefined: none is offered).
 * - `onThrow()`: a thrown request (network failure, non-JSON error page).
 * - `onSortError(message)`: the sort dialog's sort request failed.
 * - `pairManually`: the view's round made by hand; undefined when the view
 *   offers none.
 *
 * `generating` is true while a generation runs; `setGenerating` lets a view's
 * own request (PairingsView's round made by hand) share the flag.
 */
export function useGenerationFlow<T>({
  tournamentId,
  isTeam,
  rounds,
  unratedLottery,
  blocked,
  pairManually,
  onRefusal,
  onSuccess,
  onError,
  onThrow,
  onSortError,
}: {
  tournamentId: string;
  /** The sort dialog sorts teams (board order is never auto-fixed) rather than players. */
  isTeam: boolean;
  /** The round list: the lottery is offered only before a round was played. */
  rounds: readonly { status: string }[];
  /** The view offers the round-1 draw without ratings (individual Swiss, Swiss team). */
  unratedLottery: boolean;
  blocked: Pick<BlockedAction, "present">;
  pairManually?: () => void;
  /** A refusal the view handles itself, checked after the sort warning; true: handled. */
  onRefusal?: (status: number, data: GenerateRoundErrorBody) => boolean;
  onSuccess: (data: T, opts: GenerateRoundOptions) => void;
  onError: (data: GenerateRoundErrorBody, pairManually: PairManuallyAction | undefined) => void;
  onThrow: () => void;
  onSortError: (message?: string) => void;
}) {
  const t = useTranslations("pairing");

  const [generating, setGenerating] = useState(false);
  const [sortWarning, setSortWarning] = useState<SortWarningState | null>(null);
  const [sortWorking, setSortWorking] = useState(false);
  const [unratedWarning, setUnratedWarning] = useState<UnratedLotteryWarning | null>(null);

  async function generate(opts: GenerateRoundOptions = {}) {
    setGenerating(true);
    try {
      // Round-1 draw without ratings (unratedLottery) — see
      // UnratedLotteryDialog. The server treats the flag as `force` too.
      const res = await generateRound<T>(tournamentId, opts);
      if (!res.ok) {
        const data = res.body;
        // Server guards are authoritative; the lottery gate only keeps the
        // dialog off mid-tournament and off the systems without it.
        const preRoundOne = !rounds.some((r) => r.status !== "PENDING");
        const refusal = classifyGenerationRefusal(res.status, data, {
          lotteryOffered: unratedLottery && preRoundOne && !opts.unratedLottery,
          pairManually: pairManually !== undefined,
        });
        if (refusal.kind === "sortWarning") {
          setSortWarning(sortWarningFromResponse(data));
          return;
        }
        if (onRefusal?.(res.status, data)) return;
        // Round 1 blocked by unrated participants: offer the lottery instead
        // of a dead-end toast.
        if (refusal.kind === "unratedLottery") {
          setUnratedWarning(unratedWarningFromResponse(data));
          return;
        }
        // Any other explained block: say what and why, let the arbiter accept
        // it (resend with the acknowledgement) or take a way out.
        if (refusal.kind === "blocked") {
          blocked.present({
            block: refusal.block,
            sent: opts.acknowledge ?? [],
            retry: (acknowledge) => generate({ ...opts, acknowledge }),
          });
          return;
        }
        // Whatever went wrong, a round made by hand is offered right from
        // the error toast (docs/plans/arbiter-flexibility.md) — except when
        // the tournament changed while it ran: generating again is the fix.
        onError(
          data,
          refusal.offerPairManually && pairManually
            ? { label: t("pairManually"), onClick: () => pairManually() }
            : undefined,
        );
        return;
      }
      onSuccess(res.data, opts);
    } catch {
      // A thrown request (network failure, or a non-JSON error page such as a
      // proxy 502/504 — the error body is read strictly) must not be silent.
      onThrow();
    } finally {
      setGenerating(false);
    }
  }

  // Confirmed in UnratedLotteryDialog: draw the starting list by lot and
  // generate round 1 in one server call (POST /rounds?unratedLottery=1).
  async function handleUnratedLotteryConfirm() {
    setUnratedWarning(null);
    await generate({ unratedLottery: true });
  }

  // The dialog's two actions (shared by the three views):
  // sort → generate without force; "continue anyway" → generate with force.
  function sortWarningActions(warning: SortWarningState) {
    return createSortWarningActions({
      tournamentId,
      isTeam,
      warning,
      fetch,
      setWarning: setSortWarning,
      generate: (opts) => generate(opts),
      onSortError,
    });
  }

  async function handleSortAndContinue() {
    if (!sortWarning) return;
    setSortWorking(true);
    try {
      await sortWarningActions(sortWarning).sortNowAndContinue();
    } finally {
      setSortWorking(false);
    }
  }

  async function handleContinueAnyway() {
    if (!sortWarning) return;
    await sortWarningActions(sortWarning).continueAnyway();
  }

  return {
    generating,
    setGenerating,
    sortWarning,
    setSortWarning,
    sortWorking,
    unratedWarning,
    setUnratedWarning,
    generate,
    handleUnratedLotteryConfirm,
    handleSortAndContinue,
    handleContinueAnyway,
  };
}

export type GenerationFlow<T = unknown> = ReturnType<typeof useGenerationFlow<T>>;
