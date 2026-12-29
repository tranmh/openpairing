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
import { ForbiddenPairsDialog } from "@/components/pairing/forbidden-pairs-dialog";
import { FideModeBreakGlassDialog } from "@/components/tournament/fide-mode-break-glass-dialog";
import { RematchConfirmDialog } from "./rematch-confirm-dialog";
import type { PairingData } from "./pairing-types";
import type { PairingEditor } from "./use-pairing-editor";
import type { RoundLifecycle } from "./use-round-lifecycle";
import type { ColorSwap } from "./use-color-swap";

/**
 * PairingsView's always-mounted dialogs: forbidden pairs, rematch confirm,
 * the three FIDE-mode break-glass confirmations (pairing save, round delete,
 * colour swap) and the colour-swap confirmation.
 */
export function PairingsDialogs({
  tournamentId,
  players,
  colorSwapPairing,
  colorSwapWouldRelock,
  editor,
  lifecycle,
  colorSwap,
}: {
  tournamentId: string;
  players: { id: string; name: string; startingRank: number }[];
  colorSwapPairing: PairingData | null;
  colorSwapWouldRelock: boolean;
  editor: Pick<
    PairingEditor,
    | "forbiddenPairsOpen"
    | "setForbiddenPairsOpen"
    | "rematchWarnings"
    | "localPairings"
    | "handleSaveChanges"
    | "fideBreakGlassOpen"
    | "setFideBreakGlassOpen"
  >;
  lifecycle: Pick<RoundLifecycle, "fideDeleteBreakGlassOpen" | "setFideDeleteBreakGlassOpen" | "confirmFideBreakGlass">;
  colorSwap: Pick<
    ColorSwap,
    | "colorSwapPairingId"
    | "setColorSwapPairingId"
    | "colorSwapping"
    | "submitColorSwap"
    | "fideColorSwapBreakGlassOpen"
    | "setFideColorSwapBreakGlassOpen"
    | "colorSwapBreakGlassId"
  >;
}) {
  const t = useTranslations("pairing");
  const tc = useTranslations("common");
  const tf = useTranslations("fideMode");
  const {
    forbiddenPairsOpen,
    setForbiddenPairsOpen,
    rematchWarnings,
    localPairings,
    handleSaveChanges,
    fideBreakGlassOpen,
    setFideBreakGlassOpen,
  } = editor;
  const { fideDeleteBreakGlassOpen, setFideDeleteBreakGlassOpen, confirmFideBreakGlass } = lifecycle;
  const {
    colorSwapPairingId,
    setColorSwapPairingId,
    colorSwapping,
    submitColorSwap,
    fideColorSwapBreakGlassOpen,
    setFideColorSwapBreakGlassOpen,
    colorSwapBreakGlassId,
  } = colorSwap;

  return (
    <>
      <ForbiddenPairsDialog
        tournamentId={tournamentId}
        players={players.map((p) => ({
          id: p.id,
          name: p.name,
          startingRank: p.startingRank,
        }))}
        open={forbiddenPairsOpen}
        onOpenChange={setForbiddenPairsOpen}
      />

      {/* Non-blocking rematch confirmation: lists pairings that repeat earlier
          opponents and lets the arbiter save anyway. */}
      <RematchConfirmDialog
        pendingRematches={rematchWarnings.pendingRematches}
        localPairings={localPairings}
        onOpenChange={(open) => {
          if (!open) rematchWarnings.setPendingRematches(null);
        }}
        onConfirm={() => {
          rematchWarnings.setPendingRematches(null);
          handleSaveChanges(true);
        }}
        t={t}
        tc={tc}
      />

      {/* FIDE-mode break-glass: confirming re-sends the pending manual edit
          with breakGlass: true, permanently revoking FIDE mode server-side. */}
      <FideModeBreakGlassDialog
        open={fideBreakGlassOpen}
        onOpenChange={setFideBreakGlassOpen}
        onConfirm={() => {
          setFideBreakGlassOpen(false);
          void handleSaveChanges(true, true);
        }}
      />

      {/* FIDE-mode break-glass for round deletion (the round on show, or the
          later round of a way out): confirming re-sends that DELETE with
          breakGlass: true, permanently revoking FIDE mode. */}
      <FideModeBreakGlassDialog
        open={fideDeleteBreakGlassOpen}
        onOpenChange={setFideDeleteBreakGlassOpen}
        actionDescription={tf("blockedRoundDeletion")}
        onConfirm={() => void confirmFideBreakGlass()}
      />

      {/* Color-swap confirmation. Spells out that the recorded result is
          mirrored (no score changes), plus the two situational consequences:
          the round re-locks to COMPLETED, and a matched live game is detached. */}
      <AlertDialog
        open={colorSwapPairingId !== null}
        onOpenChange={(open) => {
          if (!open) setColorSwapPairingId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("swapColorsConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("swapColorsConfirmBody")}
              {colorSwapWouldRelock && (
                <>
                  <br />
                  <br />
                  {t("swapColorsConfirmRelock")}
                </>
              )}
              {colorSwapPairing?.broadcastGame && (
                <>
                  <br />
                  <br />
                  {t("swapColorsBroadcastWarning")}
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={colorSwapping}
              onClick={() => {
                const pairingId = colorSwapPairingId;
                setColorSwapPairingId(null);
                if (pairingId) void submitColorSwap(pairingId);
              }}
            >
              {t("swapColors")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* FIDE-mode break-glass for the color swap: confirming re-sends the same
          swap with breakGlass: true, permanently revoking FIDE mode. */}
      <FideModeBreakGlassDialog
        open={fideColorSwapBreakGlassOpen}
        onOpenChange={setFideColorSwapBreakGlassOpen}
        actionDescription={tf("blockedColorSwap")}
        onConfirm={() => {
          setFideColorSwapBreakGlassOpen(false);
          if (colorSwapBreakGlassId) void submitColorSwap(colorSwapBreakGlassId, true);
        }}
      />
    </>
  );
}
