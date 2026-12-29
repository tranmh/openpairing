/**
 * Pure decisions of the dashboard pairing views (PairingsView,
 * TeamPairingsView, KnockoutView), unit-testable without a DOM
 * (__tests__/round-logic.test.ts).
 */
import { isBracketSystem, isSystem } from "@/lib/tournament-types";
import { exclusionsTakeEffect } from "@/lib/pairing/exclusions-policy";
import type { UnratedLotteryWarning } from "@/components/pairing/unrated-lottery-dialog";
import { blockOf, type BlockPayload, type WorkaroundPayload } from "@/components/blocks/blocks-logic";
import { canPairRemainingType } from "./pairing-editor-logic";
import { pairingResultCell } from "./result-entry";
import type { Chess960Config, RoundSummary } from "./pairing-types";

/**
 * Individual round-robin in an automatic mode (standard / Scheveningen /
 * simultaneous): all rounds are generated and reset together.
 */
export function isRrAuto(tournamentType: string, rrMode: string): boolean {
  return isSystem(tournamentType, "ROUND_ROBIN") && rrMode !== "manual";
}

/**
 * Whether deleting the round on show resets the whole schedule: an automatic
 * round robin's schedule round. A round made by hand after the schedule (no
 * pairings, or every pairing placed by hand) is deleted on its own — the
 * server decides the same way (src/lib/rounds/delete-round.ts).
 */
export function deletesWholeSchedule(
  rrAuto: boolean,
  round: { pairings: { isManual?: boolean }[] },
): boolean {
  if (!rrAuto) return false;
  return round.pairings.length > 0 && !round.pairings.every((p) => p.isManual === true);
}

/**
 * Whether a round deletion removed the whole schedule: the DELETE answer's
 * `scope` (`package`), else — a server before `scope` — the view's own rule
 * (`fallback`: an automatic round robin / WAM schedule).
 */
export function deletedWholeSchedule(scope: "single" | "package" | undefined, fallback: boolean): boolean {
  return scope ? scope === "package" : fallback;
}

/** The round fields the gates read (RoundData satisfies it). */
interface GateRound {
  roundNumber: number;
  status: string;
  pairings: { result: string }[];
}

/**
 * Which round controls PairingsView offers for the round on show. Each
 * expression is unchanged from the component. The colour swap gates
 * (`canSwapColors`, `canEdit`, `colorSwapWouldRelock`) are unit-tested in
 * `__tests__/round-logic.test.ts` and driven through PairingsView in
 * `__tests__/view-behaviour/pairings-view.test.tsx`; that the team and
 * knockout views never offer the swap: `view-behaviour/color-swap-scope.test.tsx`.
 */
