"use client";

import { cloneElement, isValidElement, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { resolveKoTotalRounds } from "@/lib/knockout";
import { SortWarningDialog } from "@/components/pairing/sort-warning-dialog";
import {
  TiedMatchResolver,
  type TiedMatchInfo,
} from "@/components/pairing/tied-match-resolver";
import {
  generateManualRound,
  patchPairings,
  patchResult,
  resolveTiedMatch,
} from "./round-api";
import { koPairingsBody, koRoundToEditor } from "./match-editor-logic";
import { loadPlayerParticipants } from "./match-editor-api";
import { MatchListEditor } from "./match-list-editor";
import { useMatchEditor } from "./use-match-editor";
import { useRoundLifecycle } from "./use-round-lifecycle";
import { useGenerationFlow } from "./use-generation-flow";
import {
  countRoundOneSlots,
  hydrateTiedMatches,
  type KoPairingData,
  type KoRoundInfo,
  type KoRoundPairings,
} from "./ko-bracket-logic";
import { KoBracketPanel } from "./ko-bracket-panel";
import { KoRoundToolbar, KoSidePicker, KoViewTabs } from "./ko-round-toolbar";
import { KoListTable } from "./ko-list-table";
import { RoundDialogs } from "./round-dialogs";
import { FideModeBreakGlassDialog } from "@/components/tournament/fide-mode-break-glass-dialog";
import { Chess960Banner } from "./chess960-banner";
import { useRoundPreview } from "./use-round-preview";
import {
  blockOf,
  manualRoundAllowed,
  readinessAllowsAttempt,
  workaroundDispatcher,
  workaroundNumber,
} from "@/components/blocks/blocks-logic";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { useReadiness } from "@/components/blocks/use-readiness";
import {
  beginKoResultEntry,
  readinessKey,
  rollbackKnockoutResult,
  settleKoResultEntry,
  type KoResultLedger,
} from "./round-logic";

/** Success body of the rounds POST for a knockout bracket. */
interface KoGenerateResult {
  message?: string;
  tiebreakRoundCreated?: boolean;
  stage?: string;
  gamesPerMatch?: number;
}

interface KnockoutViewProps {
  tournamentId: string;
  initialRounds: KoRoundInfo[];
  initialPairings: KoRoundPairings[];
  isTeam?: boolean;
  /** `tournament.koTotalRounds` — authoritative once R1 has been generated. */
  persistedKoTotalRounds?: number | null;
  /** Active player or team count, used pre-R1 only. */
  activeEntrantCount?: number;
  /** `tournament.koGamesPerMatch` — drives match-decided detection and the "Game X/N" label in list view. */
  koGamesPerMatch?: number;
  /**
   * KNOCKOUT_TEAM: the embedded team result entry (TeamPairingsView). It is
   * handed `steerRoundNumber` = the round selected here.
   */
  teamResultEntry?: React.ReactNode;
  /** Chess960 config; null/undefined when the tournament is classical. */
  chess960?: { mode: "TOURNAMENT" | "ROUND" | "GAME"; tournamentSp: number | null } | null;
  /**
   * Foreign ARBITER viewing someone else's tournament: hide every mutating
   * affordance (result entry, generate round, position overrides). The caller
   * is responsible for threading the same flag into `teamResultEntry`.
   * Defaults to false so any caller that omits it keeps full controls.
   */
  readOnly?: boolean;
  /** Config permission (OWNER/FULL): may pick another sort criterion in the pre-R1 dialog. */
  canChangeSortCriterion?: boolean;
  /**
   * Config permission (OWNER/FULL): may reopen a COMPLETED round to correct a
   * result (then delete it). Mirrors PairingsView; defaults to false.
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
   * MULTI-STAGE: the bracket tab on show is NOT the stage rounds are generated
   * into, so it is a read surface. `stageAction ?? (canGenerateNext && …)` would
   * otherwise fall through to "generate first round" on a foreign tab and start
   * a bracket the arbiter is only reading. Undefined/false elsewhere.
   */
  generationSuppressed?: boolean;
  /**
   * `koBracketFormat === "DOUBLE_ELIMINATION"`: a round made by hand asks
   * which bracket side it belongs to (docs/plans/arbiter-flexibility.md, Phase 2).
   */
  doubleElimination?: boolean;
  /**
   * A test copy (Phase 6): "Fill with random results" for the round on show.
   * Teams: the embedded team view carries the button (it shows the boards).
   */
  isTestCopy?: boolean;
}

export function KnockoutView({
  tournamentId,
  initialRounds,
  initialPairings,
  isTeam = false,
  persistedKoTotalRounds = null,
  activeEntrantCount = 0,
  koGamesPerMatch = 1,
  teamResultEntry,
  chess960 = null,
  readOnly = false,
  canChangeSortCriterion = false,
  canReopenRound = false,
  stageAction,
  generationSuppressed = false,
  doubleElimination = false,
  isTestCopy = false,
}: KnockoutViewProps) {
  const t = useTranslations("pairing");
  const tk = useTranslations("knockout");
  const tf = useTranslations("fideMode");
  const router = useRouter();
  // Rounds are never edited locally, so they're read straight from the prop
  // (always fresh after router.refresh()).
  const rounds = initialRounds;
  const [allPairings, setAllPairings] = useState(initialPairings);
  const [selectedRoundId, setSelectedRoundId] = useState<string | null>(
    initialRounds.length > 0 ? initialRounds[initialRounds.length - 1].id : null
  );
  const [view, setView] = useState<"bracket" | "list">("bracket");
  const [tiedMatchesPrompt, setTiedMatchesPrompt] = useState<{
    roundNumber: number;
    matches: TiedMatchInfo[];
  } | null>(null);

  // Re-sync local (optimistically edited) pairings when the server props
  // change after router.refresh(). Adjusting state during render is React's
  // documented replacement for a prop-mirroring effect.
  const [prevInitialPairings, setPrevInitialPairings] = useState(initialPairings);
  if (initialPairings !== prevInitialPairings) {
    setPrevInitialPairings(initialPairings);
    setAllPairings(initialPairings);
  }

  // Selection survives a refresh as long as the round still exists; if it
  // disappeared (or nothing was selected yet), jump to the newest round so
  // the bracket reflects the freshly-generated state.
  const [prevInitialRounds, setPrevInitialRounds] = useState(initialRounds);
  if (initialRounds !== prevInitialRounds) {
    setPrevInitialRounds(initialRounds);
    if (initialRounds.length === 0) {
      setSelectedRoundId(null);
    } else if (!initialRounds.some((r) => r.id === selectedRoundId)) {
      setSelectedRoundId(initialRounds[initialRounds.length - 1].id);
    }
  }

  // Build a map of roundId → pairings for quick lookup
  const pairingsMap = new Map<string, KoPairingData[]>();
  for (const rp of allPairings) {
    pairingsMap.set(rp.roundId, rp.pairings);
  }

  // Result entries in flight per game (round-logic.ts, beginKoResultEntry):
  // the value a failed entry rolls back to is the server's, even when
  // several entries of one game overlap.
  const resultLedger = useRef<KoResultLedger>(new Map());

  async function handleResultChange(pairingId: string, result: string) {
    const selectedRound = rounds.find((r) => r.id === selectedRoundId);
    if (!selectedRound) return;

    // Optimistic update. A failure rolls back only this game
    // (rollbackKnockoutResult): an overlapping PATCH on another game keeps
    // its optimistic value until the next router.refresh(). The value it
    // rolls back to is the one the server has (the ledger), not an
    // overlapping entry's optimistic value.
    // (An unknown game rolls back to `result` itself: a no-op.)
    const shownResult =
      pairingsMap.get(selectedRound.id)?.find((p) => p.id === pairingId)?.result ?? result;
    beginKoResultEntry(resultLedger.current, pairingId, shownResult);
    setAllPairings((prev) =>
      prev.map((rp) =>
        rp.roundId === selectedRoundId
          ? { ...rp, pairings: rp.pairings.map((p) => p.id === pairingId ? { ...p, result } : p) }
          : rp
      )
    );

    try {
      const res = await patchResult(
        tournamentId,
        selectedRound.roundNumber,
        pairingId,
        result,
        { parse: "none" },
      );

      if (!res.ok) {
        const previousResult = settleKoResultEntry(resultLedger.current, pairingId, null);
        setAllPairings((prev) => rollbackKnockoutResult(prev, selectedRound.id, pairingId, result, previousResult));
        const data = res.body;
        // A change that flips a match a later round was paired from
        // (KO_RESULT_LATER_ROUND): explained, with its ways out (F-A9).
        const block = res.status === 409 ? blockOf(data) : null;
        if (block) {
          blocked.present({ block, sent: [], retry: async () => {} });
          return;
        }
        toast.error(data.error || t("failedSaveResult"));
        return;
      }
      settleKoResultEntry(resultLedger.current, pairingId, result);
    } catch {
      const previousResult = settleKoResultEntry(resultLedger.current, pairingId, null);
      setAllPairings((prev) => rollbackKnockoutResult(prev, selectedRound.id, pairingId, result, previousResult));
      toast.error(t("failedSaveResult"));
      return;
    }

    // Refresh to get updated round status
    router.refresh();
  }

  const blocked = useBlockedAction();
  // The generation flow (use-generation-flow.ts): the sort warning, the tied
  // matches (below), any other explained block, the error with "pair manually".
  const flow = useGenerationFlow<KoGenerateResult>({
    tournamentId,
    isTeam,
    rounds,
    unratedLottery: false,
    blocked,
    pairManually: readOnly ? undefined : () => handleManualClick(),
    onRefusal: (status, data) => {
      // Tied matches need manual resolution (MANUAL policy or chain
      // exhausted). The API surfaces the slot/player ids; we hydrate
      // names from the round's pairings before opening the dialog.
      if (
        (status === 409 || status === 400) &&
        Array.isArray(data.tiedMatches) &&
        typeof data.roundNumber === "number"
      ) {
        const round = rounds.find((r) => r.roundNumber === data.roundNumber);
        const roundPairings = round
          ? (pairingsMap.get(round.id) ?? [])
          : [];
        const hydrated = hydrateTiedMatches(data.tiedMatches, roundPairings);
        setTiedMatchesPrompt({
          roundNumber: data.roundNumber,
          matches: hydrated,
        });
        return true;
      }
      return false;
    },
    onSuccess: (data) => {
      if (data.message === "Tournament completed") {
        toast.success(t("tournamentCompleted"));
        router.refresh();
        return;
      }
      // A tiebreak sub-round was created (FIDE_FULL / BLITZ_ARMAGEDDON /
      // ARMAGEDDON policies). Surface the stage in the toast so the user
      // knows what just happened.
      if (data.tiebreakRoundCreated) {
        const stage = data.stage as "RAPID" | "BLITZ" | "ARMAGEDDON";
        const games = data.gamesPerMatch as number;
        // A team bracket plays team matches (every board; Armageddon on board 1).
        if (isTeam && stage === "RAPID") {
          toast.success(tk("tiebreakRoundGenerated.teamRapid", { games }));
        } else if (isTeam && stage === "BLITZ") {
          toast.success(tk("tiebreakRoundGenerated.teamBlitz", { games }));
        } else if (isTeam) {
          toast.success(tk("tiebreakRoundGenerated.teamArmageddon"));
        } else if (stage === "RAPID") {
          toast.success(tk("tiebreakRoundGenerated.rapid", { games }));
        } else if (stage === "BLITZ") {
          toast.success(tk("tiebreakRoundGenerated.blitz", { games }));
        } else {
          toast.success(tk("tiebreakRoundGenerated.armageddon"));
        }
        router.refresh();
        return;
      }
      toast.success(t("roundGenerated"));
      router.refresh();
    },
    onError: (data, pairManually) => toast.error(data.error || t("generateFailed"), { action: pairManually }),
    onThrow: () => toast.error(t("generateFailed")),
    // KO seeding follows koSeedingMethod, so the server no longer flags the
    // player / team order for KNOCKOUT / KNOCKOUT_TEAM (only team board order,
    // which has no auto-fix). Kept for a server that still reports it.
    onSortError: (message) => toast.error(message || t("generateFailed")),
  });
  // "Preview next round" (Phase 5): the same generation, committed from the dialog.
  const preview = useRoundPreview({ tournamentId, generate: (opts) => flow.generate(opts) });

  const handleResolveSlot = async (slotNumber: number, winnerId: string) => {
    if (!tiedMatchesPrompt) return;
    const res = await resolveTiedMatch(
      tournamentId,
      tiedMatchesPrompt.roundNumber,
      slotNumber,
      winnerId,
    );
    if (!res.ok) {
      // Another winner for a match a later round was paired from
      // (KO_RESULT_LATER_ROUND): the resolver closes and the block explains
      // it, with "Delete round N" as in the result entry (F-B7).
      const block = res.status === 409 ? blockOf(res.body) : null;
      if (block) {
        setTiedMatchesPrompt(null);
        blocked.present({ block, sent: [], retry: async () => {} });
      } else {
        toast.error(res.body.error || t("generateFailed"));
      }
      throw new Error("resolve-tied-match failed");
    }
  };

  const handleAllResolved = async () => {
    setTiedMatchesPrompt(null);
    await flow.generate();
  };

  // Separate winner bracket rounds from third-place rounds
  const winnerRounds = rounds.filter(
    (r) => !r.koBracketType || r.koBracketType === "WINNER"
  );
  const loserRounds = rounds.filter((r) => r.koBracketType === "LOSER");
  const grandFinalRounds = rounds.filter(
    (r) => r.koBracketType === "GRAND_FINAL" || r.koBracketType === "GRAND_FINAL_RESET"
  );

  // Resolve total winner-bracket rounds via precedence chain so labels
  // (Final / Semi / Quarter / Round of N) are stable across the whole
  // tournament instead of shifting each time a new round is generated.
  // Source 1: tournament.koTotalRounds (persisted when R1 was created).
  // Source 2: derived from R1 pairings — counts unique slots, splitting
  //   into bye slots (only null-blacks) and match slots (any non-null black).
  // Source 3: ceil(log2(activeEntrantCount)) — pre-R1 fallback.
  const r1Pairings = winnerRounds[0]
    ? (pairingsMap.get(winnerRounds[0].id) ?? [])
    : [];
  const r1Slots = countRoundOneSlots(r1Pairings);
  const totalKoRounds = resolveKoTotalRounds({
    persisted: persistedKoTotalRounds,
    roundOnePairingCount: r1Slots.matchSlots,
    roundOneByeCount: r1Slots.byeSlots,
    activePlayerCount: activeEntrantCount,
  });

  // Selected round pairings for list view
  const selectedPairings = selectedRoundId
    ? (pairingsMap.get(selectedRoundId) ?? [])
    : [];
  const selectedRound = selectedRoundId
    ? rounds.find((r) => r.id === selectedRoundId)
    : null;

  // Why-blocked panel and stuck-round recovery (docs/plans/arbiter-flexibility.md).
  const { readiness, reload: reloadReadiness } = useReadiness(tournamentId, readinessKey(rounds), !generationSuppressed);
  // Reopen / delete the round on show, delete a later round (the way out of
  // KO_RESULT_LATER_ROUND) and force-complete a stuck round. Rounds come from
  // the page, so every success refreshes it.
  const lifecycle = useRoundLifecycle({
    tournamentId,
    rounds,
    reopenTarget: selectedRound?.roundNumber ?? null,
    deleteTarget: selectedRound?.roundNumber ?? null,
    blocked,
    reloadReadiness,
    // The browser's confirm() asks first; one plain DELETE; one busy flag
    // disables reopen and delete. A FIDE-mode lock (a knockout stage of a
    // FIDE-mode Swiss, decision 2026-12-13) opens the break-glass dialog.
    deletion: { confirm: true, throughBlocks: false, fideBreakGlass: true, busy: true },
    refreshPage: () => router.refresh(),
  });

  // ─── Rounds made by hand (docs/plans/arbiter-flexibility.md, Phase 2) ──
  // An empty bracket round with the next index of its side (double
  // elimination: the arbiter picks the side), filled in the match editor
  // (players) or in the embedded team view's editor (teams). The editor's
  // order is the bracket order, so advancement reads its winners as usual.
  const editor = useMatchEditor(() => loadPlayerParticipants(tournamentId));
  const [sidePickerOpen, setSidePickerOpen] = useState(false);
  const [creatingManual, setCreatingManual] = useState(false);

  function handleManualClick() {
    if (doubleElimination) setSidePickerOpen(true);
    else void handleCreateManualRound();
  }

  async function handleCreateManualRound(bracket?: "WINNER" | "LOSER") {
    setSidePickerOpen(false);
    setCreatingManual(true);
    try {
      await blocked.run(
        (acknowledge) =>
          generateManualRound<{ id: string; roundNumber: number }>(tournamentId, undefined, { acknowledge, bracket }),
        {
          onSuccess: (data) => {
            toast.success(t("manualRound.created", { roundNumber: data.roundNumber }));
            reloadReadiness();
            setView("list");
            if (!isTeam) void editor.start(data.roundNumber, []);
            router.refresh();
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

  async function handleSaveKoEditor() {
    const roundNumber = editor.roundNumber;
    if (roundNumber === null) return;
    const round = rounds.find((r) => r.roundNumber === roundNumber);
    // The round's rows as loaded: a locked match (a result, a round under way) keeps its rows.
    const originalRows = round ? (pairingsMap.get(round.id) ?? []) : [];
    const body = koPairingsBody(originalRows, editor.local, koGamesPerMatch);
    editor.setSaving(true);
    try {
      await blocked.run(
        (acknowledge) => patchPairings(tournamentId, roundNumber, body, false, undefined, acknowledge),
        {
          onSuccess: () => {
            editor.close();
            toast.success(t("teamEditor.saved"));
            router.refresh();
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

  // The ways out the dialog, the preview and the panel offer (a way out
  // closes the dialog first, round-dialogs.tsx).
  const workarounds = workaroundDispatcher({
    enterResults: (w) => {
      const n = workaroundNumber(w, "roundNumber");
      if (n === null) return;
      const round = rounds.find((r) => r.roundNumber === n);
      if (!round || round.status === "PENDING") return;
      // A refused edit (ROUND_NOT_PAIRED): out of the match editor, the
      // page's rounds fetched again — they may have moved on (review F2).
      if (editor.open) {
        editor.close();
        router.refresh();
      }
      setSelectedRoundId(round.id);
      // Results are entered in the list (teams: the embedded team view), not
      // in the bracket.
      setView("list");
    },
    forceCompleteRound: (w) => {
      const n = workaroundNumber(w, "roundNumber");
      if (n !== null) void lifecycle.handleForceComplete(n);
    },
    // Generating again answers the tied matches, which opens the resolver.
    resolveTiedMatch: () => void flow.generate(),
    pairManually: () => handleManualClick(),
    previewAgain: () => preview.previewAgain(),
    // Another generation created the round first (ROUND_ALREADY_CREATED).
    reloadRounds: () => router.refresh(),
    // KO_RESULT_LATER_ROUND: delete the later round first (F-A9).
    deleteRound: (w) => {
      const n = workaroundNumber(w, "roundNumber");
      if (n !== null) void lifecycle.handleDeleteLaterRound(n);
    },
  });

  // Show generate button when no rounds exist OR last round is completed —
  // or when the server would accept the click after an acknowledgement.
  const lastRound = rounds[rounds.length - 1];
  const canGenerateNext =
    rounds.length === 0 || lastRound?.status === "COMPLETED" || readinessAllowsAttempt(readiness);

  // Reopen / delete the round on show, as in PairingsView. Only the latest
  // round can be deleted (the bracket advances from it), and a completed one
  // must be reopened first.
  const selectedIsLatest = selectedRound != null && lastRound != null && selectedRound.id === lastRound.id;
  const canReopenSelected = !readOnly && canReopenRound && selectedRound?.status === "COMPLETED";
  const canDeleteSelected = !readOnly && selectedIsLatest && selectedRound?.status !== "COMPLETED";
  // A round made by hand: whenever every block it meets can be accepted.
  const canCreateManual = manualRoundAllowed(readiness, canGenerateNext);
  // The match editor works on a PAIRED round of players (teams: the embedded
  // team view), and on a round under way — its matches with a result stay
  // locked (final review of docs/plans/arbiter-flexibility.md, finding 5).
  // Not a tiebreak sub-round: its games belong to the parent match's slot.
  const canEditSelected =
    !readOnly &&
    !isTeam &&
    (selectedRound?.status === "PAIRED" || selectedRound?.status === "IN_PROGRESS") &&
    !selectedRound.koTiebreakStage &&
    !editor.open;

  return (
    <div className="space-y-4">
      <SortWarningDialog
        open={flow.sortWarning !== null}
        onOpenChange={(open) => {
          if (!open) flow.setSortWarning(null);
        }}
        warning={flow.sortWarning}
        canChangeCriterion={canChangeSortCriterion}
        onSelectedCriterionChange={(selectedCriterion) =>
          flow.setSortWarning((w) => (w ? { ...w, selectedCriterion } : w))
        }
        onSortAndContinue={flow.handleSortAndContinue}
        onContinueAnyway={flow.handleContinueAnyway}
        working={flow.sortWorking}
      />
      <TiedMatchResolver
        open={tiedMatchesPrompt !== null}
        onOpenChange={(open) => {
          if (!open) setTiedMatchesPrompt(null);
        }}
        tiedMatches={tiedMatchesPrompt?.matches ?? []}
        onResolve={handleResolveSlot}
        onAllResolved={handleAllResolved}
      />
      <RoundDialogs
        blocked={blocked}
        workarounds={workarounds}
        preview={preview}
        sortingDisplay="NAT_THEN_INT_RATING"
        readiness={readiness}
        showReadiness={!generationSuppressed}
        readOnly={readOnly}
      />
      {/* FIDE-mode break-glass for round deletion (the round on show, or the
          later round of the KO_RESULT_LATER_ROUND way out): confirming
          re-sends that DELETE with breakGlass: true, permanently revoking
          FIDE mode. A bracket round's own wording. */}
      <FideModeBreakGlassDialog
        open={lifecycle.fideDeleteBreakGlassOpen}
        onOpenChange={lifecycle.setFideDeleteBreakGlassOpen}
        actionDescription={tf("blockedBracketRoundDeletion")}
        onConfirm={() => void lifecycle.confirmFideBreakGlass()}
      />
      <KoRoundToolbar
        tournamentId={tournamentId}
        rounds={rounds}
        selectedRoundId={selectedRoundId}
        selectedRound={selectedRound}
        totalKoRounds={totalKoRounds}
        isTeam={isTeam}
        isTestCopy={isTestCopy}
        readOnly={readOnly}
        stageAction={stageAction}
        generationSuppressed={generationSuppressed}
        canGenerateNext={canGenerateNext}
        canReopenSelected={canReopenSelected}
        canDeleteSelected={canDeleteSelected}
        canEditSelected={canEditSelected}
        canCreateManual={canCreateManual}
        creatingManual={creatingManual}
        generating={flow.generating}
        busy={lifecycle.busy}
        onSelectRound={setSelectedRoundId}
        onFilled={() => {
          reloadReadiness();
          router.refresh();
        }}
        onReopenRound={lifecycle.handleReopenRound}
        onDeleteRound={() => lifecycle.handleDeleteRound()}
        onEditMatches={(round) => editor.start(round.roundNumber, koRoundToEditor(selectedPairings))}
        onCreateManual={handleManualClick}
        onPreview={() => preview.openPreview()}
        onGenerate={() => flow.generate()}
      />

      {sidePickerOpen && (
        <KoSidePicker
          onPick={(bracket) => handleCreateManualRound(bracket)}
          onCancel={() => setSidePickerOpen(false)}
        />
      )}

      {editor.open && !isTeam && !readOnly && (
        <MatchListEditor
          kind="player"
          participants={editor.participants}
          matches={editor.local}
          onChange={editor.setLocal}
          saving={editor.saving}
          onSave={() => void handleSaveKoEditor()}
          onCancel={editor.close}
          knockout
        />
      )}

      {/* View-switcher tabs styled as Board Grid tabs */}
      <KoViewTabs view={view} onViewChange={setView} />

      {view === "bracket" && (
        <KoBracketPanel
          winnerRounds={winnerRounds}
          loserRounds={loserRounds}
          grandFinalRounds={grandFinalRounds}
          pairingsMap={pairingsMap}
          totalKoRounds={totalKoRounds}
          koGamesPerMatch={koGamesPerMatch}
        />
      )}

      {/* Chess960 starting position for the selected round (team KO shows
          its banner inside the embedded TeamPairingsView instead) */}
      <Chess960Banner
        tournamentId={tournamentId}
        chess960={chess960}
        round={teamResultEntry ? null : (selectedRound ?? null)}
        readOnly={readOnly}
        onUpdated={() => router.refresh()}
        // GAME mode: "redraw all" of the round on show, as in the other views
        // (decision 2026-12-13); this view's markup is Tailwind.
        redrawAll="tailwind"
      />

      {view === "list" && (
        teamResultEntry ? (
          // The embedded team view shows the round selected here
          // (decision 2026-12-13): "enter results of round N" lands on N.
          isValidElement<{ steerRoundNumber?: number | null }>(teamResultEntry) && typeof teamResultEntry.type !== "string"
            ? cloneElement(teamResultEntry, { steerRoundNumber: selectedRound?.roundNumber ?? null })
            : teamResultEntry
        ) : (
          <KoListTable
            tournamentId={tournamentId}
            rounds={rounds}
            selectedRoundId={selectedRoundId}
            selectedRound={selectedRound}
            selectedPairings={selectedPairings}
            totalKoRounds={totalKoRounds}
            isTeam={isTeam}
            readOnly={readOnly}
            koGamesPerMatch={koGamesPerMatch}
            chess960={chess960}
            onResultChange={handleResultChange}
            onPositionUpdated={() => router.refresh()}
          />
        )
      )}
    </div>
  );
}

