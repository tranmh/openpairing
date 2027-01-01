import { koGamesOfRound } from "@/lib/knockout/round-games";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  aggregateAcrossTiebreakChain,
  latestGamesBySlot,
  gamesForStage,
  generateKoRoundPairings,
  nextTiebreakStage,
  loserBracketHistory,
  planDoubleElimRounds,
  planGrandFinalAdvancement,
  resolveTiedResults,
  unplayedTiedSlots,
  type KoGrandFinalMode,
  type PrevDoubleElimRound,
} from "@/lib/knockout";
import type { DoubleElimDispatchOptions } from "@/lib/knockout/round-dispatch";
import { blockAnswer, koTiedAnswer, refusalAnswer } from "./block-answer";
import { loadKoContinuationBlock } from "./ko-continuation";
import type { RoundGenerationContext } from "./context";
import {
  loadKoTiebreakChain,
  loadPrevDoubleElimRound,
  type ChainRoundDb,
} from "./ko-chain";
import type { KoOpponentHistory } from "./knockout-individual";
import { planMissingLowerStart } from "./knockout-split-start";
import { startsSplit } from "@/lib/knockout/split-start";
import { persistGeneratedRound } from "./persist-round";
import { planBracketDecided } from "./bracket-decided";
import { koMatchRows } from "./knockout-individual";
import {
  makePlan,
  plannedRound,
  refused,
  type GenerationPlan,
  type PlannedPairing,
  type PlannedRound,
  type PlanResult,
} from "./plan";

/**
 * ─── KNOCKOUT (individual) — DOUBLE_ELIMINATION ──────
 *
 * Schema impact (no migration): `koBracketType` already exists on Round and
 * `koBracketSlot` / `koMatchNumber` on Pairing. This generator only starts
 * WRITING `koBracketType="LOSER"` / `"GRAND_FINAL"` rows; existing tournaments
 * won't have any so reads remain safe.
 *
 * If a winner-bracket grand final has just been COMPLETED, mark the tournament
 * COMPLETED. Otherwise: load the latest WINNER and (if it exists) the latest
 * LOSER round, walk any tiebreak chain back to its classical parent, aggregate,
 * dispatch via `planDoubleElimRounds`, and either create a tiebreak sub-round
 * (when matches are tied) or create the next bracket rounds.
 *
 * Only reached on non-first bracket rounds — the opening round is shared with
 * single elimination. Reads only: `persistDoubleElimRound` writes the plan.
 */