export function computeRoundGates({
  tournamentType,
  rrMode,
  rounds,
  roundData,
  readOnly,
  canReopenRound,
  totalRounds,
  stageRoundBudget,
}: {
  tournamentType: string;
  rrMode: string;
  rounds: RoundSummary[];
  roundData: GateRound | null;
  readOnly: boolean;
  canReopenRound: boolean;
  totalRounds: number;
  stageRoundBudget?: number;
}) {
  const rrAuto = isRrAuto(tournamentType, rrMode);

  const isLatestRound =
    roundData &&
    rounds.length > 0 &&
    roundData.roundNumber === rounds[rounds.length - 1].roundNumber;

  const canDelete =
    isLatestRound && roundData && roundData.status !== "COMPLETED";

  // The round list is scoped to ONE stage in a pipeline, so the budget it is
  // measured against must be that stage's planned length, not the pipeline's.
  const roundBudget = stageRoundBudget ?? totalRounds;

  // `rrMode` only means something for a round-robin system: a Swiss or team
  // tournament with a stale stored "manual" waits for its round like any other.
  const rrManual = rrMode === "manual" && isSystem(tournamentType, "ROUND_ROBIN", "RR_TEAM");
  const canGenerateNext =
    rrManual
      ? rounds.length < roundBudget
      : isSystem(tournamentType, "ROUND_ROBIN", "WAM")
        ? rounds.length === 0
        : rounds.length === 0 ||
          (rounds[rounds.length - 1].status === "COMPLETED" &&
            rounds.length < roundBudget);

  // Structural pairing editor (move players between boards, add/remove, byes).
  // PAIRED, and a round under way (IN_PROGRESS): a round made by hand is
  // often extended after its first result. A game with a result stays locked
  // in the editor and on the server (PAIRING_HAS_RESULT, final review of
  // docs/plans/arbiter-flexibility.md, finding 5) — rewriting who sat at a
  // played board would rewrite history. A COMPLETED round is reopened first.
  const canEdit =
    roundData != null &&
    (roundData.status === "PAIRED" || roundData.status === "IN_PROGRESS");

  // Narrow color correction. Allowed while the round is PAIRED and — the point
  // of this affordance — after a COMPLETED round was reopened to IN_PROGRESS.
  // `canReopenRound` now gates BOTH the reopen button and the color swap: both
  // rewrite a finalized record, so both require the config-level permission
  // tier (OWNER/FULL; OPERATIONS collaborators get neither).
  // Not on a bracket round (the server's rule, by the round's own system:
  // a knockout stage of a Swiss / round-robin / WAM pipeline).
  const swapRoundSystem =
    rounds.find((r) => r.roundNumber === roundData?.roundNumber)?.pairingSystem ?? tournamentType;
  const canSwapColors =
    roundData != null &&
    !readOnly &&
    canReopenRound &&
    !isBracketSystem(swapRoundSystem) &&
    (roundData.status === "PAIRED" || roundData.status === "IN_PROGRESS");

  /** Every game resulted → the swap re-locks the round to COMPLETED. */
  const colorSwapWouldRelock =
    roundData != null &&
    roundData.status !== "COMPLETED" &&
    roundData.pairings.every((p) => p.result !== "NOT_PLAYED");

  const canRegenerate =
    roundData != null &&
    roundData.status === "PAIRED" &&
    !isSystem(tournamentType, "WAM") &&
    !rrAuto;

  // "Rest automatisch paaren" — individual Swiss only (server mirror:
  // KEEP_PAIRED_TOURNAMENT_TYPES). Shown in edit mode of a PAIRED round.
  const canPairRemaining =
    canRegenerate && canPairRemainingType(tournamentType);

  // Exclusions (announced byes): only where the server reads them — a PAIRED
  // round of the Swiss system, or of a round robin in manual mode
  // (regenerate). The system that paired the round wins over the type (a
  // converted tournament). Server: EXCLUSIONS_NOT_SWISS / _ROUND_STARTED.
  const roundSystem =
    rounds.find((r) => r.roundNumber === roundData?.roundNumber)?.pairingSystem ?? tournamentType;
  const canManageExclusions =
    roundData != null &&
    roundData.status === "PAIRED" &&
    exclusionsTakeEffect(roundSystem, rrMode);

  return {
    isLatestRound,
    canDelete,
    canGenerateNext,
    canEdit,
    canSwapColors,
    colorSwapWouldRelock,
    canRegenerate,
    canPairRemaining,
    canManageExclusions,
  };
}

/**
 * The why-blocked panel's reload key (useReadiness): every round's number and
 * status, so the panel is asked again whenever a round appears, disappears or
 * changes status.
 */
export function readinessKey(rounds: readonly { roundNumber: number; status: string }[]): string {
  return rounds.map((r) => `${r.roundNumber}:${r.status}`).join(",");
}

/**
 * Starting position shown in the one-per-round banner (TOURNAMENT/ROUND
 * modes); GAME mode shows per-row / per-board chips instead. Same expression
 * in the individual and the team view.
 */
export function chess960BannerSp(
  chess960: Chess960Config | null,
  roundData: { chess960Sp?: number | null } | null,
): number | null {
  return roundData && chess960 && chess960.mode !== "GAME"
    ? chess960.mode === "TOURNAMENT"
      ? chess960.tournamentSp
      : (roundData.chess960Sp ?? null)
    : null;
}

/**
 * The round-1 lottery prompt's state from a 400 NO_RATING_FOR_DISPLAY body
 * (individual and team view).
 */
export function unratedWarningFromResponse(data: {
  count?: number;
  affectedNames?: string[];
  details?: string[];
}): UnratedLotteryWarning {
  return {
    count: data.count ?? 0,
    affectedNames: data.affectedNames ?? [],
    details: data.details,
  };
}

/**
 * Does a refused generation offer the round-1 lottery? The explained 409
 * NO_RATING_FOR_DISPLAY whose ways out include the draw (not under FIDE mode:
 * then the view's BlockedActionDialog shows the other ways out), or the
 * plain 400 of a server before the block (altbach-day FINDING-03).
 */
