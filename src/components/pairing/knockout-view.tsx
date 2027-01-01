"use client";

import { cloneElement, isValidElement, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { ApiResult } from "@/lib/client/api-fetch";
import { buildKoRoundLabel, resolveKoTotalRounds } from "@/lib/knockout";
import { knockoutFinalTable } from "@/lib/knockout/final-table";
import { bracketView, matchOfBracket, matchViews, supersededGames, type MatchView } from "@/lib/knockout/match-view";
import { groupTrees, type GroupTree } from "@/lib/wam/group-bracket";
import { koGamesOfRound, type KoGamesConfig } from "@/lib/knockout/round-games";
import { readSections } from "@/lib/match-format/sections";
import { MatchScore } from "@/components/match-format/match-score";
import { SectionsDialog } from "@/components/match-format/sections-dialog";
import { MATCH_SETTINGS } from "@/lib/match-format/preset";
import type { TimeControlType } from "@/generated/prisma/client";
import type { BiddingGame } from "@/lib/knockout/armageddon-bids";
import { FinalPlaces } from "@/components/knockout/final-places";
import { SortWarningDialog } from "@/components/pairing/sort-warning-dialog";
import {
  TiedMatchResolver,
  type TiedMatchInfo,
} from "@/components/pairing/tied-match-resolver";
import {
  generateManualRound,
  moveBoard,
  patchPairings,
  patchResult,
  reopenRound,
  resolveTiedMatch,
  swapPairingColors,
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
  koMatchRounds,
  matchChainOf,
  roundTabOf,
  type KoPairingData,
  type KoRoundInfo,
  type KoRoundPairings,
} from "./ko-bracket-logic";
import { KoBracketPanel } from "./ko-bracket-panel";
import { KoRoundGames } from "./ko-round-games";
import { ArmageddonBids } from "./armageddon-bids";
import { KoRoundToolbar, KoSidePicker, KoViewTabs } from "./ko-round-toolbar";
import { KoMatchDialog } from "./ko-match-dialog";
import { KoMatchList, type KoMatchActions } from "./ko-match-list";
import { KoNextRound, upcomingMatches } from "./ko-next-round";
import { BoardNotices, type FixedBoardMap } from "./board-notices";
import { usePageRefresh } from "./use-page-refresh";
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

/** One entry of the arbiter: what they accepted so far, and how it is sent again. */
interface EntryAttempt {
  acks: string[];
  again: (acks: string[]) => Promise<void>;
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
  /** The games per match, round by round, and whether all of them are played (round-games.ts). */
  koRules?: KoGamesConfig;
  /** `tournament.koGrandFinalMode` (the final table). */
  grandFinalMode?: "SINGLE_FINAL" | "BRACKET_RESET" | null;
  /** `tournament.koDropTogether` */
  dropTogether?: boolean;
  /** The Armageddon games whose colours are bid for, by pairing id; empty while bidding is off. */
  bidding?: Readonly<Record<string, BiddingGame>>;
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
  /** `tournament.koAllStartUpper` is off: half of the field starts in the lower bracket (split-start.ts). */
  splitStart?: boolean;
  /** `tournament.koThirdPlaceMatch`: the bracket shows its box from the start. */
  thirdPlaceMatch?: boolean;
  /** A WAM whose groups play a knockout each: a tree per group. `pending`: the trees before the first round is paired. */
  groups?: { fields: readonly { label: string; playerIds: readonly string[] }[]; selected: string | null; pending: readonly GroupTree[] };
  /** Player id → fixed board (individual brackets). */
  fixedBoards?: FixedBoardMap;
  /**
   * A test copy (Phase 6): "Fill with random results" for the round on show.
   * Teams: the embedded team view carries the button (it shows the boards).
   */
  isTestCopy?: boolean;
  /** The tournament's own format (what several formats in a round begin with). */
  timeControlType?: TimeControlType;
  /** A 1-against-1 match (docs/plans/match-formats.md): its score and games in place of the bracket. */
  match?: { levelIsDraw: boolean; completed: boolean } | null;
}

/** A match of the group: one of its players sits in it. */
const isOfGroup = (m: MatchView, group: { playerIds: readonly string[] }) => [m.a?.id, m.b?.id].some((id) => id !== undefined && group.playerIds.includes(id));

export function KnockoutView({
  tournamentId,
  initialRounds,
  initialPairings,
  isTeam = false,
  persistedKoTotalRounds = null,
  activeEntrantCount = 0,
  koRules = { koGamesPerMatch: 1 },
  grandFinalMode = null,
  dropTogether = false,
  bidding = {},
  teamResultEntry,
  chess960 = null,
  readOnly = false,
  canChangeSortCriterion = false,
  canReopenRound = false,
  stageAction,
  generationSuppressed = false,
  doubleElimination = false,
  splitStart = false,
  thirdPlaceMatch = false,
  groups,
  fixedBoards = {},
  isTestCopy = false,
  timeControlType,
  match = null,
}: KnockoutViewProps) {
  const t = useTranslations("pairing");
  const tk = useTranslations("knockout");
  const tf = useTranslations("fideMode");
  const tp = useTranslations("player");
  const tm = useTranslations("matchFormat");
  const router = useRouter();
  // Rounds are never edited locally, so they're read straight from the prop
  // (always fresh after router.refresh()).
  const rounds = initialRounds;
  const [allPairings, setAllPairings] = useState(initialPairings);
  const [selectedRoundId, setSelectedRoundId] = useState<string | null>(
    initialRounds.length > 0 ? initialRounds[initialRounds.length - 1].id : null
  );
  const [view, setView] = useState<"bracket" | "list">(match ? "list" : "bracket");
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
  // the bracket reflects the freshly-generated state. A new round of the
  // bracket comes on show by itself (its tiebreak games belong to the matches
  // already on show).
  const [prevInitialRounds, setPrevInitialRounds] = useState(initialRounds);
  if (initialRounds !== prevInitialRounds) {
    setPrevInitialRounds(initialRounds);
    const added = prevInitialRounds.length === 0 ? undefined : initialRounds.find((r) => !r.koTiebreakStage && !prevInitialRounds.some((p) => p.id === r.id));
    if (initialRounds.length === 0) {
      setSelectedRoundId(null);
    } else if (added) {
      setSelectedRoundId(added.id);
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

  /**
   * A result from the list or the dialog. A correction may leave played games
   * without a purpose (the match was decided before them, or is no longer
   * level before its tiebreak): the arbiter confirms before they are cleared.
   */
  async function handleEntry(roundNumber: number, pairingId: string, result: string, acks: string[] = []) {
    const completed = roundStatus(roundNumber) === "COMPLETED";
    const before = findPairing(pairingId)?.result ?? "NOT_PLAYED";
    const superseded = before === "NOT_PLAYED" ? [] : supersededGames(matchChainOf(matchRounds, roundNumber), pairingId, result, { playAll });
    if (superseded.length > 0 && acks.length === 0 && !window.confirm(tk("entry.clearLaterGames"))) return;
    // What the arbiter accepted in the dialog of a refused entry, and the entry to send again with it.
    const entry = { acks, again: (accepted: string[]) => handleEntry(roundNumber, pairingId, result, accepted) };
    const enter = (round: number, id: string, value: string) =>
      roundStatus(round) === "COMPLETED" ? handleCorrection(round, id, value, entry) : handleResultChange(round, id, value, entry);
    if (!(await enter(roundNumber, pairingId, result))) return;
    // The last game first. Refused (a later match was played): the correction goes back, too.
    for (const game of [...superseded].reverse()) {
      if (await enter(game.roundNumber, game.pairingId, "NOT_PLAYED")) continue;
      await (completed ? handleCorrection : handleResultChange)(roundNumber, pairingId, before);
      return;
    }
  }

  /** Enters one game's result; false when the server refused it (shown already). */
  async function handleResultChange(roundNumber: number, pairingId: string, result: string, entry?: EntryAttempt): Promise<boolean> {
    const selectedRound = rounds.find((r) => r.roundNumber === roundNumber);
    if (!selectedRound) return false;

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
        rp.roundId === selectedRound.id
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
        { parse: "none", acknowledge: entry?.acks },
      );

      if (!res.ok) {
        const previousResult = settleKoResultEntry(resultLedger.current, pairingId, null);
        setAllPairings((prev) => rollbackKnockoutResult(prev, selectedRound.id, pairingId, result, previousResult));
        const data = res.body;
        // A change that flips a match a later round was paired from
        // (KO_RESULT_LATER_ROUND): explained, with its ways out (F-A9).
        const block = res.status === 409 ? blockOf(data) : null;
        if (block) {
          setOpenMatchKey(null);
          blocked.present({ block, sent: entry?.acks ?? [], retry: async (acks) => entry?.again(acks) });
          return false;
        }
        toast.error(data.error || t("failedSaveResult"));
        return false;
      }
      settleKoResultEntry(resultLedger.current, pairingId, result);
    } catch {
      const previousResult = settleKoResultEntry(resultLedger.current, pairingId, null);
      setAllPairings((prev) => rollbackKnockoutResult(prev, selectedRound.id, pairingId, result, previousResult));
      toast.error(t("failedSaveResult"));
      return false;
    }

    // Refresh to get updated round status
    router.refresh();
    return true;
  }

  /**
   * Another result in a completed round: the round is reopened for it and
   * completes itself again with the entry. A refused one (a later match was
   * played already) puts the old result back, which completes it as before.
   */
  async function handleCorrection(roundNumber: number, pairingId: string, result: string, entry?: EntryAttempt): Promise<boolean> {
    const before = findPairing(pairingId)?.result;
    try {
      const reopened = await reopenRound(tournamentId, roundNumber);
      if (!reopened.ok) {
        toast.error(reopened.body.error || t("failedSaveResult"));
        return false;
      }
    } catch {
      toast.error(t("failedSaveResult"));
      return false;
    }
    if (await handleResultChange(roundNumber, pairingId, result, entry)) return true;
    if (before) {
      await patchResult(tournamentId, roundNumber, pairingId, before, { parse: "none" }).catch(() => undefined);
      router.refresh();
    }
    return false;
  }

  /** One of the small changes of a game (board, Armageddon colours): save, then the page again. */
  async function saveGame(request: () => Promise<ApiResult<unknown>>, failed: string) {
    try {
      const res = await request();
      if (!res.ok) toast.error(res.body.error || failed);
    } catch {
      toast.error(failed);
    }
    router.refresh();
  }

  function findPairing(pairingId: string): KoPairingData | undefined {
    for (const rp of allPairings) {
      const found = rp.pairings.find((p) => p.id === pairingId);
      if (found) return found;
    }
    return undefined;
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

  const playAll = koRules.koPlayAllGames ?? false;
  const winnerRounds = rounds.filter(
    (r) => !r.koBracketType || r.koBracketType === "WINNER"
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


  // One view of the matches for the bracket, the dialog and the round list
  // (src/lib/knockout/match-view.ts), from the results as shown here.
  const matchRounds = koMatchRounds(rounds, (roundId) => pairingsMap.get(roundId) ?? []);
  const bracket = bracketView(matchRounds, { koTotalRounds: totalKoRounds, doubleElimination, grandFinalMode, thirdPlaceMatch, dropTogether, playAll });
  const trees = groups
    ? (matchRounds.length === 0 ? groups.pending : groupTrees(matchRounds, groups.fields, { koThirdPlaceMatch: thirdPlaceMatch, koPlayAllGames: playAll ?? false })).filter(
        (tree) => groups.selected === null || tree.label === groups.selected,
      )
    : null;
  const places = trees ? null : knockoutFinalTable(matchRounds, { koTotalRounds: totalKoRounds, doubleElimination, grandFinalMode, thirdPlaceMatch, dropTogether });
  // A round and its tiebreak sub-rounds are one tab, the final and the match
  // for third place too. A team round keeps its
  // own: its boards are entered round by round in the embedded view.
  const tabOf = (roundNumber: number) => (isTeam ? [] : roundTabOf(matchRounds, roundNumber, totalKoRounds, bracket.double));
  const picked = rounds.find((r) => r.id === selectedRoundId) ?? null;
  const chainNumbers = picked ? tabOf(picked.roundNumber).flatMap((chain) => chain.map((r) => r.roundNumber)) : [];
  const selectedRound = rounds.find((r) => r.roundNumber === chainNumbers[0]) ?? picked;
  const chainRounds = chainNumbers.length > 0 ? rounds.filter((r) => chainNumbers.includes(r.roundNumber)) : selectedRound ? [selectedRound] : [];
  // Reopening and deleting work on the newest of them, filling in on the one still open.
  const newestOfTab = chainRounds.at(-1) ?? null;
  const openRounds = chainRounds.filter((r) => r.status !== "COMPLETED");
  const openOfTab = openRounds[0] ?? newestOfTab;
  // The rounds of the bracket themselves, without their tiebreaks.
  const headRounds = isTeam ? chainRounds : chainRounds.filter((r) => !r.koTiebreakStage || r.id === selectedRound?.id);
  const tabRounds = rounds.filter((r) => (tabOf(r.roundNumber)[0]?.[0]?.roundNumber ?? r.roundNumber) === r.roundNumber);
  const labelOf = (r: { koBracketType?: string | null; koRoundIndex?: number | null }) =>
    buildKoRoundLabel({ koBracketType: r.koBracketType ?? null, koRoundIndex: r.koRoundIndex ?? 0, koTiebreakStage: null }, totalKoRounds, tk, bracket.double);
  const tabSuffix = Object.fromEntries(
    tabRounds.flatMap((r) => {
      const second = tabOf(r.roundNumber)[1]?.[0];
      return second ? [[r.id, labelOf(second)]] : [];
    }),
  );
  // As the tree has them: a player waiting for an opponent in the lower bracket has no match yet.
  const matchesOfRound = (chain: typeof matchRounds) =>
    bracket.double
      ? (bracket.sections.flatMap((s) => s.columns).find((c) => c.roundNumbers.includes(chain[0].roundNumber))?.matches ?? [])
      : matchViews(chain, { playAll });
  const selectedGroup = groups?.fields.find((g) => g.label === groups.selected);
  const roundMatchesOfAll = selectedRound
    ? isTeam
      ? matchViews(matchChainOf(matchRounds, selectedRound.roundNumber), { playAll })
      : tabOf(selectedRound.roundNumber).flatMap((chain) => matchesOfRound(chain))
    : [];
  const roundMatches = selectedGroup ? roundMatchesOfAll.filter((m) => isOfGroup(m, selectedGroup)) : roundMatchesOfAll;
  // Double elimination: which bracket a match belongs to. Group brackets: the group.
  const roundGroups = trees
    ? groups!.fields.map((g) => ({ label: `${tp("group")} ${g.label}`, first: roundMatches.find((m) => isOfGroup(m, g))?.key }))
    : selectedRound && bracket.double && !isTeam
      ? tabOf(selectedRound.roundNumber).map((chain) => ({ label: labelOf(chain[0]), first: matchesOfRound(chain)[0]?.key }))
      : undefined;
  const [openMatchKey, setOpenMatchKey] = useState<string | null>(null);
  const openMatch =
    openMatchKey === null
      ? null
      : (trees ?? [{ label: "", bracket }])
          .flatMap((tree) => tree.bracket.sections.flatMap((s) => s.columns.flatMap((c) => c.matches)).map((m) => ({ key: tree.label + m.key, match: m })))
          .find((m) => m.key === openMatchKey)?.match ?? null;
  const roundStatus = (roundNumber: number) => rounds.find((r) => r.roundNumber === roundNumber)?.status;
  const moveTable = (roundNumber: number, pairingId: string, board: number) =>
    saveGame(() => moveBoard(tournamentId, roundNumber, pairingId, board), t("board.failed"));
  // Team matches are entered board by board in the embedded team view.
  const matchActions: KoMatchActions | undefined = readOnly || isTeam
    ? undefined
    : {
        enterResult: handleEntry,
        correctResult: canReopenRound ? handleEntry : undefined,
        swapArmageddon: (roundNumber, pairingId) =>
          saveGame(() => swapPairingColors(tournamentId, roundNumber, pairingId, false), t("failedSwapColors")),
        moveBoard: moveTable,
        position: { tournamentId, onUpdated: () => router.refresh() },
      };
  // Results entered elsewhere appear by themselves (the embedded team view
  // of the list loads its own round).
  usePageRefresh(rounds.length > 0 && !(isTeam && view === "list"), () => resultLedger.current.size > 0);

  // Why-blocked panel and stuck-round recovery (docs/plans/arbiter-flexibility.md).
  const { readiness, reload: reloadReadiness } = useReadiness(tournamentId, readinessKey(rounds), !generationSuppressed);
  // Reopen / delete the round on show, delete a later round (the way out of
  // KO_RESULT_LATER_ROUND) and force-complete a stuck round. Rounds come from
  // the page, so every success refreshes it.
  const lifecycle = useRoundLifecycle({
    tournamentId,
    rounds,
    reopenTarget: newestOfTab?.roundNumber ?? null,
    deleteTarget: newestOfTab?.roundNumber ?? null,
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
    const body = koPairingsBody(originalRows, editor.local, round ? koGamesOfRound(koRules, round) : (koRules.koGamesPerMatch ?? 1));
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
  const selectedIsLatest = newestOfTab != null && lastRound != null && newestOfTab.id === lastRound.id;
  const canReopenSelected = !readOnly && canReopenRound && newestOfTab?.status === "COMPLETED";
  const canDeleteSelected = !readOnly && selectedIsLatest && newestOfTab?.status !== "COMPLETED";
  // Every match decided and more to play: the arbiter confirms the next round.
  const upcoming =
    !readOnly && !generationSuppressed && stageAction === undefined && lastRound?.status === "COMPLETED" && canGenerateNext && !editor.open
      ? upcomingMatches(bracket)
      : null;
  // A round made by hand: whenever every block it meets can be accepted.
  const canCreateManual = !groups && manualRoundAllowed(readiness, canGenerateNext);
  // The match editor works on a PAIRED round of players (teams: the embedded
  // team view), and on a round under way — its matches with a result stay
  // locked (final review of docs/plans/arbiter-flexibility.md, finding 5).
  // Not a tiebreak sub-round: its games belong to the parent match's slot.
  const editableRounds =
    readOnly || isTeam || groups || editor.open
      ? []
      : headRounds.filter((r) => (r.status === "PAIRED" || r.status === "IN_PROGRESS") && !r.koTiebreakStage);

  // An Armageddon with bidding: who has bid, then the colours and times.
  const allMatches = bracket.sections.flatMap((s) => s.columns.flatMap((c) => c.matches));
  const bidNotes = Object.fromEntries(
    Object.values(bidding).flatMap((game) => {
      const match = allMatches.find((m) => m.cells.some((c) => c.pairingId === game.pairingId));
      if (!match) return [];
      const over = findPairing(game.pairingId)?.result !== "NOT_PLAYED";
      return [[game.pairingId, <ArmageddonBids key={game.pairingId} tournamentId={tournamentId} game={game} match={match} readOnly={readOnly || over} />]];
    }),
  );
  const isBidFor = (pairingId: string) => pairingId in bidding;
  const single = match ? matchOfBracket(bracket) : null;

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
        // A match under way has no next round to explain, and it is no bracket.
        readiness={match && readiness ? { ...readiness, pairingSystemLabel: null } : readiness}
        showReadiness={!generationSuppressed && (match === null || rounds.length === 0)}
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
        rounds={tabRounds}
        selectedRoundId={selectedRound?.id ?? null}
        tabSuffix={tabSuffix}
        match={match && { completed: match.completed, over: single !== null && (single.winnerId !== null || (match.levelIsDraw && single.status === "level")) }}
        extra={
          match ? (
            !readOnly && canReopenRound ? (
              <SectionsDialog tournamentId={tournamentId} round="2" title={tm("title")} sections={readSections(koRules.matchSections)} start={MATCH_SETTINGS.matchSections} clearable={false} />
            ) : null
          ) : !readOnly && canReopenRound && totalKoRounds > 0 ? (
            <KoRoundGames
              tournamentId={tournamentId}
              rules={koRules}
              winnerRounds={totalKoRounds}
              doubleElimination={doubleElimination}
              splitStart={splitStart}
              loserRounds={bracket.double?.loserRounds}
              thirdPlaceMatch={thirdPlaceMatch}
              timeControlType={timeControlType}
            />
          ) : null
        }
        editableRounds={match ? [] : editableRounds}
        fillRounds={openRounds.length > 0 ? openRounds : openOfTab ? [openOfTab] : []}
        totalKoRounds={totalKoRounds}
        double={bracket.double}
        isTeam={isTeam}
        isTestCopy={isTestCopy}
        readOnly={readOnly}
        stageAction={stageAction}
        generationSuppressed={generationSuppressed}
        canGenerateNext={canGenerateNext}
        canReopenSelected={canReopenSelected}
        canDeleteSelected={canDeleteSelected}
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
        onEditMatches={(round) => editor.start(round.roundNumber, koRoundToEditor(pairingsMap.get(round.id) ?? []))}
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

      {upcoming && !match && (
        <KoNextRound matches={upcoming} generating={flow.generating} onConfirm={() => flow.generate()} />
      )}

      {!isTeam &&
        !readOnly &&
        headRounds
          .filter((r) => r.status !== "COMPLETED" && !r.koTiebreakStage)
          .map((r) => (
            <BoardNotices
              key={r.id}
              rows={pairingsMap.get(r.id) ?? []}
              fixedBoards={fixedBoards}
              onMove={(pairingId, board) => moveTable(r.roundNumber, pairingId, board)}
            />
          ))}

      {/* View-switcher tabs styled as Board Grid tabs */}
      {match ? single && (
        <div className="bg-form-card ko-panel" style={{ marginBottom: 0 }}>
          <MatchScore match={single} levelIsDraw={match.levelIsDraw} players />
        </div>
      ) : (
        <KoViewTabs view={view} onViewChange={setView} />
      )}

      {view === "bracket" && !match &&
        trees?.map((tree) => (
          <section key={tree.label} data-testid="group-tree">
            <h3 className="bg-h3" style={{ marginBottom: 8 }}>
              {tp("group")} {tree.label}
            </h3>
            <KoBracketPanel players bracket={tree.bracket} tournamentId={tournamentId} onSelect={matchRounds.length === 0 ? undefined : (match) => setOpenMatchKey(tree.label + match.key)} />
            {tree.places && (
              <div className="bg-form-card ko-panel" style={{ marginTop: 8, marginBottom: 0 }}>
                <FinalPlaces places={tree.places} players />
              </div>
            )}
          </section>
        ))}
      {view === "bracket" && !trees && !match && (
        <KoBracketPanel
          players={!isTeam}
          bracket={bracket}
          tournamentId={tournamentId}
          onSelect={(match) => {
            if (!isTeam) {
              setOpenMatchKey(match.key);
              return;
            }
            // A team match is entered board by board in the team view.
            const round = rounds.find((r) => r.roundNumber === (match.cells.find((c) => c.open)?.roundNumber ?? match.roundNumber));
            if (round) setSelectedRoundId(round.id);
            setView("list");
          }}
        />
      )}
      <KoMatchDialog
        match={openMatch}
        onClose={() => setOpenMatchKey(null)}
        pairingOf={findPairing}
        roundStatus={roundStatus}
        chess960Game={chess960?.mode === "GAME"}
        actions={matchActions}
        notes={bidNotes}
        bidding={isBidFor}
      />

      {/* Chess960 starting position for the selected round (team KO shows
          its banner inside the embedded TeamPairingsView instead) */}
      <Chess960Banner
        tournamentId={tournamentId}
        chess960={chess960}
        round={teamResultEntry ? null : openOfTab}
        readOnly={readOnly}
        onUpdated={() => router.refresh()}
        // GAME mode: "redraw all" of the round on show, as in the other views
        // (decision 2026-12-13); this view's markup is Tailwind.
        redrawAll="tailwind"
      />

      {(view === "list" || match) && (
        teamResultEntry ? (
          // The embedded team view shows the round selected here
          // (decision 2026-12-13): "enter results of round N" lands on N.
          isValidElement<{ steerRoundNumber?: number | null }>(teamResultEntry) && typeof teamResultEntry.type !== "string"
            ? cloneElement(teamResultEntry, { steerRoundNumber: selectedRound?.roundNumber ?? null })
            : teamResultEntry
        ) : (
          <div className="bg-form-card ko-panel" style={{ marginBottom: 0 }}>
            <h2>
              {match
                ? tm("games")
                : selectedRound
                ? labelOf(selectedRound) + (tabSuffix[selectedRound.id] ? ` / ${tabSuffix[selectedRound.id]}` : "")
                : t("pairings")}
            </h2>
            {roundMatches.length > 0 ? (
              <KoMatchList
                matches={roundMatches}
                groups={roundGroups}
                pairingOf={findPairing}
                roundStatus={roundStatus}
                chess960Game={chess960?.mode === "GAME"}
                actions={matchActions}
                notes={bidNotes}
                bidding={isBidFor}
                oneMatch={match !== null}
              />
            ) : (
              <p style={{ color: "var(--bg-muted)" }}>{t("noPairings")}</p>
            )}
          </div>
        )
      )}

      {/* Under the bracket: the tree stays the first thing to see, also after the end. */}
      {places && !match && (
        <div className="bg-form-card ko-panel" style={{ marginBottom: 0 }}>
          <FinalPlaces places={places} players={!isTeam} />
        </div>
      )}
    </div>
  );
}

