"use client";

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
import type { Rematch } from "@/lib/pairing/rematch-check";

interface NamedPlayer {
  id: string;
  name: string;
}

interface PairingWithPlayers {
  whitePlayer: NamedPlayer;
  blackPlayer: NamedPlayer | null;
}

/**
 * Non-blocking rematch confirmation shown when saving manual pairing edits
 * repeats an earlier opponent. Extracted verbatim from the `<AlertDialog>`
 * at the bottom of pairings-view.tsx.
 */
export function RematchConfirmDialog({
  pendingRematches,
  localPairings,
  onOpenChange,
  onConfirm,
  t,
  tc,
}: {
  pendingRematches: Rematch[] | null;
  localPairings: PairingWithPlayers[];
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  t: (key: string) => string;
  tc: (key: string) => string;
}) {
  return (
    <AlertDialog open={pendingRematches !== null} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("rematchConfirmTitle")}</AlertDialogTitle>
          <AlertDialogDescription>{t("rematchConfirmBody")}</AlertDialogDescription>
        </AlertDialogHeader>
        {pendingRematches && (
          <ul style={{ margin: "0 0 4px", paddingLeft: 18, fontSize: "0.8125rem" }}>
            {pendingRematches.map((rm, i) => {
              const nameOf = (pid: string) =>
                localPairings
                  .flatMap((p) => [p.whitePlayer, p.blackPlayer])
                  .find((p) => p?.id === pid)?.name ?? pid;
              return (
                <li key={i}>
                  {nameOf(rm.whiteId)} – {nameOf(rm.blackId)} (R
                  {rm.rounds.join(", R")})
                </li>
              );
            })}
          </ul>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{t("saveAnyway")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