export function offersUnratedLottery(status: number, data: { code?: string }): boolean {
  if (data.code !== "NO_RATING_FOR_DISPLAY") return false;
  if (status === 400) return true;
  const block = status === 409 ? blockOf(data) : null;
  return block !== null && block.workarounds.some((w) => w.id === "drawUnratedLottery");
}

/**
 * The lottery prompt opened from the block's "Draw lots without ratings" (the
 * readiness panel, the preview): its `count` and `details` parameters.
 */
export function unratedWarningFromWorkaround(w: Pick<WorkaroundPayload, "params">): UnratedLotteryWarning {
  const count = w.params?.count;
  const details = w.params?.details;
  return {
    count: typeof count === "number" ? count : 0,
    affectedNames: [],
    ...(typeof details === "string" && details !== "" ? { details: [details] } : {}),
  };
}

/**
 * Codes of the 409 a round generation answers when the tournament changed
 * while it ran (src/lib/stages/stage-status.ts: player list, predecessor
 * round, tournament type; src/lib/pairing/round-generation/entrants-check.ts:
 * a player or team withdrawn meanwhile; a test keeps the lists equal).
 * Nothing is wrong with the field: generating again is the fix.
 */
export const CONCURRENT_CHANGE_REFUSAL_CODES = [
  "PARTICIPANTS_CHANGED_DURING_GENERATION",
  "ROUNDS_CHANGED_DURING_GENERATION",
  "TOURNAMENT_TYPE_CHANGED",
  "ENTRANTS_CHANGED_DURING_GENERATION",
] as const;

/**
 * A generation refused because the tournament changed while it ran (409 with
 * one of `CONCURRENT_CHANGE_REFUSAL_CODES`). Its toast offers no "pair
 * manually" escape hatch, which is for a field the engine cannot pair.
 */
export function isConcurrentChangeRefusal(status: number, code: unknown): boolean {
  return (
    status === 409 &&
    (CONCURRENT_CHANGE_REFUSAL_CODES as readonly unknown[]).includes(code)
  );
}

/**
 * What a refused round generation leads to, in the order all three pairing
 * views check it (the view's own refusals, such as the knockout's tied
 * matches, come right after the sort warning):
 *
 * - `sortWarning`: 409 PARTICIPANTS_NOT_SORTED — the pre-R1 sort dialog.
 * - `unratedLottery`: the round-1 draw without ratings is offered
 *   (`offersUnratedLottery`) and the view may offer it now (`lotteryOffered`:
 *   its system, no round played yet, not already the lottery's own request).
 * - `blocked`: any other explained block — the BlockedActionDialog.
 * - `error`: everything else — the error toast; `offerPairManually` when the
 *   view offers a round made by hand (`pairManually`) and the tournament did
 *   not merely change while the generation ran (isConcurrentChangeRefusal).
 */
export type GenerationRefusal =
  | { kind: "sortWarning" }
  | { kind: "unratedLottery" }
  | { kind: "blocked"; block: BlockPayload }
  | { kind: "error"; offerPairManually: boolean };

export function classifyGenerationRefusal(
  status: number,
  data: { code?: string },
  { lotteryOffered, pairManually }: { lotteryOffered: boolean; pairManually: boolean },
): GenerationRefusal {
  if (status === 409 && data.code === "PARTICIPANTS_NOT_SORTED") return { kind: "sortWarning" };
  if (offersUnratedLottery(status, data) && lotteryOffered) return { kind: "unratedLottery" };
  const block = status === 409 ? blockOf(data) : null;
  if (block) return { kind: "blocked", block };
  return { kind: "error", offerPairManually: pairManually && !isConcurrentChangeRefusal(status, data.code) };
}

/**
 * The known round numbers (a round cache's keys, a per-round record's keys)
 * that `rounds` — a re-fetched round list — no longer has. A round number
 * that comes back later is a new round, so whatever is kept under it must be
 * dropped, not re-shown (team view re-sync from `initialRounds`).
 */
export function unlistedRoundNumbers(
  known: Iterable<number>,
  rounds: readonly { roundNumber: number }[],
): number[] {
  const listed = new Set(rounds.map((r) => r.roundNumber));
  return [...known].filter((n) => !listed.has(n));
}