export async function planDoubleElimRound(
  ctx: RoundGenerationContext,
  koOpponentHistory: KoOpponentHistory,
): Promise<PlanResult> {
  const {
    id,
    tournament,
    activeStage,
    nextRoundNumber,
    byeResult,
  } = ctx;
  const noResults = () => refused(refusalAnswer(ctx, "noResultsToAdvance"));

  // ─── Final-stage handling ─────────────────────────
  // A GRAND_FINAL_RESET round only exists when GF1 went to a reset
  // under BRACKET_RESET mode; once it COMPLETEs, the tournament is
  // decided. Check it first because both GF and reset rounds carry
  // bracketType-specific advancement logic.
  const lastFinalStage = await db.round.findFirst({
    where: {
      tournamentId: id,
      koBracketType: { in: ["GRAND_FINAL", "GRAND_FINAL_RESET"] },
      status: "COMPLETED",
    },
    orderBy: { roundNumber: "desc" },
    include: { pairings: true },
  });

  if (lastFinalStage?.koBracketType === "GRAND_FINAL_RESET") {
    // Check the reset-round aggregate is decisive before completing.
    // A tied reset (e.g. both players drew under one of the playoff
    // formats) cannot crown a champion silently — surface for manual
    // resolution. Symmetric with the GF1 tied-match handling below.
    const { chain: resetChain } = await loadKoTiebreakChain(
      id,
      lastFinalStage as ChainRoundDb,
    );
    // A stored manual resolution (via /resolve-tied-match) turns a
    // tied reset decisive — without this the same tie 400s forever.
    const resetTail = resetChain[resetChain.length - 1];
    const resetResults = resolveTiedResults(
      aggregateAcrossTiebreakChain(
        resetChain.map((r) => ({
          roundNumber: r.roundNumber,
          koTiebreakStage: r.koTiebreakStage,
          pairings: r.pairings.map((p) => ({
            whitePlayerId: p.whitePlayerId,
            blackPlayerId: p.blackPlayerId,
            result: p.result,
            koBracketSlot: p.koBracketSlot,
            koMatchNumber: p.koMatchNumber,
            gameWeight: p.gameWeight,
          })),
        })),
      ),
      resetTail.koManualResolutions,
    );
    const resetMatch = resetResults[0];
    if (resetMatch && resetMatch.playerAScore === resetMatch.playerBScore) {
      return refused(koTiedAnswer(ctx, {
        // The UI stores the arbiter's pick against this round.
        roundNumber: resetTail.roundNumber,
        tiedMatches: [
          {
            bracketType: "GRAND_FINAL_RESET" as const,
            slotNumber: resetMatch.slotNumber,
            whitePlayerId: resetMatch.playerAId,
            blackPlayerId: resetMatch.playerBId,
          },
        ],
      }));
    }
    // The bracket is decided: that always completes the STAGE, and completes the
    // TOURNAMENT only when this stage is the pipeline's last one — see
    // `completeDecidedBracketStage`.
    return planBracketDecided(ctx);
  }

  if (lastFinalStage?.koBracketType === "GRAND_FINAL") {
    // Resolve mode (NULL → SINGLE_FINAL preserves pre-feature behavior).
    const mode: KoGrandFinalMode =
      (tournament.koGrandFinalMode as KoGrandFinalMode | null) ?? "SINGLE_FINAL";

    // Aggregate the GF result across any tiebreak chain rooted at this
    // round. The chain walker `loadKoTiebreakChain` requires the
    // bracketType-tail; for GF the tail IS the lastFinalStage row.
    const { chain: gfChain } = await loadKoTiebreakChain(id, lastFinalStage as ChainRoundDb);
    // A stored manual resolution (via /resolve-tied-match) turns a
    // tied grand final decisive — without this the same tie 400s
    // forever under the MANUAL policy.
    const gfTail = gfChain[gfChain.length - 1];
    const gfResults = resolveTiedResults(
      aggregateAcrossTiebreakChain(
        gfChain.map((r) => ({
          roundNumber: r.roundNumber,
          koTiebreakStage: r.koTiebreakStage,
          pairings: r.pairings.map((p) => ({
            whitePlayerId: p.whitePlayerId,
            blackPlayerId: p.blackPlayerId,
            result: p.result,
            koBracketSlot: p.koBracketSlot,
            koMatchNumber: p.koMatchNumber,
            gameWeight: p.gameWeight,
          })),
        })),
      ),
      gfTail.koManualResolutions,
    );
    const gfMatch = gfResults[0];
    if (!gfMatch) return noResults();

    // Identify LB champion = sole winner of the most recent COMPLETED
    // LOSER round. The other GF participant must be the WB champion.
    const loserLoaded = await loadPrevDoubleElimRound(id, "LOSER");
    let lbChampionId: string | null = null;
    if (loserLoaded) {
      const lm = loserLoaded.prev.matchResults[0];
      if (lm) {
        lbChampionId =
          lm.playerAScore > lm.playerBScore ? lm.playerAId : lm.playerBId;
      } else if (loserLoaded.prev.byeSlots[0]) {
        lbChampionId = loserLoaded.prev.byeSlots[0].playerId;
      }
    }
    if (!lbChampionId) return noResults();
    const wbChampionId =
      lbChampionId === gfMatch.playerAId ? gfMatch.playerBId : gfMatch.playerAId;

    const advance = planGrandFinalAdvancement(
      gfMatch,
      wbChampionId,
      lbChampionId,
      mode,
    );

    // GF aggregate ended tied → cannot decide a champion silently.
    // Surface for manual resolution. (Cascading the existing W/L
    // tiebreak chain to the GF itself is a follow-up.)
    if (advance.tiedMatch) {
      return refused(koTiedAnswer(ctx, {
        // The UI stores the arbiter's pick against this round.
        roundNumber: gfTail.roundNumber,
        tiedMatches: [
          {
            bracketType: "GRAND_FINAL" as const,
            slotNumber: advance.tiedMatch.slotNumber,
            whitePlayerId: advance.tiedMatch.playerAId,
            blackPlayerId: advance.tiedMatch.playerBId,
          },
        ],
      }));
    }

    if (advance.tournamentComplete) {
      // The bracket is decided: that always completes the STAGE, and completes the
      // TOURNAMENT only when this stage is the pipeline's last one — see
      // `completeDecidedBracketStage`.
      return planBracketDecided(ctx);
    }

    if (advance.resetRound) {
      // A grand-final participant withdrew before the reset (follow-up
      // F-A7): no reset with an empty side. The other one takes the title
      // by walkover (both withdrawn: nobody does, bracket-ranking.ts); the
      // bracket is decided.
      const resetIds = advance.resetRound.slots.flatMap((s) => (s.playerId ? [s.playerId] : []));
      const withdrawnFinalists = await db.player.count({
        where: { tournamentId: id, id: { in: resetIds }, active: false },
      });
      if (withdrawnFinalists > 0) return planBracketDecided(ctx);

      const koRound = generateKoRoundPairings(
        advance.resetRound.slots,
        koGamesOfRound(tournament, { koBracketType: "GRAND_FINAL_RESET" }),
        koOpponentHistory,
      );
      return makePlan("knockout-double-elim", "reset", nextRoundNumber, [
        plannedRound(
          nextRoundNumber,
          { koBracketType: "GRAND_FINAL_RESET", koRoundIndex: 0 },
          koMatchRows(koRound.matches, byeResult),
        ),
      ]);
    }

    // Fallthrough should not happen — defensive.
    return noResults();
  }

  const winnerLoaded = await loadPrevDoubleElimRound(id, "WINNER");
  if (!winnerLoaded) {
    return refused(refusalAnswer(ctx, "noCompletedRoundToAdvance"));
  }
  const loserLoaded = await loadPrevDoubleElimRound(id, "LOSER");

  const prevWinnerInputRaw = winnerLoaded.prev;
  const prevLoserInput = loserLoaded?.prev ?? null;

  // What the bracket rows alone do not say: who withdrew (not paired again,
  // FINDING-07) and who had a loser-bracket bye already (FINDING-06).
  const splitStart = startsSplit(tournament);
  const dispatchOptions = await loadDoubleElimDispatchOptions(id, splitStart, tournament.koDropTogether);

  // The loser bracket's own first round is gone (deleted alone): it comes back
  // before anything else, else its starters would be out without a game.
  if (splitStart && !prevLoserInput) return planMissingLowerStart(ctx);

  // Each W-bracket round drops its losers into one L-bracket "intake"
  // round. After all `koTotalRounds` intakes (L-rounds at indices
  // 0..koTotalRounds-1), the W-bracket has no more droppers and the
  // L-bracket continues with pure consolidation followed by the grand
  // final. Without this guard the route reads the same completed
  // W-final on every "advance" call and re-injects its loser into
  // the next L-round, producing an endless rematch loop.
  const koTotalRounds = tournament.koTotalRounds ?? 0;
  const winnerConsumed =
    prevLoserInput !== null &&
    koTotalRounds > 0 &&
    prevLoserInput.roundIndex - (splitStart ? 1 : 0) >= koTotalRounds - 1;

  let prevWinnerInput = prevWinnerInputRaw;
  if (winnerConsumed) {
    const finalMatch = prevWinnerInputRaw.matchResults[0];
    let championId: string | null = null;
    if (finalMatch) {
      championId =
        finalMatch.playerAScore > finalMatch.playerBScore
          ? finalMatch.playerAId
          : finalMatch.playerBId;
    } else if (prevWinnerInputRaw.byeSlots[0]) {
      championId = prevWinnerInputRaw.byeSlots[0].playerId;
    }
    if (championId) {
      // Carry the W-champion as an idle bye-slot. planDoubleElimRounds
      // detects (matchResults=[], one bye-slot survivor) as
      // "winnerIdleAtChampion" and either continues the L-bracket
      // alone or, when L reduces to one, schedules the grand final.
      prevWinnerInput = {
        ...prevWinnerInputRaw,
        matchResults: [],
        byeSlots: [{ slotNumber: 1, playerId: championId }],
      };
    }
  }

  // The loser bracket is behind the winner bracket (altbach-day FINDING-10):
  // the loser round taking in the losers of winner round l + 1 is missing —
  // deleted alone while its winner twin stayed, or a winner round made by
  // hand without it. Advancing from the latest rounds would drop those
  // losers for good after one loss; the missing loser round comes first.
  const behind = await planMissingLoserRound(ctx, koOpponentHistory, winnerLoaded.prev.roundIndex, prevLoserInput, dispatchOptions);
  if (behind) return behind;

  const totalResults =
    prevWinnerInput.matchResults.length +
    prevWinnerInput.byeSlots.length +
    (prevLoserInput?.matchResults.length ?? 0) +
    (prevLoserInput?.byeSlots.length ?? 0);
  if (totalResults === 0) return noResults();

  const dispatch = planDoubleElimRounds(prevWinnerInput, prevLoserInput, dispatchOptions);

  // ─── Tied matches → cascade into a tiebreak sub-round ─────
  // For DOUBLE_ELIMINATION, ties can occur in either the W- or
  // L-bracket. We schedule one tiebreak sub-round per tied bracket;
  // its koBracketType matches the bracket of the tied match, and
  // its koParentRoundNumber points back to that bracket's chain
  // tail (the most recent COMPLETED chain round) so the next
  // dispatch picks up the aggregated chain via loadPrevDoubleElimRound.
  const winnerTied = dispatch.winnerTiedMatches;
  const loserTied = dispatch.loserTiedMatches;
  const hasTies = winnerTied.length > 0 || loserTied.length > 0;
  if (hasTies) {
    const stageWinner = winnerTied.length > 0
      ? nextTiebreakStage(
          winnerLoaded.chain[winnerLoaded.chain.length - 1].koTiebreakStage as never,
          tournament.koTiebreakPolicy,
        )
      : null;
    const stageLoser = loserTied.length > 0
      ? nextTiebreakStage(
          loserLoaded!.chain[loserLoaded!.chain.length - 1].koTiebreakStage as never,
          tournament.koTiebreakPolicy,
        )
      : null;
    // Either bracket exhausted its policy chain → bail to manual.
    // Surface ONE bracket at a time, carrying the roundNumber of its
    // chain tail: /resolve-tied-match stores the arbiter's pick on
    // that round, where loadPrevDoubleElimRound picks it up on the
    // next generate (resolveTiedResults). Mixing both brackets in a
    // single response would make the UI store loser-bracket picks on
    // the winner-bracket round (slot numbers collide across
    // brackets); resolving iteratively is loss-free because every
    // generate re-evaluates both brackets from scratch.
    // A double forfeit (no game played, 0–0) is no sporting tie: no
    // tiebreak game, the arbiter decides who goes through (D4 Q4).
    const winnerUnplayed = unplayedTiedSlots(winnerTied.map((m) => m.slotNumber), latestGamesBySlot(winnerLoaded.chain));
    const loserUnplayed = loserLoaded
      ? unplayedTiedSlots(loserTied.map((m) => m.slotNumber), latestGamesBySlot(loserLoaded.chain))
      : new Set<number>();
    if (winnerTied.length > 0 && (stageWinner === null || winnerUnplayed.size > 0)) {
      return refused(koTiedAnswer(ctx, {
        roundNumber:
          winnerLoaded.chain[winnerLoaded.chain.length - 1].roundNumber,
        tiedMatches: (stageWinner === null ? winnerTied : winnerTied.filter((m) => winnerUnplayed.has(m.slotNumber))).map((m) => ({
          bracketType: "WINNER" as const,
          slotNumber: m.slotNumber,
          whitePlayerId: m.playerAId,
          blackPlayerId: m.playerBId,
        })),
      }, { doubleForfeit: winnerUnplayed.size > 0 }));
    }
    if (loserTied.length > 0 && (stageLoser === null || loserUnplayed.size > 0)) {
      return refused(koTiedAnswer(ctx, {
        roundNumber:
          loserLoaded!.chain[loserLoaded!.chain.length - 1].roundNumber,
        tiedMatches: (stageLoser === null ? loserTied : loserTied.filter((m) => loserUnplayed.has(m.slotNumber))).map((m) => ({
          bracketType: "LOSER" as const,
          slotNumber: m.slotNumber,
          whitePlayerId: m.playerAId,
          blackPlayerId: m.playerBId,
        })),
      }, { doubleForfeit: loserUnplayed.size > 0 }));
    }

    // Tiebreak sub-rounds — one per bracket that has ties. Sub-round
    // colours follow the same alternation rule used by the single-elim
    // cascade: g1 white = parent g1 white.
    const buckets: Array<{
      bracket: "WINNER" | "LOSER";
      tied: typeof winnerTied;
      stage: NonNullable<typeof stageWinner>;
      chain: ChainRoundDb[];
    }> = [];
    if (winnerTied.length > 0 && stageWinner !== null) {
      buckets.push({
        bracket: "WINNER",
        tied: winnerTied,
        stage: stageWinner,
        chain: winnerLoaded.chain,
      });
    }
    if (loserTied.length > 0 && stageLoser !== null) {
      buckets.push({
        bracket: "LOSER",
        tied: loserTied,
        stage: stageLoser,
        chain: loserLoaded!.chain,
      });
    }

    const rounds: PlannedRound[] = [];
    let rn = nextRoundNumber;
    for (const b of buckets) {
      const games = gamesForStage(b.stage);
      const tiedSlotsSet = new Set(b.tied.map((m) => m.slotNumber));
      // Anchor pairings come from the chain head (the classical
      // parent), so the colour identity matches the original
      // first game even after several tiebreak stages.
      const head = b.chain[0];
      const tail = b.chain[b.chain.length - 1];
      const anchorBySlot = new Map<
        number,
        { whitePlayerId: string; blackPlayerId: string }
      >();
      for (const p of head.pairings) {
        if (
          p.koBracketSlot === null ||
          p.blackPlayerId === null ||
          !tiedSlotsSet.has(p.koBracketSlot)
        )
          continue;
        if (!anchorBySlot.has(p.koBracketSlot)) {
          anchorBySlot.set(p.koBracketSlot, {
            whitePlayerId: p.whitePlayerId,
            blackPlayerId: p.blackPlayerId,
          });
        }
      }

      const rows: PlannedPairing[] = [];
      let board = 1;
      for (const slot of b.tied.map((m) => m.slotNumber)) {
        const ident = anchorBySlot.get(slot);
        if (!ident) continue;
        for (let g = 1; g <= games; g++) {
          const aIsWhite = g % 2 === 1;
          rows.push({
            boardNumber: board++,
            whitePlayerId: aIsWhite ? ident.whitePlayerId : ident.blackPlayerId,
            blackPlayerId: aIsWhite ? ident.blackPlayerId : ident.whitePlayerId,
            result: "NOT_PLAYED",
            koBracketSlot: slot,
            koMatchNumber: g,
          });
        }
      }
      rounds.push(
        plannedRound(
          rn,
          {
            koBracketType: b.bracket,
            koRoundIndex: head.koRoundIndex,
            koTiebreakStage: b.stage,
            koParentRoundNumber: tail.roundNumber,
          },
          rows,
        ),
      );
      rn++;
    }
    return makePlan("knockout-double-elim", "tiebreak", nextRoundNumber, rounds);
  }

  // Rounds made by hand: advance only from a layout the dispatcher can read
  // (every participant still in the bracket in the latest winner / loser
  // round, a power of two on the winner side); otherwise KO_MANUAL_LAYOUT
  // says the next rounds have to be made by hand too.
  const layout = await loadKoContinuationBlock({
    tournamentId: id,
    stageId: activeStage.id,
    team: false,
    doubleElim: true,
    koTotalRounds: tournament.koTotalRounds,
  });
  if (layout) return refused(blockAnswer(layout, id, ctx.t));

  if (dispatch.tournamentComplete) {
    // The bracket is decided: that always completes the STAGE, and completes the
    // TOURNAMENT only when this stage is the pipeline's last one — see
    // `completeDecidedBracketStage`.
    return planBracketDecided(ctx);
  }

  if (dispatch.rounds.length === 0) return noResults();

  // Carry-forward byes (slots from planned round that have null opponents in
  // slot resolution): generateKoRoundPairings already emits matches only for
  // paired slots, so bye-only slots come from resolveByes — but here all
  // dispatched slots have player ids, so we get a full set of matches.
  let rn = nextRoundNumber;
  const rounds = dispatch.rounds.map((planned) => {
    const koRound = generateKoRoundPairings(
      planned.slots,
      koGamesOfRound(tournament, { koBracketType: planned.bracketType, koRoundIndex: planned.roundIndex }),
      koOpponentHistory,
    );
    return plannedRound(
      rn++,
      { koBracketType: planned.bracketType, koRoundIndex: planned.roundIndex },
      koMatchRows(koRound.matches, byeResult),
    );
  });
  return makePlan("knockout-double-elim", "advance", nextRoundNumber, rounds);
}

