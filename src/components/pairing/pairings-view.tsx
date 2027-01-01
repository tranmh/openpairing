"use client";

import { RoundPhaseNote } from "@/components/round-phases/phase-ranges";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { countUnpairedPlayers } from "./pairing-editor-logic";
import { useChecklist } from "./use-checklist";
import { ChecklistPanel } from "./checklist-panel";
import type { RoundData, RoundSummary } from "./pairing-types";
import { encounterConfigOfRound, type EncounterColumns } from "@/lib/encounter/config";
import { PairingsTable } from "./pairings-table";
import { BoardNotices, type FixedBoardMap } from "./board-notices";
import { QuickResults } from "./quick-results";
import { useBoardMove } from "./use-board-move";
import {
  computeRoundGates,
  deletedWholeSchedule,
  isRrAuto,
  readinessKey,
  unratedWarningFromWorkaround,
  withRoundStatus,
} from "./round-logic";
import { FillRandomButton } from "./fill-random-button";
import { canFillRandom } from "./fill-random-logic";
import { PAIRING_ROUND_ADAPTER, useRoundData } from "./use-round-data";
import { usePairingEditor } from "./use-pairing-editor";
import { useGenerationGate } from "./use-generation-gate";
import { useRoundLifecycle } from "./use-round-lifecycle";
import { useResultChange } from "./use-result-change";
import { useColorSwap } from "./use-color-swap";
import { GenerationDialogs } from "./generation-dialogs";
import { RoundDialogs } from "./round-dialogs";
import { Chess960Banner } from "./chess960-banner";
import { useRoundPreview } from "./use-round-preview";
import { PairingsEmptyState } from "./pairings-empty-state";
import { RoundSelector } from "./round-selector";
import { RoundToolbar } from "./round-toolbar";
import { ManualPairingEditor } from "./manual-pairing-editor";
import { PairingsDialogs } from "./pairings-dialogs";
import { isSystem } from "@/lib/tournament-types";
import {
  manualRoundAllowed,
  readinessAllowsAttempt,
  workaroundDispatcher,
  workaroundNumber,
  workaroundString,
} from "@/components/blocks/blocks-logic";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { useReadiness } from "@/components/blocks/use-readiness";

// Tests and callers import these from this module.
export { PairingsTable } from "./pairings-table";

interface PairingsViewProps {
  tournamentId: string;
  tournamentType: string;
  totalRounds: number;
  initialRounds: RoundSummary[];
  sortingDisplay: string;
  rrMode?: string;
  rrHostPlayerId?: string;
  players?: { id: string; name: string; startingRank: number }[];
  playerGroups?: Record<string, string>;
  /** WAM: only this group's games are listed (`?group=`). */
  group?: string | null;
  scheduleMap?: Record<number, string>;
  /**
   * Whether the viewer may reopen a COMPLETED round to correct a result.
   * Threaded from the server page (config-level permission: OWNER/FULL).
   * OPERATIONS-only collaborators get `false` and never see the button.
   * Defaults to false so any caller that omits it stays locked-down.
   */
  canReopenRound?: boolean;
  /** Config permission (OWNER/FULL): may pick another sort criterion in the pre-R1 dialog. */
  canChangeSortCriterion?: boolean;
  /** Chess960 config; null/undefined when the tournament is classical. */
  chess960?: { mode: "TOURNAMENT" | "ROUND" | "GAME"; tournamentSp: number | null } | null;
  /**
   * Foreign ARBITER viewing someone else's tournament: hide every mutating
   * affordance (result entry, generate/edit/delete round, position overrides).
   * Defaults to false so any caller that omits it keeps full controls.
   */
  readOnly?: boolean;
  /**
   * Multi-stage pipelines (docs/plans/multi-stage-pipeline.md §Transition flow):
   * when the ACTIVE stage is finished and still owes a transition, the arbiter's
   * next action is "close the stage", not "generate the next round" — the rounds
   * route refuses generation with `STAGE_TRANSITION_PENDING` until it happens.
   * The server page passes the close CTA here and it REPLACES the generation
   * buttons.
   *
   * Undefined for every single-stage tournament, and the fragment it replaces
   * renders no wrapper, so the classic DOM is byte-identical.
   */
  stageAction?: React.ReactNode;
  /**
   * `roundNumber → label` for the round chips, supplied only by a MULTI-STAGE
   * pipeline ("Runde 5 (Vorrunde)", "Stichkampf") — see
   * src/lib/stages/round-label.ts. Undefined for every classic tournament, which
   * keeps the chip's original `{tc("round")} {n}` markup.
   */
  roundLabels?: Record<number, string>;
  /**
   * MULTI-STAGE: the tab on show is NOT the stage rounds are generated into, so
   * this view is a read surface. Suppresses the generation controls entirely —
   * `stageAction ?? <generate buttons>` would otherwise fall through to the
   * buttons on every foreign tab and generate a round into the ACTIVE stage
   * while the arbiter is reading a finished one. Undefined/false everywhere
   * else, so the classic DOM is unchanged.
   */
  generationSuppressed?: boolean;
  /**
   * Planned rounds of the stage on show. `totalRounds` is the whole pipeline's
   * budget (`Tournament.rounds`), which a stage-scoped round list must not be
   * compared against. Undefined for classic tournaments and bracket stages.
   */
  stageRoundBudget?: number;
  /**
   * A test copy (docs/plans/arbiter-flexibility.md, Phase 6): the round on
   * show gets "Fill with random results". False / undefined everywhere else,
   * so a real tournament's DOM is unchanged.
   */
  isTestCopy?: boolean;
  /** Player id → fixed board. */
  fixedBoards?: FixedBoardMap;
  /** The tournament's encounter columns (several games per Swiss round); absent = one game. */
  encounter?: EncounterColumns;
  /** `Tournament.roundPhases`: the rounds in sections of their own format. */
  roundPhases?: string | null;
}

