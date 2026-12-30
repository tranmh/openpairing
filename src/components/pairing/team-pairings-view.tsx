"use client";

import { useState, useCallback, useEffect } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { isSystem } from "@/lib/tournament-types";
import type { RoundSummary, TeamRoundData } from "./pairing-types";
import {
  generateManualRound,
  patchBoardPlayers,
  patchBoardResults,
  patchTeamPairings,
} from "./round-api";
import { isEmptyTeamPairingsDiff, teamPairingsDiff, teamRoundToEditor } from "./match-editor-logic";
import { loadTeamParticipants } from "./match-editor-api";
import { MatchListEditor } from "./match-list-editor";
import { useMatchEditor } from "./use-match-editor";
import {
  blockOf,
  manualRoundAllowed,
  readinessAllowsAttempt,
  workaroundDispatcher,
  workaroundNumber,
  workaroundString,
  type WorkaroundPayload,
} from "@/components/blocks/blocks-logic";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { useReadiness } from "@/components/blocks/use-readiness";
import {
  deletedWholeSchedule,
  readinessKey,
  unratedWarningFromWorkaround,
  withRoundStatus,
} from "./round-logic";
import { GenerationDialogs } from "./generation-dialogs";
import { RoundDialogs } from "./round-dialogs";
import { Chess960Banner } from "./chess960-banner";
import { useRoundPreview } from "./use-round-preview";
import { boardResultCell } from "./result-entry";
import { useRoundData, type RoundDataAdapter } from "./use-round-data";
import { useGenerationFlow } from "./use-generation-flow";
import { useRoundLifecycle } from "./use-round-lifecycle";
import { applyBoardSwap, boardSwapUpdates } from "./team-result-logic";
import { TeamMatchCard } from "./team-match-card";
import { QuickResults } from "./quick-results";
import { TeamRoundTabs } from "./team-round-tabs";
import { TeamRoundToolbar } from "./team-round-toolbar";
import { MatchFactsDialog, type FactsDialogMatch } from "@/components/league/match-facts/match-facts-dialog";
import { PostponementDialog } from "@/components/league/match-facts/postponement-dialog";
import { isOpenMatchOf, postponedOpenMatches } from "@/components/league/match-facts/match-facts-logic";
import { useMatchFacts } from "@/components/league/match-facts/use-match-facts";
import { LineupDialog } from "@/components/league/lineups/lineup-dialog";
import { MatchReportDialog } from "@/components/league/captain/match-report-dialog";
import { countsPlayedMatches } from "@/lib/league/played-matches";

// --- Types ---

