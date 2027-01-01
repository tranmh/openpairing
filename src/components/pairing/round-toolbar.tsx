"use client";

import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ExclusionDialog } from "@/components/pairing/exclusion-dialog";
import { isSystem } from "@/lib/tournament-types";
import { type RoundData, type RoundSummary } from "./pairing-types";
import type { PairingEditor } from "./use-pairing-editor";
import { deletesWholeSchedule } from "./round-logic";

// Map round status -> Board Grid `.bg-tag` variant
const STATUS_TAG_VARIANT: Record<string, string> = {
  PAIRED: "muted",
  IN_PROGRESS: "live",
  COMPLETED: "ok",
};

/**
 * PairingsView's status bar for the round on show: status tag, paired-at
 * time, edit / reopen, the editor's save / discard / pair-the-rest /
 * regenerate / exclusions / forbidden-pairs controls, and delete / reset.
 */
export function RoundToolbar({
  tournamentId,
  tournamentType,
  rrAuto,
  readOnly,
  rounds,
  roundData,
  canEdit,
  canReopenRound,
  reopening,
  handleReopenRound,
  canPairRemaining,
  unpairedCount,
  canRegenerate,
  canManageExclusions,
  canDelete,
  handleDeleteRound,
  editor,
}: {
  tournamentId: string;
  tournamentType: string;
  rrAuto: boolean;
  readOnly: boolean;
  rounds: RoundSummary[];
  roundData: RoundData;
  canEdit: boolean;
  canReopenRound: boolean;
  reopening: boolean;
  handleReopenRound: () => Promise<void>;
  canPairRemaining: boolean;
  unpairedCount: number;
  canRegenerate: boolean;
  canManageExclusions: boolean;
  canDelete: boolean | null;
  handleDeleteRound: (breakGlass?: boolean) => Promise<void>;
  editor: Pick<
    PairingEditor,
    | "editMode"
    | "enterEditMode"
    | "saving"
    | "pairingRemaining"
    | "handleSaveClick"
    | "exitEditMode"
    | "handlePairRemaining"
    | "regenerating"
    | "handleRegenerate"
    | "localPairings"
    | "setForbiddenPairsOpen"
  >;
}) {
  const t = useTranslations("pairing");
  const tc = useTranslations("common");
  const th = useTranslations("arbiterHelp");
  const format = useFormat();
  // An automatic round robin resets its whole schedule — except from a round
  // made by hand after it, which is deleted on its own.
  const wholeSchedule = deletesWholeSchedule(rrAuto, roundData);
  const {
    editMode,
    enterEditMode,
    saving,
    pairingRemaining,
    handleSaveClick,
    exitEditMode,
    handlePairRemaining,
    regenerating,
    handleRegenerate,
    localPairings,
    setForbiddenPairsOpen,
  } = editor;

  return (
        <div
          className="print:hidden"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <span className={`bg-tag ${STATUS_TAG_VARIANT[roundData.status] ?? "muted"}`}>
              {t(`roundStatus.${roundData.status}`)}
            </span>
            {(() => {
              const summary = rounds.find(
                (r) => r.roundNumber === roundData.roundNumber
              );
              const time = format.time(summary?.createdAt);
              if (!time || !summary?.createdAt) return null;
              return (
                <span
                  className="num"
                  style={{ color: "var(--bg-muted)", fontSize: "0.75rem" }}
                  title={format.dateTime(summary.createdAt)}
                >
                  {t("pairedAt", { time })}
                </span>
              );
            })()}
            {!readOnly && canEdit && !editMode && (
              <button type="button" className="bg-btn ghost sm" onClick={enterEditMode} title={th("pairings.editPairings")}>
                {t("editPairings")}
              </button>
            )}
            {roundData.status === "COMPLETED" && canReopenRound && !editMode && (
              <button
                type="button"
                className="bg-btn ghost sm"
                onClick={handleReopenRound}
                disabled={reopening}
                title={th("pairings.reopenRound")}
              >
                {reopening ? tc("loading") : t("reopenRound")}
              </button>
            )}
            {editMode && (
              <>
                <button
                  type="button"
                  className="bg-btn acc sm"
                  onClick={handleSaveClick}
                  disabled={saving || pairingRemaining}
                >
                  {saving ? tc("saving") : t("saveChanges")}
                </button>
                <button
                  type="button"
                  className="bg-btn ghost sm"
                  onClick={exitEditMode}
                  disabled={saving}
                >
                  {t("discard")}
                </button>
                {canPairRemaining && (
                  // Wrapper carries the tooltip: a disabled <button> does not
                  // receive pointer events in every browser.
                  <span
                    title={
                      unpairedCount < 2
                        ? t("pairRemainingTooFew")
                        : th("pairings.pairRemaining")
                    }
                    style={{ display: "inline-flex" }}
                  >
                    <button
                      type="button"
                      className="bg-btn ghost sm"
                      onClick={handlePairRemaining}
                      disabled={unpairedCount < 2 || saving || pairingRemaining || regenerating}
                      aria-label={`${t("pairRemaining")} — ${
                        unpairedCount < 2
                          ? t("pairRemainingTooFew")
                          : th("pairings.pairRemaining")
                      }`}
                    >
                      {pairingRemaining ? t("pairingRemaining") : t("pairRemaining")}
                    </button>
                  </span>
                )}
                {canRegenerate && (
                  <button
                    type="button"
                    className="bg-btn ghost sm"
                    onClick={() => void handleRegenerate()}
                    disabled={regenerating}
                    title={th("pairings.regenerate")}
                  >
                    {regenerating ? t("regenerating") : t("regenerate")}
                  </button>
                )}
                {canManageExclusions && (
                  <ExclusionDialog
                    tournamentId={tournamentId}
                    roundNumber={roundData.roundNumber}
                    pairedPlayerIds={new Set(
                      localPairings.flatMap((p) => [
                        p.whitePlayer.id,
                        ...(p.blackPlayer ? [p.blackPlayer.id] : []),
                      ])
                    )}
                  />
                )}
                <button
                  type="button"
                  className="bg-btn ghost sm"
                  onClick={() => setForbiddenPairsOpen(true)}
                  title={th("pairings.forbiddenPairs")}
                >
                  {t("forbiddenPairs")}
                </button>
              </>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {!readOnly && (canDelete || isSystem(tournamentType, "WAM") || rrAuto) && !editMode && (
              <AlertDialog>
                <AlertDialogTrigger
                  render={
                    <button
                      type="button"
                      className="bg-btn ghost sm"
                      style={{ color: "var(--bg-err)" }}
                      title={th("pairings.deleteRound")}
                    />
                  }
                >
                  {wholeSchedule ? t("resetAllPairings") : t("deleteRound")}
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      {wholeSchedule ? `${t("resetAllPairings")}?` : `${t("deleteRound")} ${roundData.roundNumber}?`}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      {wholeSchedule
                        ? t("resetConfirm")
                        : t("deleteRoundConfirm")}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
                    <AlertDialogAction onClick={() => handleDeleteRound()}>
                      {tc("delete")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        </div>
  );
}