// --- Component ---

/**
 * Dashboard pairings for SWISS, ROUND_ROBIN (all rrModes) and WAM. State and
 * handlers live in the use-* hooks next to this file, decisions in
 * round-logic.ts, requests in round-api.ts; this component wires them to the
 * presentational pieces.
 */
export function PairingsView({
  tournamentId,
  tournamentType,
  totalRounds,
  initialRounds,
  sortingDisplay,
  rrMode = "standard",
  rrHostPlayerId,
  players = [],
  playerGroups,
  group = null,
  scheduleMap,
  canReopenRound = false,
  canChangeSortCriterion = false,
  chess960 = null,
  readOnly = false,
  stageAction,
  roundLabels,
  generationSuppressed = false,
  stageRoundBudget,
  isTestCopy = false,
  encounter,
  roundPhases,
  fixedBoards = {},
}: PairingsViewProps) {
  const t = useTranslations("pairing");
  const tEncounter = useTranslations("encounter");
  const tc = useTranslations("common");
  const round = useRoundData(tournamentId, initialRounds, { adapter: PAIRING_ROUND_ADAPTER });
  const {
    rounds,
    selectedRound,
    selectRound,
    roundData,
    loading,
    refreshRound,
    setRounds,
    currentScores,
  } = round;
  const encounterConfig = roundData && encounterConfigOfRound({ ...encounter, type: tournamentType }, roundData);
  const blocked = useBlockedAction();
  const editor = usePairingEditor(tournamentId, round, blocked);
  const { editMode, localPairings } = editor;
  // Individual round-robin in an automatic mode (standard / Scheveningen /
  // simultaneous): all rounds are generated and reset together.
  const rrAuto = isRrAuto(tournamentType, rrMode);
  const gate = useGenerationGate({ tournamentId, tournamentType, rrMode, rrAuto, round, editor, blocked });
  // "Preview next round" (Phase 5): the same generation, committed from the dialog.
  const preview = useRoundPreview({ tournamentId, generate: gate.handleGenerateRound });
  // Why-blocked panel (docs/plans/arbiter-flexibility.md, Phase 1): reloaded
  // whenever a round appears, disappears or changes status. Not on a foreign
  // stage tab, which never generates.
  const { readiness, reload: reloadReadiness } = useReadiness(tournamentId, readinessKey(rounds), !generationSuppressed);
  const { handleResultChange } = useResultChange({ tournamentId, round, blocked });
  const lifecycle = useRoundLifecycle({
    tournamentId,
    rounds,
    reopenTarget: roundData?.roundNumber ?? null,
    deleteTarget: roundData?.roundNumber ?? null,
    blocked,
    reloadReadiness,
    // The toolbar's dialog asks before a deletion; FIDE mode asks to break glass.
    deletion: { confirm: false, throughBlocks: true, fideBreakGlass: true, busy: false },
    onReopened: (data) => {
      const updatedRound: RoundData = data;
      round.roundCache.current.set(updatedRound.roundNumber, updatedRound);
      // Shown only while its round is still on show (round-loader.ts).
      if (round.claimRound(updatedRound.roundNumber)) round.setRoundData(updatedRound);

      // Reflect the new status in the round tab list so the checkmark and
      // selectable result controls update without a full reload.
      setRounds((prev) =>
        prev.map((r) =>
          r.roundNumber === updatedRound.roundNumber
            ? { ...r, status: updatedRound.status }
            : r
        )
      );
    },
    // The round list after a deletion: the whole schedule, or that round only.
    onDeleted: (deleted, scope) =>
      round.removeDeletedRound(deleted, deletedWholeSchedule(scope, isSystem(tournamentType, "WAM") || rrAuto)),
    onForceCompleted: (roundNumber) => {
      setRounds((prev) =>
        prev.map((r) => (r.roundNumber === roundNumber ? { ...r, status: "COMPLETED" } : r)),
      );
      if (selectedRound === roundNumber) refreshRound(roundNumber);
    },
  });
  const colorSwap = useColorSwap({ tournamentId, round });
  const { handleMoveBoard } = useBoardMove({ tournamentId, round });
  const { colorSwapPairingId, requestColorSwap } = colorSwap;
  const [selectedHostId, setSelectedHostId] = useState<string>(rrHostPlayerId ?? "");

  // Checklist panel toggle + fetch (src/components/pairing/use-checklist.ts).
  const checklist = useChecklist(tournamentId);
  const scoreBeforeLabel = t("scoreBeforeRound");

  const workarounds = workaroundDispatcher({
    // Enter the round's results: out of edit mode, the round fetched again
    // (a refused edit of a round finished meanwhile must not re-show the
    // cached PAIRED copy); only a round this view lists (review F2).
    enterResults: (w) => {
      const n = workaroundNumber(w, "roundNumber");
      if (n === null || !rounds.some((r) => r.roundNumber === n)) return;
      editor.exitEditMode();
      round.reloadRound(n);
    },
    forceCompleteRound: (w) => {
      const n = workaroundNumber(w, "roundNumber");
      if (n !== null) void lifecycle.handleForceComplete(n);
    },
    // A result that would flip a match a later round was paired from
    // (KO_RESULT_LATER_ROUND): delete that later round first (F-A9).
    deleteRound: (w) => {
      const n = workaroundNumber(w, "roundNumber");
      if (n !== null) void lifecycle.handleDeleteLaterRound(n);
    },
    // A round made by hand exists for every system of this view (Phase 2);
    // the other engine for individual Swiss.
    pairManually: () => void gate.handleGenerateManualRound(),
    // A previewed round whose inputs changed (PREVIEW_STALE): preview again.
    previewAgain: () => preview.previewAgain(),
    // Another generation created the round first (ROUND_ALREADY_CREATED):
    // this view keeps its round list in state, so the page is loaded again.
    reloadRounds: () => window.location.reload(),
    // The round-1 draw without ratings does not apply (UNRATED_LOTTERY_NOT_APPLICABLE).
    generateWithoutLottery: () => void gate.handleGenerateRound(),
    ...(isSystem(tournamentType, "SWISS")
      ? {
          // Round 1 without ratings (NO_RATING_FOR_DISPLAY): the lottery dialog.
          drawUnratedLottery: (w) => gate.setUnratedWarning(unratedWarningFromWorkaround(w)),
          tryOtherEngine: (w) => {
            const engine = workaroundString(w, "engine");
            if (engine) void gate.handleGenerateRound({ engine });
          },
        }
      : {}),
  });

  const {
    isLatestRound,
    canDelete,
    canGenerateNext,
    canEdit,
    canSwapColors,
    colorSwapWouldRelock,
    canRegenerate,
    canManageExclusions,
    canPairRemaining,
  } = computeRoundGates({
    tournamentType,
    rrMode,
    rounds,
    roundData,
    readOnly,
    canReopenRound,
    totalRounds,
    stageRoundBudget,
  });
  // The client's own count says "no" at the planned last round and over an
  // unfinished round; the server may still accept the click after an
  // acknowledgement (completed tournament, one more round). Only a block the
  // arbiter cannot accept keeps the button disabled — the panel explains it.
  const canAttemptNext = canGenerateNext || readinessAllowsAttempt(readiness);
  // A round made by hand: whenever every block it meets can be accepted.
  const canCreateManual = manualRoundAllowed(readiness, canGenerateNext);

  /** The staged pairing, for the confirmation dialog's conditional lines. */
  const colorSwapPairing =
    roundData?.pairings.find((p) => p.id === colorSwapPairingId) ?? null;
  const unpairedCount = countUnpairedPlayers(localPairings);

  // Mounted in every render branch so the pre-R1 sort check and the round-1
  // unrated-lottery prompt always have a UI.
  const sortDialog = (
    <GenerationDialogs
      sortWarning={gate.sortWarning}
      setSortWarning={gate.setSortWarning}
      canChangeSortCriterion={canChangeSortCriterion}
      handleSortAndContinue={gate.handleSortAndContinue}
      handleContinueAnyway={gate.handleContinueAnyway}
      sortWorking={gate.sortWorking}
      unratedWarning={gate.unratedWarning}
      setUnratedWarning={gate.setUnratedWarning}
      kind="players"
      handleUnratedLotteryConfirm={gate.handleUnratedLotteryConfirm}
      generating={gate.generating}
    />
  );

  // The blocked dialog, the preview and the why-blocked panel (not on a
  // foreign stage tab, which never generates).
  const roundDialogs = (
    <RoundDialogs
      blocked={blocked}
      workarounds={workarounds}
      preview={preview}
      sortingDisplay={sortingDisplay}
      playerGroups={playerGroups}
      readiness={readiness}
      showReadiness={!generationSuppressed}
      readOnly={readOnly}
    />
  );

  // --- Empty state ---
  if (rounds.length === 0) {
    return (
      <>
        {sortDialog}
        {roundDialogs}
        <PairingsEmptyState
          tournamentId={tournamentId}
          tournamentType={tournamentType}
          rrMode={rrMode}
          rrAuto={rrAuto}
          readOnly={readOnly}
          players={players}
          selectedHostId={selectedHostId}
          setSelectedHostId={setSelectedHostId}
          generating={gate.generating}
          handleGenerateRound={gate.handleGenerateRound}
          handlePreviewRound={() => preview.openPreview()}
        />
      </>
    );
  }

  // --- Main UI ---
  return (
    <div className="space-y-4">
      {sortDialog}
      {roundDialogs}
      <RoundSelector
        rounds={rounds}
        selectedRound={selectedRound}
        setSelectedRound={selectRound}
        checklist={checklist}
        roundLabels={roundLabels}
        scheduleMap={scheduleMap}
        stageAction={stageAction}
        generationSuppressed={generationSuppressed}
        readOnly={readOnly}
        tournamentType={tournamentType}
        rrMode={rrMode}
        canGenerateNext={canAttemptNext}
        canCreateManual={canCreateManual}
        generating={gate.generating}
        handleGenerateRound={gate.handleGenerateRound}
        handleGenerateManualRound={gate.handleGenerateManualRound}
        handlePreviewRound={() => preview.openPreview()}
      />

      <RoundPhaseNote tournament={{ type: tournamentType, roundPhases, rounds: totalRounds }} round={roundData} />

      {checklist.showChecklist ? (
        <ChecklistPanel
          loading={checklist.checklistLoading}
          data={checklist.checklistData}
          loadingLabel={t("loadingChecklist")}
        />
      ) : (
        <>
          {/* Round status bar */}
      {roundData && (
        <RoundToolbar
          tournamentId={tournamentId}
          tournamentType={tournamentType}
          rrAuto={rrAuto}
          readOnly={readOnly}
          rounds={rounds}
          roundData={roundData}
          canEdit={canEdit}
          canReopenRound={canReopenRound}
          reopening={lifecycle.busy}
          handleReopenRound={lifecycle.handleReopenRound}
          canPairRemaining={canPairRemaining}
          unpairedCount={unpairedCount}
          canRegenerate={canRegenerate}
          canManageExclusions={canManageExclusions}
          canDelete={canDelete}
          handleDeleteRound={lifecycle.handleDeleteRound}
          editor={editor}
        />
      )}

      {/* Test copy: fill the round on show with random results (Phase 6). */}
      {roundData && !editMode && canFillRandom({ isTestCopy, readOnly, status: roundData.status }) && (
        <div className="print:hidden" style={{ display: "flex", justifyContent: "flex-end" }}>
          <FillRandomButton
            tournamentId={tournamentId}
            roundNumber={roundData.roundNumber}
            onFilled={(answer) => {
              if (answer.status) setRounds((prev) => withRoundStatus(prev, { roundNumber: answer.roundNumber, status: answer.status! }));
              refreshRound(answer.roundNumber);
              reloadReadiness();
            }}
          />
        </div>
      )}

      {/* Reopen warning: correcting an earlier round while later rounds exist
          does NOT auto-modify their pairings — the arbiter must review them.
          Shown for IN_PROGRESS too: a reopened round sits in that state for the
          whole correction (result fix and/or color swap), which is exactly when
          the warning is most relevant. */}
      {roundData &&
        (roundData.status === "COMPLETED" || roundData.status === "IN_PROGRESS") &&
        canReopenRound &&
        !editMode &&
        !isLatestRound && (
          <div
            className="bg-panel warn print:hidden"
            style={{ padding: "8px 16px", fontSize: "0.8125rem" }}
          >
            {t("laterRoundsAffectedWarning")}
          </div>
        )}

      {/* Chess960 starting position (TOURNAMENT/ROUND modes: one banner;
          GAME mode: per-row chips in the table + a redraw-all action) */}
      <Chess960Banner
        tournamentId={tournamentId}
        chess960={chess960}
        round={roundData}
        readOnly={readOnly}
        onUpdated={(roundNumber) => refreshRound(roundNumber)}
        redrawAll="inline-style"
      />

      {/* Pairings table */}
      {loading ? (
        <div className="center" style={{ padding: "32px 0", color: "var(--bg-muted)" }}>
          {tc("loading")}
        </div>
      ) : roundData ? (
        editMode ? (
          <ManualPairingEditor
            roundData={roundData}
            sortingDisplay={sortingDisplay}
            currentScores={currentScores}
            scoreBeforeLabel={scoreBeforeLabel}
            editor={editor}
          />
        ) : (
          <>
          {encounterConfig && (
            <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)", marginBottom: 8 }}>{tEncounter("entryHint")}</p>
          )}
          {!readOnly && roundData.status !== "COMPLETED" && (
            <BoardNotices rows={roundData.pairings} fixedBoards={fixedBoards} onMove={handleMoveBoard} />
          )}
          <QuickResults enabled={!encounterConfig && !readOnly && roundData.status !== "COMPLETED" && roundData.pairings.some((p) => p.blackPlayer)}>
          <PairingsTable
            onMoveBoard={readOnly || roundData.status === "COMPLETED" ? undefined : handleMoveBoard}
            encounter={encounterConfig}
            pairings={group ? roundData.pairings.filter((p) => playerGroups?.[p.whitePlayer.id] === group) : roundData.pairings}
            status={roundData.status}
            sortingDisplay={sortingDisplay}
            playerGroups={playerGroups}
            onResultChange={handleResultChange}
            onSwapColors={canSwapColors ? requestColorSwap : undefined}
            readOnly={readOnly}
            scoresBefore={currentScores}
            labels={{ bd: t("bd"), white: tc("white"), result: tc("result"), black: tc("black"), bye: t("byeParens"), group: tc("group"), swapColors: t("swapColors"), scoreBefore: scoreBeforeLabel }}
            chess960Game={
              chess960?.mode === "GAME"
                ? {
                    tournamentId,
                    roundNumber: roundData.roundNumber,
                    onUpdated: () => refreshRound(roundData.roundNumber),
                  }
                : null
            }
          />
          </QuickResults>
          </>
        )
      ) : null}
        </>
      )}

      <PairingsDialogs
        tournamentId={tournamentId}
        players={players}
        colorSwapPairing={colorSwapPairing}
        colorSwapWouldRelock={colorSwapWouldRelock}
        editor={editor}
        lifecycle={lifecycle}
        colorSwap={colorSwap}
      />
    </div>
  );
}
