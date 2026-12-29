"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface TiedMatchInfo {
  slotNumber: number;
  whitePlayerId: string;
  blackPlayerId: string;
  whitePlayerName: string;
  blackPlayerName: string;
  /**
   * A team match: its Berlin count (white = the game-1 home team), shown as
   * a suggestion; the arbiter decides (D3.5, src/lib/knockout/team-tiebreak.ts).
   */
  berlin?: { white: number; black: number };
}

interface TiedMatchResolverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tiedMatches: TiedMatchInfo[];
  /**
   * Resolves a single tied match. Called per slot — the dialog accumulates
   * the picks locally, calls this for each slot on submit, then triggers
   * the parent's "generate next round" retry.
   */
  onResolve: (
    slotNumber: number,
    winnerId: string,
  ) => Promise<void>;
  /** Called once all slots are resolved, to retry generateNextRound. */
  onAllResolved: () => void;
}

/**
 * Lets the arbiter pick a winner per tied KO match when the tournament
 * uses MANUAL policy or the auto-tiebreak chain is exhausted. Each pick
 * POSTs to /resolve-tied-match; once every slot has a pick, the parent
 * is told to retry round generation.
 */
export function TiedMatchResolver({
  open,
  onOpenChange,
  tiedMatches,
  onResolve,
  onAllResolved,
}: TiedMatchResolverProps) {
  const t = useTranslations("knockout");
  const tc = useTranslations("common");
  const [picks, setPicks] = useState<Record<number, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const allPicked = tiedMatches.every((m) => picks[m.slotNumber]);

  async function handleSubmit() {
    if (!allPicked) return;
    setSubmitting(true);
    try {
      for (const m of tiedMatches) {
        const winnerId = picks[m.slotNumber];
        if (winnerId) {
          await onResolve(m.slotNumber, winnerId);
        }
      }
      onAllResolved();
      onOpenChange(false);
      setPicks({});
    } catch {
      // A refused pick: the parent has said why (a toast, or the blocked-action
      // dialog of KO_RESULT_LATER_ROUND, which closes this resolver, F-B7).
      // The remaining picks are not sent.
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("tiedMatch.title")}</DialogTitle>
          <DialogDescription>
            {t("tiedMatch.description")}
          </DialogDescription>
          {tiedMatches.some((m) => m.berlin) && (
            <p className="text-sm text-muted-foreground">{t("tiedMatch.berlinHint")}</p>
          )}
        </DialogHeader>
        <ul className="space-y-3 py-2">
          {tiedMatches.map((m) => (
            <li key={m.slotNumber} className="space-y-2">
              <div className="text-sm font-medium">
                {t("tiedMatch.slotLabel", { slot: m.slotNumber })}
              </div>
              {m.berlin && (
                <div className="text-sm" data-testid={`berlin-count-${m.slotNumber}`}>
                  {t("tiedMatch.berlinCount", {
                    white: m.whitePlayerName,
                    whitePoints: m.berlin.white,
                    black: m.blackPlayerName,
                    blackPoints: m.berlin.black,
                  })}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={
                    picks[m.slotNumber] === m.whitePlayerId
                      ? "default"
                      : "outline"
                  }
                  onClick={() =>
                    setPicks((prev) => ({
                      ...prev,
                      [m.slotNumber]: m.whitePlayerId,
                    }))
                  }
                  aria-pressed={picks[m.slotNumber] === m.whitePlayerId}
                >
                  {t("tiedMatch.playerWins", { name: m.whitePlayerName })}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={
                    picks[m.slotNumber] === m.blackPlayerId
                      ? "default"
                      : "outline"
                  }
                  onClick={() =>
                    setPicks((prev) => ({
                      ...prev,
                      [m.slotNumber]: m.blackPlayerId,
                    }))
                  }
                  aria-pressed={picks[m.slotNumber] === m.blackPlayerId}
                >
                  {t("tiedMatch.playerWins", { name: m.blackPlayerName })}
                </Button>
              </div>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            {tc("cancel")}
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={!allPicked || submitting}
            aria-label={
              !allPicked ? t("tiedMatch.tooltipPickFirst") : undefined
            }
          >
            {submitting
              ? t("tiedMatch.savingResolution")
              : t("tiedMatch.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