interface TeamPairingsViewProps {
  tournamentId: string;
  tournamentType: string;
  totalRounds: number;
  initialRounds: RoundSummary[];
  sortingDisplay: string;
  scheduleMap?: Record<number, string>;
  /** Chess960 config; null/undefined when the tournament is classical. */
  chess960?: { mode: "TOURNAMENT" | "ROUND" | "GAME"; tournamentSp: number | null } | null;
  /**
   * Foreign ARBITER viewing someone else's tournament: hide every mutating
   * affordance (result entry, player swaps, generate/delete round, position
   * overrides). Defaults to false so any caller that omits it keeps full
   * controls.
   */
  readOnly?: boolean;
  /** Config permission (OWNER/FULL): may pick another sort criterion in the pre-R1 dialog. */
  canChangeSortCriterion?: boolean;
  /**
   * Team leagues (Phase 3): postponement requests are an online feature; in
   * the offline profile the arbiter sets the new date directly (the
   * "Postponement" button is hidden). Defaults to true.
   */
  postponementRequests?: boolean;
  /**
   * Team leagues (Phase 3 review finding 12): the tournament is a division of a
   * league season. Only then are the match facts read (one fixtures request)
   * and shown on the cards; any other team tournament looks and loads exactly
   * as before. Defaults to false.
   */
  leagueDivision?: boolean;
  /**
   * Team leagues, Phase 4: a division in league mode (`isLineupDivision`):
   * each match card offers its lineups, from which its boards are built.
   * Defaults to false (nothing changes for any other team tournament).
   */
  leagueLineups?: boolean;
  /**
   * Config permission (OWNER/FULL): may reopen a COMPLETED round to correct a
   * result (and then delete it from the latest down). Mirrors PairingsView;
   * defaults to false so a caller that omits it stays locked down.
   */
  canReopenRound?: boolean;
  /**
   * Multi-stage pipelines: the close-stage CTA that REPLACES the round-generation
   * button while the ACTIVE stage is finished and still owes a transition
   * (docs/plans/multi-stage-pipeline.md §Transition flow). Undefined for every
   * single-stage tournament, so the classic DOM is unchanged.
   */
  stageAction?: React.ReactNode;
  /**
   * `roundNumber → label` for the round tabs, supplied only by a MULTI-STAGE
   * pipeline (src/lib/stages/round-label.ts). Undefined for every classic
   * tournament, which keeps the tab's original `R{n}` markup.
   */
  roundLabels?: Record<number, string>;
  /**
   * MULTI-STAGE: the tab on show is NOT the stage rounds are generated into, so
   * this view is a read surface and the generate button must not render at all
   * (`stageAction ?? <Button>` would otherwise fall through on every foreign tab
   * and pair a round into the ACTIVE stage). Undefined/false elsewhere.
   */
  generationSuppressed?: boolean;
  /**
   * Planned rounds of the stage on show — the budget a stage-scoped round list is
   * measured against, instead of the pipeline-wide `totalRounds`.
   */
  stageRoundBudget?: number;
  /**
   * The team round robin's `rrMode`: "manual" adds rounds one at a time
   * (a converted tournament, a round robin paired by hand) instead of the
   * whole schedule at once.
   */
  rrMode?: string;
  /** A test copy (Phase 6): "Fill with random results" for the round on show. */
  isTestCopy?: boolean;
  /**
   * KNOCKOUT_TEAM: the round the host KnockoutView shows (its tabs, its
   * "enter results" way out). A change shows that round here; the arbiter's
   * own tab choice stays until the host's round changes again.
   */
  steerRoundNumber?: number | null;
  /**
   * The system in effect for what is shown: the stage's pairing system on a
   * multi-stage tab (a SWISS_TEAM converted after rounds shows its appended
   * KNOCKOUT_TEAM stage here), else the tournament type (the default). Every
   * system decision of this view — generation, its ways out, the round-1
   * lottery — keys on it, as the server keys on the stage's system.
   */
  pairingSystem?: string | null;
}

/** TeamPairingsView's rounds: boards of team matches and `teamScoresBefore`. */
const TEAM_ROUND_ADAPTER: RoundDataAdapter<TeamRoundData> = {
  resultCell: boardResultCell<TeamRoundData>(),
  scoresOf: (d) => d.teamScoresBefore,
};