/**
 * Withdrawn players, loser-bracket rests so far and who played a loser-bracket
 * game (a dropper with only bye rows there is still waiting), for
 * `planDoubleElimRounds` (`loserBracketHistory`).
 */
async function loadDoubleElimDispatchOptions(tournamentId: string, splitStart: boolean, dropTogether: boolean): Promise<DoubleElimDispatchOptions> {
  const [withdrawnRows, loserRows] = await Promise.all([
    db.player.findMany({ where: { tournamentId, active: false }, select: { id: true } }),
    db.pairing.findMany({
      where: { round: { tournamentId, koBracketType: "LOSER" } },
      select: { whitePlayerId: true, blackPlayerId: true, round: { select: { roundNumber: true } } },
    }),
  ]);
  const history = loserBracketHistory(
    loserRows.map((row) => ({ roundNumber: row.round.roundNumber, white: row.whitePlayerId, black: row.blackPlayerId })),
    splitStart,
    dropTogether,
  );
  return { withdrawn: new Set(withdrawnRows.map((p) => p.id)), ...history, splitStart, dropTogether };
}

/**
 * The loser round a deleted (or never made) round left out, or null when the
 * loser bracket is level with the winner bracket. Winner round `w` is the
 * latest completed; the loser bracket is level when its latest completed
 * round is `w - 1` (it took in the losers of winner round `w - 1`; the losers
 * of `w` go into the next one). When it is behind, the loser round `l + 1`
 * is planned on its own from the losers of winner round `l + 1` and the
 * survivors of loser round `l`; the winner bracket waits one generation.
 * With a split start the loser bracket is one round ahead (loser round
 * `l + 1` takes in the losers of winner round `l`).
 */
