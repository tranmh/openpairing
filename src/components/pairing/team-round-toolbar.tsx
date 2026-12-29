"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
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
import type { TeamRoundData } from "./pairing-types";
import { withRoundStatus } from "./round-logic";
import { teamRoundToEditor } from "./match-editor-logic";
import { FillRandomButton } from "./fill-random-button";
import { canFillRandom } from "./fill-random-logic";
import type { RoundDataState } from "./use-round-data";
import type { GenerationFlow } from "./use-generation-flow";
import type { RoundLifecycle } from "./use-round-lifecycle";
import type { RoundPreviewState } from "./use-round-preview";
import type { MatchEditor } from "./use-match-editor";

/**
 * TeamPairingsView's toolbar — mutating controls only, nothing for read-only
 * viewers: generate (or the stage's close action in its place), preview, a
 * round made by hand, edit the matches, fill with random results (test
 * copy), reopen and delete / reset.
 */
export function TeamRoundToolbar({
  tournamentId,
  readOnly,
  stageAction,
  generationSuppressed,
  isRrTeam,
  isKoTeam,
  isTestCopy,
  canReopenRound,
  canAttemptGenerate,
  canCreateManual,
  canDelete,
  creatingManual,
  editorOnShow,
  selectedRound,
  roundData,
  round,
  reloadReadiness,
  flow,
  preview,
  handleCreateManualRound,
  editor,
  lifecycle,
}: {
  tournamentId: string;
  readOnly: boolean;
  /** Multi-stage: the close-stage action that replaces the generate button. */
  stageAction?: React.ReactNode;
  /** Multi-stage: a stage tab rounds are not generated into (no generation controls). */
  generationSuppressed: boolean;
  /** A team round robin whose whole schedule is generated (and reset) at once. */
  isRrTeam: boolean;
  /** KNOCKOUT_TEAM, embedded in KnockoutView: no preview and no round by hand here. */
  isKoTeam: boolean;
  isTestCopy: boolean;
  canReopenRound: boolean;
  canAttemptGenerate: boolean;
  canCreateManual: boolean;
  canDelete: boolean;
  creatingManual: boolean;
  /** The team pairing editor is open on the round on show. */
  editorOnShow: boolean;
  selectedRound: number | null;
  roundData: TeamRoundData | null;
  round: Pick<RoundDataState<TeamRoundData>, "setRounds" | "roundCache" | "refreshRound">;
  reloadReadiness: () => void;
  flow: Pick<GenerationFlow, "generate" | "generating">;
  preview: Pick<RoundPreviewState, "openPreview">;
  handleCreateManualRound: () => Promise<void>;
  editor: Pick<MatchEditor, "start">;
  lifecycle: Pick<RoundLifecycle, "busy" | "handleReopenRound" | "handleDeleteRound">;
}) {
  const t = useTranslations("pairing");
  const tc = useTranslations("common");
  const { setRounds, roundCache, refreshRound } = round;

  if (readOnly) return null;
  return (
    <div className="flex items-center gap-2 flex-wrap print:hidden">
      {/* KNOCKOUT_TEAM: the knockout view generates (decision 2026-12-13). */}
      {stageAction ?? (generationSuppressed || isKoTeam ? null : (
        <Button onClick={() => flow.generate()} disabled={!canAttemptGenerate || flow.generating}>
          {flow.generating
            ? tc("generating")
            : isRrTeam
              ? t("generateAllRounds")
              : t("generateRound")}
        </Button>
      ))}
      {/* Pairing preview (docs/plans/arbiter-flexibility.md, Phase 5). */}
      {!stageAction && !generationSuppressed && !isKoTeam && (
        <Button
          variant="outline"
          onClick={() => preview.openPreview()}
          disabled={!canAttemptGenerate || flow.generating}
          data-testid="preview-next-round"
        >
          {t("preview.open")}
        </Button>
      )}
      {!stageAction && !generationSuppressed && !isKoTeam && (
        <Button
          variant="outline"
          onClick={() => void handleCreateManualRound()}
          disabled={!canCreateManual || creatingManual || flow.generating}
          title={t("manualRound.createHint")}
          data-testid="create-manual-round"
        >
          {creatingManual ? tc("generating") : t("manualRound.create")}
        </Button>
      )}
      {/* A round under way stays editable; its matches with a result are locked. */}
      {(roundData?.status === "PAIRED" || roundData?.status === "IN_PROGRESS") && !editorOnShow && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => void editor.start(roundData.roundNumber, teamRoundToEditor(roundData.teamPairings))}
          data-testid="edit-team-matches"
        >
          {t("teamEditor.edit")}
        </Button>
      )}
      {roundData && !editorOnShow && canFillRandom({ isTestCopy, readOnly, status: roundData.status }) && (
        <FillRandomButton
          tournamentId={tournamentId}
          roundNumber={roundData.roundNumber}
          onFilled={(answer) => {
            if (answer.status) {
              setRounds((prev) => withRoundStatus(prev, { roundNumber: answer.roundNumber, status: answer.status! }));
            }
            roundCache.current.delete(answer.roundNumber);
            void refreshRound(answer.roundNumber);
            reloadReadiness();
          }}
        />
      )}
      {canReopenRound && !isRrTeam && roundData?.status === "COMPLETED" && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => void lifecycle.handleReopenRound()}
          disabled={lifecycle.busy}
          data-testid="team-reopen-round"
        >
          {lifecycle.busy ? tc("loading") : t("reopenRound")}
        </Button>
      )}
      {canDelete && (
        <AlertDialog>
          <AlertDialogTrigger
            render={
              <Button variant="destructive" size="sm" />
            }
          >
            {isRrTeam ? t("resetAllPairings") : t("deleteRound")}
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{isRrTeam ? `${t("resetAllPairings")}?` : `${t("deleteRound")} ${selectedRound}?`}</AlertDialogTitle>
              <AlertDialogDescription>
                {isRrTeam ? t("deleteTeamRoundConfirmAll") : t("deleteTeamRoundConfirm")}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
              <AlertDialogAction onClick={() => lifecycle.handleDeleteRound()}>
                {isRrTeam ? tc("reset") : tc("delete")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
