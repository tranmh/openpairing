"use client";

import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * Shape of the round-1 preflight 400 (`code: "NO_RATING_FOR_DISPLAY"`) as the
 * views keep it: `count` participants without a rating, their names (first
 * five), and the server-localized `details` lines that already list them.
 */
export type UnratedLotteryWarning = {
  count: number;
  affectedNames: string[];
  details?: string[];
};

/**
 * Strong-warning confirm dialog shown instead of the dead-end preflight toast
 * when round 1 of a Swiss tournament cannot be generated because participants
 * lack a rating. Confirming draws the starting list by lot and switches the
 * tournament's unrated policy to SORT_TO_END (POST /rounds?unratedLottery=1).
 * See docs/plans/unrated-lottery-round-one.md.
 */
export function UnratedLotteryDialog({
  open,
  onOpenChange,
  warning,
  kind,
  onConfirm,
  working,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  warning: UnratedLotteryWarning | null;
  kind: "players" | "teams";
  onConfirm: () => void;
  working: boolean;
}) {
  const t = useTranslations("pairing");
  const tc = useTranslations("common");

  if (!warning) return null;

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("unratedLotteryTitle")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t(
              kind === "teams"
                ? "unratedLotteryCountTeams"
                : "unratedLotteryCountPlayers",
              { count: warning.count },
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {warning.details?.map((line) => (
          <p key={line} className="text-sm text-muted-foreground">
            {line}
          </p>
        ))}
        <div
          role="alert"
          className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm"
        >
          <ul className="list-disc pl-5 space-y-1">
            <li>{t("unratedLotteryConsequenceShuffle")}</li>
            <li>{t("unratedLotteryConsequencePolicy")}</li>
            <li>{t("unratedLotteryConsequenceNotConform")}</li>
            <li>{t("unratedLotteryConsequenceIrreversible")}</li>
          </ul>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={working}>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault();
              onConfirm();
            }}
            disabled={working}
            className="bg-amber-800 text-white hover:bg-amber-900"
          >
            {working ? tc("generating") : t("unratedLotteryConfirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