async function planMissingLoserRound(
  ctx: RoundGenerationContext,
  koOpponentHistory: KoOpponentHistory,
  winnerIndex: number,
  prevLoser: PrevDoubleElimRound | null,
  dispatchOptions: DoubleElimDispatchOptions,
): Promise<PlanResult | null> {
  const { id, tournament, nextRoundNumber, byeResult } = ctx;
  const loserIndex = prevLoser?.roundIndex ?? -1;
  const koTotalRounds = tournament.koTotalRounds ?? 0;
  /** The winner round whose losers the next loser round takes in. */
  const feederIndex = loserIndex + 1 - (dispatchOptions.splitStart ? 1 : 0);
  if (feederIndex >= winnerIndex || feederIndex >= koTotalRounds) return null;

  const feeder = await loadPrevDoubleElimRound(id, "WINNER", feederIndex);
  if (!feeder) return null;
  const dispatch = planDoubleElimRounds(feeder.prev, prevLoser, dispatchOptions);
  // A level match: the normal dispatch below reports it with its round.
  if (dispatch.winnerTiedMatches.length > 0 || dispatch.loserTiedMatches.length > 0) return null;
  const missing = dispatch.rounds.find((r) => r.bracketType === "LOSER");
  if (!missing) return null;

  const koRound = generateKoRoundPairings(missing.slots, koGamesOfRound(tournament, { koBracketType: "LOSER", koRoundIndex: missing.roundIndex }), koOpponentHistory);
  return makePlan("knockout-double-elim", "advance", nextRoundNumber, [
    plannedRound(
      nextRoundNumber,
      { koBracketType: "LOSER", koRoundIndex: missing.roundIndex },
      koMatchRows(koRound.matches, byeResult),
    ),
  ]);
}