export function TeamPairingsView({
  tournamentId,
  tournamentType,
  totalRounds,
  initialRounds,
  sortingDisplay,
  scheduleMap,
  chess960 = null,
  readOnly = false,
  canChangeSortCriterion = false,
  postponementRequests = true,
  leagueDivision = false,
  leagueLineups = false,
  canReopenRound = false,
  stageAction,
  roundLabels,
  generationSuppressed = false,
  stageRoundBudget,
  rrMode = "standard",
  isTestCopy = false,
  steerRoundNumber = null,
  pairingSystem = null,
}: TeamPairingsViewProps) {
  // The system in effect for the rounds on show (the stage's, else the type).
  const system = pairingSystem ?? tournamentType;
  const t = useTranslations("pairing");
  const router = useRouter();
  const tc = useTranslations("common");

  // The round list, the round on show, its cache and the match points each
  // team takes into a round (use-round-data.ts). The list follows the page's
  // `initialRounds` (re-fetched after router.refresh()).
  const round = useRoundData<TeamRoundData>(tournamentId, initialRounds, {
    adapter: TEAM_ROUND_ADAPTER,
    followInitialRounds: true,
  });
  const {
    rounds,
    setRounds,
    selectedRound,
    selectRound,
    roundData,
    setRoundData,
    loading,
    roundCache,
    isShownRound,
    claimRound,
    refreshRound,
    invalidateScoresAfter,
    enterResult,
    currentScores: currentTeamScores,
  } = round;
  // A team round robin whose whole schedule is generated (and reset) at
  // once. In manual mode rounds come one at a time, like Swiss.
  const isRrTeam = isSystem(system, "RR_TEAM") && rrMode !== "manual";
  // KNOCKOUT_TEAM embeds this view for result entry; KnockoutView generates
  // its rounds (this view shows no generate button) and makes its rounds by
  // hand.
  const isKoTeam = isSystem(system, "KNOCKOUT_TEAM");

  // The host's round on show (KnockoutView): followed when it changes.
  useEffect(() => {
    if (steerRoundNumber !== null && steerRoundNumber !== selectedRound) selectRound(steerRoundNumber);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of the host's round moves the selection
  }, [steerRoundNumber]);

  // Team leagues, Phase 3: each match's date, venue and postponed marker —
  // only for a division of a league season (review finding 12: no request,
  // no line elsewhere).
  const matchFacts = useMatchFacts(tournamentId, { enabled: leagueDivision });
  const [factsMatch, setFactsMatch] = useState<FactsDialogMatch | null>(null);
  const [postponeMatch, setPostponeMatch] = useState<{ id: string; home: string; away: string | null } | null>(null);
  const [lineupMatch, setLineupMatch] = useState<{ id: string; home: string; away: string | null } | null>(null);
  const [reportMatch, setReportMatch] = useState<{ id: string; home: string; away: string | null } | null>(null);
  const postponedOpen = roundData ? postponedOpenMatches(roundData.teamPairings, matchFacts.facts, roundData.status) : [];
  // The note's wording follows the table rule (`countsPlayedMatches`): a team
  // round robin of a league season goes on; any other system waits for the match.
  const postponedNoteKey = countsPlayedMatches(system, leagueDivision ? { kind: "LEAGUE_SEASON" } : null)
    ? "postponedOpenRr"
    : "postponedOpenSwiss";

  const blocked = useBlockedAction();
  // The pre-R1 sort warning, the round-1 lottery (Swiss team), any other
  // explained block, then the error toast (use-generation-flow.ts).
  const flow = useGenerationFlow<TeamRoundData | RoundSummary[]>({
    tournamentId,
    // Sort the team list (board order is NOT auto-fixed — DSB: a binding
    // registration).
    isTeam: true,
    rounds,
    // Swiss-team round 1 blocked by unrated teams: offer the lottery instead
    // of a dead-end toast. The server offers it to a Swiss system only (a
    // team round robin, also in the manual mode, and a team knockout never).
    unratedLottery: isSystem(system, "SWISS_TEAM"),
    blocked,
    // Whatever went wrong, a round made by hand is offered (Phase 2;
    // KNOCKOUT_TEAM makes it in the bracket view).
    pairManually: isKoTeam ? undefined : () => void handleCreateManualRound(),
    onSuccess: (data, opts) => {
      // RR_TEAM answers an array of round summaries, SWISS_TEAM one round.
      if (isRrTeam && Array.isArray(data)) {
        // RR_TEAM returns all rounds at once
        const newRounds: RoundSummary[] = data.map((r: RoundSummary) => ({
          id: r.id,
          roundNumber: r.roundNumber,
          status: r.status,
        }));
        setRounds(newRounds);
        const lastRound = newRounds[newRounds.length - 1];
        selectRound(lastRound.roundNumber);
      } else {
        // SWISS_TEAM (and RR_TEAM made round by round) returns a single
        // round; KNOCKOUT_TEAM does not generate here.
        const teamRound = data as TeamRoundData;
        const newRound: RoundSummary = {
          id: teamRound.id,
          roundNumber: teamRound.roundNumber,
          status: teamRound.status,
        };
        setRounds((prev) => [...prev, newRound]);
        // Generation moves the selection to the new round (cached, so it
        // is shown without a GET; a load still in flight is superseded).
        selectRound(teamRound.roundNumber, teamRound);
        if (opts.unratedLottery) {
          toast.success(t("unratedLotteryApplied"));
        }
      }
    },
    onError: (err, pairManually) => toast.error(err.error || t("failedGenerateRound"), { action: pairManually }),
    // A thrown request (network failure, or a non-JSON error page such as
    // a proxy 502/504 — the error body is read strictly) must not be silent.
    onThrow: () => toast.error(t("failedGenerateRound")),
    onSortError: (message) => toast.error(message || t("failedGenerateRound")),
  });
  // "Preview next round" (Phase 5): the same generation, committed from the dialog.
  const preview = useRoundPreview({ tournamentId, generate: (opts) => flow.generate(opts) });

  const handleBoardResultChange = useCallback(
    async (boardPairingId: string, result: string) => {
      if (!roundData) return;
      // The round whose boards were clicked: the one on show, not the
      // selection (a re-sync may have moved it before its load answered).
      const roundNumber = roundData.roundNumber;

      try {
        // Optimistic update, PATCH, then the answer (cache, view while the
        // round is on show, status tab) or the rollback of this board only;
        // overlapping entries end on the server state (result-entry.ts).
        const res = await enterResult({
          roundNumber,
          cellId: boardPairingId,
          result,
          view: roundData,
          request: () => patchBoardResults<TeamRoundData>(tournamentId, roundNumber, boardPairingId, result),
        });
        if (res.ok) {
          // A result here changes the match points every later round starts on.
          invalidateScoresAfter(roundNumber);
        } else {
          // A change that flips a knockout match a later round was paired
          // from (KO_RESULT_LATER_ROUND): explained, with its ways out (F-A9).
          const block = res.status === 409 ? blockOf(res.body) : null;
          if (block) blocked.present({ block, sent: [], retry: async () => {} });
          else toast.error(res.body.error || t("failedSaveResult"));
        }
      } catch {
        // Rolled back (result-entry.ts); no toast, as before.
      }
    },
    // `blocked.present` only sets state; the hook object is new each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roundData, tournamentId, t]
  );

  const handlePlayerSwap = useCallback(
    async (
      boardPairingId: string,
      side: "white" | "black",
      newPlayerId: string,
      teamPairingId: string
    ) => {
      if (!roundData) return;
      // The round whose boards were clicked (see handleBoardResultChange).
      const roundNumber = roundData.roundNumber;

      const tp = roundData.teamPairings.find((t) => t.id === teamPairingId);
      if (!tp) return;

      const bp = tp.boardPairings.find((b) => b.id === boardPairingId);
      if (!bp) return;

      const updates = boardSwapUpdates(tp, bp, side, newPlayerId);

      // Optimistic update
      const previousData = roundData;
      setRoundData((prev) => {
        if (!prev) return prev;
        return applyBoardSwap(prev, teamPairingId, updates);
      });

      try {
        const res = await patchBoardPlayers<TeamRoundData>(tournamentId, roundNumber, updates);
        if (res.ok) {
          // Shown only while its round is still on show (round-loader.ts).
          const updated = res.data;
          roundCache.current.set(roundNumber, updated);
          if (claimRound(roundNumber)) setRoundData(updated);
        } else {
          if (isShownRound(roundNumber)) setRoundData(previousData);
          // Restored, and said why: a board with a result is the explained
          // LINEUP_AFTER_RESULT block (its way out: enter the round's results).
          const block = res.status === 409 ? blockOf(res.body) : null;
          if (block) {
            blocked.present({ block, sent: [], retry: async () => {} });
          } else {
            toast.error(res.error || tc("actionFailed"));
          }
        }
      } catch {
        if (isShownRound(roundNumber)) setRoundData(previousData);
      }
    },
    // `blocked.present` only sets state; the hook object is new each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roundData, tournamentId, tc]
  );

  // Stage-scoped round list → stage-scoped budget (see `stageRoundBudget`).
  const roundBudget = stageRoundBudget ?? totalRounds;

  // Why-blocked panel and stuck-round recovery (docs/plans/arbiter-flexibility.md).
  // Reloaded whenever a round appears, disappears or changes status; not on a
  // foreign stage tab (never generates) nor in the knockout team's embedded
  // view (KnockoutView shows the panel).
  const { readiness, reload: reloadReadiness } = useReadiness(
    tournamentId,
    readinessKey(rounds),
    !generationSuppressed && !isKoTeam,
  );
  // Reopen a COMPLETED round to correct a result (a completed round must be
  // reopened before it can be deleted), delete the round on show (the whole
  // schedule of a team round robin), delete a later round (the knockout
  // team's way out) and force-complete a stuck round (use-round-lifecycle.ts).
  const lifecycle = useRoundLifecycle<TeamRoundData>({
    tournamentId,
    rounds,
    reopenTarget: roundData?.status === "COMPLETED" ? roundData.roundNumber : null,
    deleteTarget: selectedRound || null,
    blocked,
    reloadReadiness,
    // The toolbar's dialog asks before a deletion; deleting a team round-robin
    // schedule that holds results is an explained block
    // (DELETE_SCHEDULE_WITH_RESULTS) the BlockedActionDialog asks about.
    deletion: { confirm: false, throughBlocks: true, fideBreakGlass: false, busy: false },
    onReopened: (data, roundNumber) => {
      setRounds((prev) => withRoundStatus(prev, { roundNumber, status: data.status }));
      roundCache.current.delete(roundNumber);
      void refreshRound(roundNumber);
    },
    onDeleted: (deleted, scope, source) => {
      if (source === "shown") {
        // The answer's `scope` says whether one round or the schedule went.
        round.removeDeletedRound(deleted, deletedWholeSchedule(scope, isRrTeam));
        return;
      }
      round.removeDeletedRound(deleted, false);
      // The knockout view around this one reads its rounds from the page.
      router.refresh();
    },
    onForceCompleted: (roundNumber) => {
      setRounds((prev) => withRoundStatus(prev, { roundNumber, status: "COMPLETED" }));
      roundCache.current.delete(roundNumber);
      if (selectedRound === roundNumber) void refreshRound(roundNumber);
    },
  });

  // ─── Rounds made by hand and the team pairing editor ─────────────────
  // (docs/plans/arbiter-flexibility.md, Phase 2). KNOCKOUT_TEAM creates its
  // round in KnockoutView; the editor works in every team round.
  const editor = useMatchEditor(() => loadTeamParticipants(tournamentId));
  const [creatingManual, setCreatingManual] = useState(false);

  async function handleCreateManualRound() {
    setCreatingManual(true);
    try {
      await blocked.run(
        (acknowledge) => generateManualRound<TeamRoundData>(tournamentId, undefined, { acknowledge }),
        {
          onSuccess: (data) => {
            setRounds((prev) => [...prev, { id: data.id, roundNumber: data.roundNumber, status: data.status }]);
            selectRound(data.roundNumber, data);
            reloadReadiness();
            toast.success(t("manualRound.created", { roundNumber: data.roundNumber }));
            void editor.start(data.roundNumber, teamRoundToEditor(data.teamPairings ?? []));
          },
          onError: (res) => toast.error(res.error || t("manualRound.failed")),
        },
      );
    } catch {
      toast.error(t("manualRound.failed"));
    } finally {
      setCreatingManual(false);
    }
  }

  async function handleSaveTeamEditor() {
    const roundNumber = editor.roundNumber;
    if (roundNumber === null) return;
    const diff = teamPairingsDiff(editor.original, editor.local);
    if (isEmptyTeamPairingsDiff(diff)) {
      editor.close();
      return;
    }
    editor.setSaving(true);
    try {
      await blocked.run(
        (acknowledge) =>
          patchTeamPairings<TeamRoundData & { warnings?: { name: string; missingBoards: number }[] }>(
            tournamentId,
            roundNumber,
            diff,
            acknowledge,
          ),
        {
          onSuccess: (data) => {
            const { warnings, ...round } = data;
            roundCache.current.set(roundNumber, round);
            if (isShownRound(roundNumber)) setRoundData(round);
            editor.close();
            toast.success(t("teamEditor.saved"));
            for (const w of warnings ?? []) {
              toast.warning(t("teamEditor.shortRoster", { team: w.name, boards: w.missingBoards }));
            }
          },
          onError: (res) => toast.error(res.error || t("teamEditor.failed")),
        },
      );
    } catch {
      toast.error(t("teamEditor.failed"));
    } finally {
      editor.setSaving(false);
    }
  }

  // The workaround actions this view performs: a round made by hand (not in
  // the knockout bracket's embedded view, KnockoutView offers it there),
  // Swiss-team the other engine for this one round.
  const workarounds = workaroundDispatcher({
    // Enter the round's results: the match editor closed, the round fetched
    // again (a refused edit of a round finished meanwhile must not re-show
    // the cached PAIRED copy); only a round this view lists (review F2).
    enterResults: (w) => {
      const n = workaroundNumber(w, "roundNumber");
      if (n === null || !rounds.some((r) => r.roundNumber === n)) return;
      editor.close();
      round.reloadRound(n);
    },
    forceCompleteRound: (w) => {
      const n = workaroundNumber(w, "roundNumber");
      if (n !== null) void lifecycle.handleForceComplete(n);
    },
    // KO_RESULT_LATER_ROUND (team knockout): delete the later round first (F-A9).
    ...(isKoTeam
      ? {
          deleteRound: (w: WorkaroundPayload) => {
            const n = workaroundNumber(w, "roundNumber");
            if (n !== null) void lifecycle.handleDeleteLaterRound(n);
          },
        }
      : {}),
    ...(isKoTeam ? {} : { pairManually: () => void handleCreateManualRound() }),
    ...(isSystem(system, "RR_TEAM") || isKoTeam
      ? {}
      : {
          tryOtherEngine: (w: WorkaroundPayload) => {
            const engine = workaroundString(w, "engine");
            if (engine) void flow.generate({ engine });
          },
        }),
    ...(isKoTeam ? {} : { previewAgain: () => preview.previewAgain() }),
    // Another generation created the round first (ROUND_ALREADY_CREATED):
    // the page's rounds are fetched again (the list re-syncs from them).
    reloadRounds: () => router.refresh(),
    // The round-1 draw without ratings does not apply (UNRATED_LOTTERY_NOT_APPLICABLE).
    ...(isKoTeam ? {} : { generateWithoutLottery: () => void flow.generate({}) }),
    // Round 1 without ratings (NO_RATING_FOR_DISPLAY): the lottery dialog (Swiss team only).
    ...(isSystem(system, "SWISS_TEAM")
      ? { drawUnratedLottery: (w: WorkaroundPayload) => flow.setUnratedWarning(unratedWarningFromWorkaround(w)) }
      : {}),
  });

  const canGenerate = isRrTeam
    ? rounds.length === 0
    : rounds.length < roundBudget &&
      (rounds.length === 0 ||
        rounds[rounds.length - 1].status === "COMPLETED");
  // Only a block the arbiter cannot accept keeps the button disabled (the
  // panel explains it); an acknowledgeable one is accepted in the dialog.
  const canAttemptGenerate = canGenerate || readinessAllowsAttempt(readiness);
  // A round made by hand: whenever every block it meets can be accepted.
  const canCreateManual = manualRoundAllowed(readiness, canGenerate);
  const editorOnShow = editor.open && roundData !== null && editor.roundNumber === roundData.roundNumber;

  const canDelete = isRrTeam
    ? rounds.length > 0
    : selectedRound !== null &&
      roundData !== null &&
      roundData.status !== "COMPLETED";


  return (
    <div className="space-y-4">
      <GenerationDialogs
        sortWarning={flow.sortWarning}
        setSortWarning={flow.setSortWarning}
        canChangeSortCriterion={canChangeSortCriterion}
        handleSortAndContinue={flow.handleSortAndContinue}
        handleContinueAnyway={flow.handleContinueAnyway}
        sortWorking={flow.sortWorking}
        unratedWarning={flow.unratedWarning}
        setUnratedWarning={flow.setUnratedWarning}
        kind="teams"
        handleUnratedLotteryConfirm={flow.handleUnratedLotteryConfirm}
        generating={flow.generating}
      />
      {/* KNOCKOUT_TEAM embeds this view for result entry: no preview, and
          KnockoutView shows the readiness panel. */}
      <RoundDialogs
        blocked={blocked}
        workarounds={workarounds}
        preview={isKoTeam ? null : preview}
        sortingDisplay={sortingDisplay}
        readiness={readiness}
        showReadiness={!generationSuppressed && !isKoTeam}
        readOnly={readOnly}
      />
      {/* Toolbar — mutating controls only, hidden for read-only viewers */}
      <TeamRoundToolbar
        tournamentId={tournamentId}
        readOnly={readOnly}
        stageAction={stageAction}
        generationSuppressed={generationSuppressed}
        isRrTeam={isRrTeam}
        isKoTeam={isKoTeam}
        isTestCopy={isTestCopy}
        canReopenRound={canReopenRound}
        canAttemptGenerate={canAttemptGenerate}
        canCreateManual={canCreateManual}
        canDelete={canDelete}
        creatingManual={creatingManual}
        editorOnShow={editorOnShow}
        selectedRound={selectedRound}
        roundData={roundData}
        round={round}
        reloadReadiness={reloadReadiness}
        flow={flow}
        preview={preview}
        handleCreateManualRound={handleCreateManualRound}
        editor={editor}
        lifecycle={lifecycle}
      />

      {/* Round tabs */}
      <TeamRoundTabs
        rounds={rounds}
        selectedRound={selectedRound}
        selectRound={selectRound}
        roundLabels={roundLabels}
        scheduleMap={scheduleMap}
      />

      {/* Loading */}
      {loading && <p className="text-muted-foreground">{tc("loading")}</p>}

      {/* Empty state */}
      {!loading && rounds.length === 0 && (
        <p className="text-muted-foreground">
          {isRrTeam ? t("noRoundsYetRr") : t("noRoundsYetSwiss")}
        </p>
      )}

      {/* Chess960 starting position */}
      <Chess960Banner
        tournamentId={tournamentId}
        chess960={chess960}
        round={loading ? null : roundData}
        readOnly={readOnly}
        onUpdated={(n) => void refreshRound(n)}
        redrawAll="tailwind"
      />

      {/* Team pairing editor (a PAIRED round, or one under way) */}
      {!loading && editorOnShow && !readOnly && (
        <MatchListEditor
          kind="team"
          participants={editor.participants}
          matches={editor.local}
          onChange={editor.setLocal}
          saving={editor.saving}
          onSave={() => void handleSaveTeamEditor()}
          onCancel={editor.close}
          knockout={isKoTeam}
          notice={
            leagueDivision
              ? leagueLineups
                ? `${t("teamEditor.leagueFactsNote")} ${t("teamEditor.leagueLineupsNote")}`
                : t("teamEditor.leagueFactsNote")
              : undefined
          }
        />
      )}

      {/* A postponed match keeps its round open (team leagues, Phase 3). */}
      {!loading && roundData && postponedOpen.length > 0 && (
        <p className="rounded border border-amber-600 px-3 py-2 text-sm" role="status" data-testid="round-postponed-note">
          {t(postponedNoteKey, { count: postponedOpen.length })}
        </p>
      )}

      {/* Team pairings */}
      {!loading && roundData && !(editorOnShow && !readOnly) && (
        <QuickResults enabled={!readOnly && roundData.status !== "COMPLETED" && roundData.teamPairings.some((tp) => tp.boardPairings.length > 0)}>
        <div className="space-y-4">
          {roundData.teamPairings.map((tp, idx) => (
            <TeamMatchCard
              key={tp.id}
              tp={tp}
              idx={idx}
              roundData={roundData}
              tournamentId={tournamentId}
              chess960={chess960}
              readOnly={readOnly}
              sortingDisplay={sortingDisplay}
              currentTeamScores={currentTeamScores}
              handlePlayerSwap={handlePlayerSwap}
              handleBoardResultChange={handleBoardResultChange}
              refreshRound={refreshRound}
              facts={leagueDivision ? (matchFacts.facts.get(tp.id) ?? null) : null}
              onEditFacts={() =>
                setFactsMatch({
                  id: tp.id,
                  home: tp.homeTeam.name,
                  away: tp.awayTeam?.name ?? null,
                  facts: matchFacts.facts.get(tp.id) ?? null,
                  decided: !isOpenMatchOf(tp, roundData.status),
                })
              }
              onPostpone={
                postponementRequests && isOpenMatchOf(tp, roundData.status)
                  ? () => setPostponeMatch({ id: tp.id, home: tp.homeTeam.name, away: tp.awayTeam?.name ?? null })
                  : undefined
              }
              onLineups={
                // A knockout tiebreak sub-round is seated from its head match's
                // two lineups (review finding m3): no lineups of its own.
                leagueLineups && !roundData.koTiebreakStage
                  ? () => setLineupMatch({ id: tp.id, home: tp.homeTeam.name, away: tp.awayTeam?.name ?? null })
                  : undefined
              }
              onReport={
                leagueLineups && !roundData.koTiebreakStage
                  ? () => setReportMatch({ id: tp.id, home: tp.homeTeam.name, away: tp.awayTeam?.name ?? null })
                  : undefined
              }
              leagueLineups={leagueLineups}
            />
          ))}
        </div>
        </QuickResults>
      )}

      <MatchFactsDialog
        tournamentId={tournamentId}
        match={factsMatch}
        venues={matchFacts.venues}
        onClose={() => setFactsMatch(null)}
        onSaved={matchFacts.reload}
      />
      <PostponementDialog
        tournamentId={tournamentId}
        match={postponeMatch}
        onClose={() => setPostponeMatch(null)}
        onChanged={matchFacts.reload}
      />
      {leagueLineups && (
        <>
        <MatchReportDialog
          tournamentId={tournamentId}
          match={reportMatch}
          readOnly={readOnly}
          onClose={() => setReportMatch(null)}
          onSaved={() => {
            if (roundData) void refreshRound(roundData.roundNumber);
          }}
        />
        <LineupDialog
          tournamentId={tournamentId}
          match={lineupMatch}
          readOnly={readOnly}
          onClose={() => setLineupMatch(null)}
          onSaved={() => {
            if (roundData) void refreshRound(roundData.roundNumber);
          }}
        />
        </>
      )}
    </div>
  );
}