/**
 * `byRound` without the rounds `rounds` no longer has; the same object when
 * nothing is dropped, so a state update with it does not re-render.
 */
export function keepListedRounds<T>(
  byRound: Record<number, T>,
  rounds: readonly { roundNumber: number }[],
): Record<number, T> {
  const unlisted = unlistedRoundNumbers(Object.keys(byRound).map(Number), rounds);
  if (unlisted.length === 0) return byRound;
  const kept = { ...byRound };
  for (const n of unlisted) delete kept[n];
  return kept;
}

/**
 * The round list with `data`'s server status on its round's entry (the
 * status chip); the same array when nothing changes, so a state update with
 * it does not re-render.
 */
/**
 * The system that paired each round, for the round list — only when the
 * rounds on show come from more than one system (a tournament converted
 * mid-event, docs/plans/arbiter-flexibility.md Phase 3). Rounds paired before
 * the system was recorded (null / absent) show nothing.
 */
export function roundSystemLabels(
  rounds: readonly { roundNumber: number; pairingSystem?: string | null }[],
): Record<number, string> {
  const known = rounds.filter((r): r is { roundNumber: number; pairingSystem: string } => !!r.pairingSystem);
  if (new Set(known.map((r) => r.pairingSystem)).size < 2) return {};
  return Object.fromEntries(known.map((r) => [r.roundNumber, r.pairingSystem]));
}

export function withRoundStatus<T extends { roundNumber: number; status: string }>(
  rounds: T[],
  data: { roundNumber: number; status: string },
): T[] {
  if (!rounds.some((r) => r.roundNumber === data.roundNumber && r.status !== data.status)) return rounds;
  return rounds.map((r) => (r.roundNumber === data.roundNumber ? { ...r, status: data.status } : r));
}

/**
 * KnockoutView's rollback of one failed result PATCH: the failed game
 * (`pairingId` in round `roundId`) goes back to `previous`, the value it
 * showed before this entry's optimistic `optimistic`. Only that cell — the
 * optimistic values of other games whose PATCHes overlap stay on show (the
 * rule of result-entry.ts) — and only while it still shows `optimistic`: a
 * later entry of the same game keeps its value. Every other round keeps its
 * object. The next `router.refresh()` brings the server state either way.
 */
export function rollbackKnockoutResult<
  R extends { roundId: string; pairings: { id: string; result: string }[] },
>(allPairings: R[], roundId: string, pairingId: string, optimistic: string, previous: string): R[] {
  const cell = pairingResultCell<R>();
  return allPairings.map((rp) =>
    rp.roundId === roundId && cell.get(rp, pairingId) === optimistic ? cell.set(rp, pairingId, previous) : rp,
  );
}

/** KnockoutView's in-flight result entries per game: the value to roll back to and how many are pending. */
export type KoResultLedger = Map<string, { base: string; inFlight: number }>;

/**
 * Start of a KnockoutView result entry on game `pairingId`, before its
 * optimistic value goes on show. Returns the value a failure rolls back to:
 * the value on show (`shown`) when no other entry of this game is in
 * flight, otherwise that entry's base — the server's value, not the earlier
 * entry's optimistic one (two stacked entries that both fail end at the
 * server value, whichever fails first).
 */
export function beginKoResultEntry(ledger: KoResultLedger, pairingId: string, shown: string): string {
  const pending = ledger.get(pairingId);
  const base = pending ? pending.base : shown;
  ledger.set(pairingId, { base, inFlight: (pending?.inFlight ?? 0) + 1 });
  return base;
}

/**
 * End of a KnockoutView result entry on game `pairingId`: `saved` is its
 * value when the server accepted it (it becomes the base of the entries
 * still in flight), `null` when it failed. Returns the value to roll back to
 * (`rollbackKnockoutResult`'s `previous`; it only applies while the entry's
 * own optimistic value is still on show).
 */
export function settleKoResultEntry(ledger: KoResultLedger, pairingId: string, saved: string | null): string {
  const pending = ledger.get(pairingId) ?? { base: saved ?? "", inFlight: 1 };
  const base = saved ?? pending.base;
  if (pending.inFlight <= 1) ledger.delete(pairingId);
  else ledger.set(pairingId, { base, inFlight: pending.inFlight - 1 });
  return base;
}