/** Write a double-elimination plan: the reset round, tiebreak sub-rounds or the next bracket rounds. */
export async function persistDoubleElimRound(
  ctx: RoundGenerationContext,
  plan: GenerationPlan,
): Promise<NextResponse> {
  // The Tournament step is `markStageActive` (global lock order,
  // src/lib/rounds/lock.ts): a rounds DELETE of the round this one follows on
  // meets this generation at the Tournament row
  // (src/lib/stages/stage-status.ts). Covers the reset round, the tiebreak
  // sub-rounds and the next bracket rounds (one transaction for all three
  // plan variants).
  const mode =
    plan.variant === "tiebreak"
      ? "knockout-double-elim-tiebreak"
      : plan.variant === "reset"
        ? "knockout-double-elim-reset"
        : "knockout-double-elim";
  const persisted = await persistGeneratedRound(ctx, plan.rounds, {
    placeholder: { kind: "discardLeftover" },
    tournamentStep: { kind: "none" },
    // Difference to verify (entropy round 2): no withdrawn re-check — accepted: round 1 is covered by markStageActive's roundOneSeatsAny, a later round has only a millisecond window.
    recheckWithdrawn: "none",
    publish: "open",
    // Difference to verify (entropy round 2): no startingOrder — harmless: the override exists only for round 1, never created here (this round follows an earlier bracket round).
    audit: { meta: { mode }, startingOrder: false },
  });
  const created = persisted.rounds;

  if (plan.variant === "tiebreak") {
    const tbCreated = created.map((r) => ({
      id: r.id,
      roundNumber: r.roundNumber,
      status: r.status,
      koBracketType: r.koBracketType,
      koTiebreakStage: r.koTiebreakStage,
      koParentRoundNumber: r.koParentRoundNumber,
    }));
    return NextResponse.json(tbCreated, { status: 201 });
  }

  const rounds = created.map((r) => ({
    id: r.id,
    roundNumber: r.roundNumber,
    status: r.status,
    koBracketType: r.koBracketType,
  }));
  return NextResponse.json(rounds, { status: 201 });
}
