import { koGamesOfRound } from "@/lib/knockout/round-games";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  advancePlayers as advanceKoPlayers,
  aggregateAcrossTiebreakChain,
  armageddonSlots,
  latestGamesBySlot,
  applyManualResolutions,
  withdrawnTieWalkovers,
  unplayedTiedSlots,
  buildOpponentHistory,
  createThirdPlaceSlots,
  gamesForStage,
  generateBracketFromPlayerIds,
  generateKoRoundPairings,
  nextPowerOf2,
  nextTiebreakStage,
  resolveByes,
  seedPlayers as seedKoPlayers,
  toKoSeedingPlayers,
} from "@/lib/knockout";
import { individualBracketRounds, undecidedMatches } from "@/lib/knockout/bracket-ranking";
import { blockAnswer, koTiedAnswer, refusalAnswer } from "./block-answer";
import { planBracketDecided } from "./bracket-decided";
import { loadKoContinuationBlock } from "./ko-continuation";
import { loadKoTiebreakChain, type ChainRoundDb } from "./ko-chain";
import type { KoTiebreakStage } from "@/generated/prisma/client";
import type { RoundGenerationContext } from "./context";
import type { KnockoutContext } from "./knockout";
import { planDoubleElimRound } from "./knockout-double-elim";
import { planSplitStart, splitOrder } from "./knockout-split-start";
import { startsSplit } from "@/lib/knockout/split-start";
import { planGroupBrackets, planNextGroupRound } from "./knockout-groups";
import { groupsToPair } from "./wam";
import { persistGeneratedRound } from "./persist-round";
import { matchOrder } from "@/lib/match-format/match";
import {
  makePlan,
  plannedRound,
  refused,
  type GenerationPlan,
  type PlannedPairing,
  type PlanResult,
} from "./plan";

export type KoOpponentHistory = ReturnType<typeof buildOpponentHistory>;

/** A KO round's match rows: games of every match, a bye row for a missing opponent. */
export function koMatchRows(
  matches: readonly {
    boardNumber: number;
    whitePlayerId: string;
    blackPlayerId: string | null;
    slotNumber: number;
    matchNumber: number;
  }[],
  byeResult: PlannedPairing["result"],
): PlannedPairing[] {
  return matches.map((match) => ({
    boardNumber: match.boardNumber,
    whitePlayerId: match.whitePlayerId,
    blackPlayerId: match.blackPlayerId,
    result: match.blackPlayerId ? "NOT_PLAYED" : byeResult,
    koBracketSlot: match.slotNumber,
    koMatchNumber: match.matchNumber,
  }));
}

/**
 * ─── KNOCKOUT (individual) ──────────────────────────
 *
 * Loads the active field and the colour-balance history, then dispatches to one
 * of three paths: open the bracket, advance a DOUBLE_ELIMINATION bracket (own
 * module), or advance a single-elimination bracket (including its tiebreak
 * cascade and optional 3rd-place match). Reads only: the rounds are written
 * by `persistIndividualKnockoutRound`.
 */
export async function planIndividualKnockoutRound(
  ctx: RoundGenerationContext,
  koCtx: KnockoutContext,
): Promise<PlanResult> {
  const {
    id,
    tournament,
    activeStage,
    isMultiStage,
    nextRoundNumber,
    byeResult,
  } = ctx;
  const { isDoubleElim, stageSeededSlots, isFirstKoRound } = koCtx;

  const players = await db.player.findMany({
    where: { tournamentId: id, active: true },
    orderBy: { startingRank: "asc" },
    select: {
      id: true,
      name: true,
      title: true,
      ratingNational: true,
      ratingInternational: true,
      ratingNationalAtStart: true,
      ratingInternationalAtStart: true,
      startingRank: true,
      group: true,
    },
  });
  if (players.length < 2) {
    return refused(refusalAnswer(ctx, "minTwoActivePlayersRequired"));
  }

  // Bug 6b: opponent color-balance history for rematches.
  //
  // In DOUBLE_ELIMINATION the same two players can meet twice (a
  // WB loser drops into the LB and may face an earlier WB
  // opponent again, or the WB/LB champions meet again in a
  // BRACKET_RESET grand final). Without this map, color is decided
  // purely by slot position and the rematch can give a player the
  // same color as last time. With it, generateKoRoundPairings
  // assigns white to whoever has played more BLACKS against this
  // specific opponent so far. R1 has no priors → empty map →
  // identical to pre-fix slot-based behavior.
  //
  // We load *all* non-bye pairings for this tournament (cheap:
  // bounded by koTotalRounds × players/2). Filtering by round
  // status would mis-handle in-flight tiebreak sub-rounds; the
  // history map only sums whites, so re-counting an unfinished
  // game is harmless because both directions still balance.
  const priorKoPairings = await db.pairing.findMany({
    where: {
      // Multi-stage: colors balance within the bracket only — see the
      // team-KO counterpart. Unchanged for single-stage KO.
      round: isMultiStage
        ? { tournamentId: id, stageId: activeStage.id }
        : { tournamentId: id },
      blackPlayerId: { not: null },
    },
    select: { whitePlayerId: true, blackPlayerId: true },
  });
  const koOpponentHistory = buildOpponentHistory(priorKoPairings);

  // A 1-against-1 match: the two players, White of game 1 first.
  if (isFirstKoRound && tournament.isMatch) {
    if (players.length !== 2) return refused(refusalAnswer(ctx, "matchNeedsTwoPlayers"));
    const [white, black] = matchOrder(players.map((p) => p.id), tournament.matchFirstWhite);
    const slots = generateBracketFromPlayerIds([white, black]);
    const games = koGamesOfRound({ ...tournament, koTotalRounds: 1 }, { koRoundIndex: 0 });
    return makePlan(
      "knockout-individual",
      "first",
      nextRoundNumber,
      [plannedRound(nextRoundNumber, { koBracketType: "WINNER", koRoundIndex: 0 }, koMatchRows(generateKoRoundPairings(slots, games).matches, byeResult))],
      { koTotalRounds: 1 },
    );
  }

  if (isFirstKoRound) {
    // First round: seed players and generate initial bracket
    const playerIds = new Set(players.map((p) => p.id));
    // Stage-seeded rosters are filtered against the ACTIVE player list, so
    // a qualifier who withdrew between the transition and the bracket
    // simply leaves a gap that `resolveByes` turns into a bye — the same
    // treatment a non-power-of-two field gets.
    const stageOrderedPlayerIds = stageSeededSlots
      .map((slot) => slot.playerId)
      .filter((pid): pid is string => pid !== null && playerIds.has(pid));
    const stageSeeded = stageOrderedPlayerIds.length > 0;

    // Seeding rating + the starting-order key as BY_RATING tie-break.
    const koPlayers = toKoSeedingPlayers(players, tournament.sortingDisplay, {
      unratedHandling: tournament.unratedHandling,
      unratedDefaultRating: tournament.unratedDefaultRating,
    });

    // Stage-seeded: the StageSlot order IS the seed order (1 v N, 2 v N-1,
    // ... via `generateBracketFromPlayerIds`, whose array order is the
    // seeding). Otherwise: today's tournament-level seeding method over the
    // whole active field (RANDOM is drawn here, so a preview shows the draw).
    if (ctx.groupKnockout) {
      const grouped = groupsToPair(ctx, players);
      if ("refusal" in grouped) return grouped.refusal;
      // By rating, per group.
      const seeds = seedKoPlayers(koPlayers, "BY_RATING").map((p) => p.playerId);
      return planGroupBrackets(ctx, grouped.groups.map((g) => seeds.filter((pid) => g.playerIds.includes(pid))));
    }
    const orderedPlayerIds = stageSeeded
      ? stageOrderedPlayerIds
      : seedKoPlayers(
          koPlayers,
          tournament.koSeedingMethod ?? "BY_RATING",
        ).map((p) => p.playerId);
    if (orderedPlayerIds.length < 2) {
      return refused(refusalAnswer(ctx, "minTwoActivePlayersRequired"));
    }
    // Double elimination with a split start: both brackets open side by side.
    if (isDoubleElim && startsSplit(tournament)) {
      const chosen = await db.player.findMany({ where: { tournamentId: id, active: true }, select: { id: true, koBracket: true } });
      return planSplitStart(ctx, splitOrder(chosen, orderedPlayerIds, stageSeeded ? null : koPlayers, tournament.koSeedingMethod, tournament.koUpperStartCount ?? null));
    }
    const bracketSlots = generateBracketFromPlayerIds(orderedPlayerIds);
    const { playableSlots, byeAdvancers } = resolveByes(bracketSlots);
    // See KNOCKOUT_TEAM R1 for rationale. N is the bracket's field:
    // the qualifier count for a stage-seeded KO, the whole active field
    // for a stage-0 one.
    const koTotalRounds = Math.max(1, Math.log2(nextPowerOf2(orderedPlayerIds.length)));
    const koRound = generateKoRoundPairings(playableSlots, koGamesOfRound({ ...tournament, koTotalRounds }, { koRoundIndex: 0 }));

    // The matches, then the bye pairings (auto-advance).
    const rows = koMatchRows(koRound.matches, byeResult);
    let boardNum = koRound.matches.length + 1;
    for (const advancer of byeAdvancers) {
      rows.push({
        boardNumber: boardNum++,
        whitePlayerId: advancer.playerId!,
        blackPlayerId: null,
        result: byeResult,
        koBracketSlot: advancer.slotNumber,
        koMatchNumber: 1,
      });
    }
    return makePlan(
      "knockout-individual",
      "first",
      nextRoundNumber,
      [plannedRound(nextRoundNumber, { koBracketType: "WINNER", koRoundIndex: 0 }, rows)],
      { koTotalRounds },
    );
  } else if (isDoubleElim) {
    return planDoubleElimRound(ctx, koOpponentHistory);
  } else {
    // Subsequent rounds: advance winners + bye advancers from previous
    // chain. The "chain tail" is the latest COMPLETED winner-bracket
    // round; if it's a tiebreak child (koTiebreakStage set), walk back
    // via koParentRoundNumber to the classical parent and aggregate
    // scores across the whole chain.
    const tail = await db.round.findFirst({
      where: { tournamentId: id, status: "COMPLETED", koBracketType: "WINNER" },
      orderBy: { roundNumber: "desc" },
      include: { pairings: true },
    });
    if (!tail) {
      return refused(refusalAnswer(ctx, "noCompletedRoundToAdvance"));
    }

    // Walk back to the classical parent, collecting every chain round
    // along the way (parent first, deepest child last).
    let chainHead = tail;
    while (chainHead.koParentRoundNumber !== null) {
      const parent = await db.round.findUnique({
        where: {
          tournamentId_roundNumber: {
            tournamentId: id,
            roundNumber: chainHead.koParentRoundNumber,
          },
        },
        include: { pairings: true },
      });
      if (!parent) break;
      chainHead = parent;
    }
    const chainRounds: typeof tail[] = [];
    {
      // Re-walk forward from the parent collecting every COMPLETED
      // child whose koParentRoundNumber points back to this branch.
      chainRounds.push(chainHead);
      let cursor = chainHead;
      // Iteratively append children (a chain is at most parent →
      // RAPID → BLITZ → ARMAGEDDON: 4 nodes max).
      for (let depth = 0; depth < 8; depth++) {
        const child = await db.round.findFirst({
          where: {
            tournamentId: id,
            status: "COMPLETED",
            koParentRoundNumber: cursor.roundNumber,
            koTiebreakStage: { not: null },
          },
          orderBy: { roundNumber: "asc" },
          include: { pairings: true },
        });
        if (!child) break;
        chainRounds.push(child);
        cursor = child;
      }
    }

    const prevRound = chainRounds[chainRounds.length - 1];

    // Separate actual matches from bye pairings — byes stay in the
    // PARENT round; tiebreak children only contain tied slots.
    const byePairings = chainHead.pairings.filter(
      (p) => p.blackPlayerId === null && p.koBracketSlot !== null,
    );

    const matchResults = aggregateAcrossTiebreakChain(
      chainRounds.map((r) => ({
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
    );

    if (matchResults.length === 0 && byePairings.length === 0) {
      return refused(refusalAnswer(ctx, "noResultsToAdvance"));
    }

    const advanced = advanceKoPlayers(matchResults, {
      armageddon: armageddonSlots(chainRounds),
    });

    // Apply any manual resolutions the arbiter recorded against the
    // tail round (via /resolve-tied-match). Converts each tied match
    // into a decisive one and drops it from `tiedMatches`.
    if (prevRound.koManualResolutions) {
      applyManualResolutions(advanced, prevRound.koManualResolutions);
    }
    // A level match with a withdrawn player: the other one advances by
    // walkover; no tiebreak game is paired with a withdrawn player.
    const activeIds = new Set(players.map((p) => p.id));
    applyManualResolutions(
      advanced,
      withdrawnTieWalkovers(
        advanced.tiedMatches,
        (m) => ({ slotNumber: m.slotNumber, aId: m.playerAId, bId: m.playerBId }),
        (pid) => !activeIds.has(pid),
      ),
    );

    // A 1-against-1 match that may end level: no tiebreak, both share the first place.
    if (advanced.tiedMatches.length > 0 && tournament.isMatch && tournament.koTiebreakPolicy === "DRAW") return planBracketDecided(ctx);

    if (advanced.tiedMatches.length > 0) {
      // Auto-tiebreak: if the policy chain has a next stage, create a
      // tiebreak sub-round for the tied matches only and bail; the
      // arbiter clicks "Generate next round" again after it's played.
      const next = nextTiebreakStage(
        prevRound.koTiebreakStage,
        tournament.koTiebreakPolicy,
      );
      // A double forfeit (no game played, 0–0) is no sporting tie: no
      // tiebreak game; the arbiter decides who goes through (D4 Q4).
      const unplayed = unplayedTiedSlots(
        advanced.tiedMatches.map((m) => m.slotNumber),
        latestGamesBySlot(chainRounds),
      );
      if (next === null || unplayed.size > 0) {
        const answered =
          next === null ? advanced.tiedMatches : advanced.tiedMatches.filter((m) => unplayed.has(m.slotNumber));
        return refused(koTiedAnswer(ctx, {
          roundNumber: prevRound.roundNumber,
          tiedMatches: answered.map((m) => ({
            slotNumber: m.slotNumber,
            // playerA/playerB are the game-1 white/black players,
            // so the wire shape matches what the UI hydrates.
            whitePlayerId: m.playerAId,
            blackPlayerId: m.playerBId,
          })),
        }, { doubleForfeit: unplayed.size > 0 }));
      }

      const games = gamesForStage(next);
      const tiedSlots = advanced.tiedMatches.map((m) => m.slotNumber);
      const tiedSlotsSet = new Set(tiedSlots);

      // For each tied slot, look up the parent round's first-game
      // pairing to preserve color identity (g1 of the tiebreak block
      // gets the same white player as g1 of the parent classical match).
      const parentPairingsBySlot = new Map<
        number,
        { whitePlayerId: string; blackPlayerId: string }
      >();
      for (const p of chainHead.pairings) {
        if (
          p.koBracketSlot === null ||
          p.blackPlayerId === null ||
          !tiedSlotsSet.has(p.koBracketSlot)
        )
          continue;
        if (!parentPairingsBySlot.has(p.koBracketSlot)) {
          parentPairingsBySlot.set(p.koBracketSlot, {
            whitePlayerId: p.whitePlayerId,
            blackPlayerId: p.blackPlayerId,
          });
        }
      }

      const rows: PlannedPairing[] = [];
      for (const slot of tiedSlots) {
        const ident = parentPairingsBySlot.get(slot);
        if (!ident) continue;
        for (let g = 1; g <= games; g++) {
          // Alternate colors per game; g1 white = parent g1 white.
          const aIsWhite = g % 2 === 1;
          rows.push({
            boardNumber: 1,
            whitePlayerId: aIsWhite ? ident.whitePlayerId : ident.blackPlayerId,
            blackPlayerId: aIsWhite ? ident.blackPlayerId : ident.whitePlayerId,
            result: "NOT_PLAYED",
            koBracketSlot: slot,
            koMatchNumber: g,
          });
        }
      }
      return makePlan(
        "knockout-individual",
        "tiebreak",
        nextRoundNumber,
        [
          plannedRound(
            nextRoundNumber,
            {
              koBracketType: "WINNER",
              koRoundIndex: prevRound.koRoundIndex,
              koTiebreakStage: next,
              koParentRoundNumber: prevRound.roundNumber,
            },
            rows,
          ),
        ],
        { stage: next, games },
      );
    }

    // A bracket with rounds made by hand advances only from a layout the
    // advancement can read; otherwise the next rounds are made by hand too
    // (KO_MANUAL_LAYOUT, class ii). Brackets without hand-placed rows skip it.
    const layout = await loadKoContinuationBlock({
      tournamentId: id,
      stageId: activeStage.id,
      team: false,
      doubleElim: false,
      koTotalRounds: tournament.koTotalRounds,
    });
    if (layout) return refused(blockAnswer(layout, id, ctx.t));

    if (ctx.groupKnockout) {
      const active = (pid: string) => (activeIds.has(pid) ? pid : null);
      const winners = new Map(advanced.winnersBySlot.map((w) => [w.slotNumber, w.winnerId]));
      return planNextGroupRound(ctx, {
        roundIndex: prevRound.koRoundIndex ?? 0,
        through: [
          ...byePairings.map((bp) => ({ slot: bp.koBracketSlot!, playerId: active(bp.whitePlayerId) })),
          ...advanced.winnersBySlot.map((w) => ({ slot: w.slotNumber, playerId: active(w.winnerId) })),
        ],
        losers: matchResults.flatMap((m) => {
          const winner = winners.get(m.slotNumber);
          return winner === undefined ? [] : [{ slot: m.slotNumber, playerId: active(winner === m.playerAId ? m.playerBId : m.playerAId) }];
        }),
        history: koOpponentHistory,
        openThirdPlace: () => planThirdPlaceTiebreak(ctx, activeIds),
      });
    }

    const { losers } = advanced;

    // Merge match winners with bye advancers into a unified next round
    // Reconstruct the next round template: bye advancers occupy their
    // bracket positions, match winners fill the remaining slots.
    // Sort all by koBracketSlot to preserve bracket structure.
    // NOTE: use `winnersBySlot` (explicit slot attribution), never zip
    // `winners[i]` against `matchResults[i]` — manually resolved tied
    // matches are appended at the END of `winners`, which would shift
    // every later winner onto the wrong bracket slot.
    const allAdvancers: { playerId: string; originalSlot: number }[] = [];

    for (const bp of byePairings) {
      allAdvancers.push({ playerId: bp.whitePlayerId, originalSlot: bp.koBracketSlot! });
    }
    for (const w of advanced.winnersBySlot) {
      allAdvancers.push({
        playerId: w.winnerId,
        originalSlot: w.slotNumber,
      });
    }

    // Sort by original slot to maintain bracket ordering
    allAdvancers.sort((a, b) => a.originalSlot - b.originalSlot);

    // Build next round slots. A withdrawn advancer is not paired again
    // (altbach-day FINDING-07): the slot stays empty, so the neighbour
    // advances by a bye (a walkover) and the bracket keeps its shape.
    const nextSlots = allAdvancers.map((a, i) => ({
      slotNumber: i + 1,
      playerId: activeIds.has(a.playerId) ? a.playerId : null,
      seed: 0,
    }));

    // The semi-finals were just played and both their losers are still in:
    // with `koThirdPlaceMatch` they play for third place (not with a
    // withdrawn semi-final loser: the other one is third).
    const isSemiFinal = nextSlots.length === 2 && losers.length === 2;
    const needsThirdPlace =
      isSemiFinal && tournament.koThirdPlaceMatch && losers.every((l) => activeIds.has(l));
    const thirdPlaceRows = (): PlannedPairing[] =>
      generateKoRoundPairings(
        createThirdPlaceSlots(losers[0], losers[1]),
        koGamesOfRound(tournament, { koBracketType: "THIRD_PLACE" }),
        koOpponentHistory,
      ).matches.map((match) => ({
        boardNumber: match.boardNumber,
        whitePlayerId: match.whitePlayerId,
        blackPlayerId: match.blackPlayerId,
        result: "NOT_PLAYED",
        koBracketSlot: match.slotNumber,
        koMatchNumber: match.matchNumber,
      }));

    // Check if tournament should be completed (only 1 player left, or only
    // one who did not withdraw)
    if (nextSlots.filter((s) => s.playerId !== null).length <= 1) {
      // A finalist withdrew right after the semi-finals: no final, but the
      // third-place match is still played (D4 Q9) — once; after it the
      // bracket is decided.
      if (needsThirdPlace) {
        const thirdPlacePaired = await db.round.findFirst({
          where: { tournamentId: id, koBracketType: "THIRD_PLACE" },
          select: { id: true },
        });
        if (!thirdPlacePaired) {
          return makePlan("knockout-individual", "advance", nextRoundNumber, [
            plannedRound(nextRoundNumber, { koBracketType: "THIRD_PLACE", koRoundIndex: 0 }, thirdPlaceRows()),
          ]);
        }
      }
      // A level third-place match is broken like any knockout match (its
      // tiebreak sub-round, or KO_MATCH_TIED under MANUAL) before the bracket
      // counts as decided: completing it would leave places 3 and 4 level.
      if (tournament.koThirdPlaceMatch) {
        const thirdPlace = await planThirdPlaceTiebreak(ctx, activeIds);
        if (thirdPlace) return thirdPlace;
      }
      // The bracket is decided: that always completes the STAGE, and completes the
      // TOURNAMENT only when this stage is the pipeline's last one — see
      // `completeDecidedBracketStage`.
      return planBracketDecided(ctx);
    }

    const koRound = generateKoRoundPairings(
      nextSlots,
      koGamesOfRound(tournament, { koRoundIndex: (prevRound.koRoundIndex ?? 0) + 1 }),
      koOpponentHistory,
    );

    // Winner bracket next round, then the 3rd place match.
    const rounds = [
      plannedRound(
        nextRoundNumber,
        { koBracketType: "WINNER", koRoundIndex: (prevRound.koRoundIndex ?? 0) + 1 },
        koMatchRows(koRound.matches, byeResult),
      ),
    ];
    if (needsThirdPlace) {
      rounds.push(
        plannedRound(nextRoundNumber + 1, { koBracketType: "THIRD_PLACE", koRoundIndex: 0 }, thirdPlaceRows()),
      );
    }
    return makePlan("knockout-individual", "advance", nextRoundNumber, rounds);
  }
}

/**
 * The tiebreak sub-round of a level third-place match (its chain aggregated,
 * manual resolutions of the chain tail applied), the KO_MATCH_TIED answer
 * when the policy has no further stage, or null when the third-place match is
 * decided (or was never paired). A level third-place match with a withdrawn
 * player is decided by walkover (no tiebreak game with a withdrawn player).
 */
async function planThirdPlaceTiebreak(
  ctx: RoundGenerationContext,
  activeIds: ReadonlySet<string>,
): Promise<PlanResult | null> {
  const { id, tournament, nextRoundNumber } = ctx;
  const head = (await db.round.findFirst({
    where: { tournamentId: id, status: "COMPLETED", koBracketType: "THIRD_PLACE", koTiebreakStage: null },
    orderBy: { roundNumber: "desc" },
    include: { pairings: true },
  })) as ChainRoundDb | null;
  if (!head) return null;
  const { chain } = await loadKoTiebreakChain(id, head);
  const tail = chain[chain.length - 1];
  // The rule the stage engine's "bracket decided" reads too
  // (`singleEliminationEndUndecided`): the chain aggregated, a level
  // Armageddon to black, the arbiter's picks applied.
  const tiedMatches = undecidedMatches(individualBracketRounds(chain))
    .filter((m) => activeIds.has(m.a) && activeIds.has(m.b))
    .map((m) => ({
      slotNumber: m.slot,
      playerAId: m.a,
      playerBId: m.b,
    }));
  if (tiedMatches.length === 0) return null;

  const next = nextTiebreakStage(tail.koTiebreakStage as KoTiebreakStage | null, tournament.koTiebreakPolicy);
  // A double-forfeited third-place match: no tiebreak game, the arbiter decides.
  const unplayed = unplayedTiedSlots(tiedMatches.map((m) => m.slotNumber), latestGamesBySlot(chain));
  if (next === null || unplayed.size > 0) {
    return refused(koTiedAnswer(ctx, {
      roundNumber: tail.roundNumber,
      tiedMatches: tiedMatches.map((m) => ({
        slotNumber: m.slotNumber,
        whitePlayerId: m.playerAId,
        blackPlayerId: m.playerBId,
      })),
    }, { doubleForfeit: unplayed.size > 0 }));
  }
  const games = gamesForStage(next);
  const rows: PlannedPairing[] = tiedMatches.flatMap((m) =>
    Array.from({ length: games }, (_, i) => {
      // Alternate colours per game; game 1 white = the match's game-1 white.
      const aIsWhite = i % 2 === 0;
      return {
        boardNumber: 1,
        whitePlayerId: aIsWhite ? m.playerAId : m.playerBId,
        blackPlayerId: aIsWhite ? m.playerBId : m.playerAId,
        result: "NOT_PLAYED" as const,
        koBracketSlot: m.slotNumber,
        koMatchNumber: i + 1,
      };
    }),
  );
  return makePlan(
    "knockout-individual",
    "tiebreak",
    nextRoundNumber,
    [
      plannedRound(
        nextRoundNumber,
        {
          koBracketType: "THIRD_PLACE",
          koRoundIndex: tail.koRoundIndex,
          koTiebreakStage: next,
          koParentRoundNumber: tail.roundNumber,
        },
        rows,
      ),
    ],
    { stage: next, games },
  );
}

/** Write an individual single-elimination knockout plan (first round, tiebreak sub-round, advance). */
export async function persistIndividualKnockoutRound(
  ctx: RoundGenerationContext,
  plan: GenerationPlan,
): Promise<NextResponse> {
  if (plan.variant === "first") {
    const koTotalRounds = plan.data.koTotalRounds as number;
    // The matches, then the bye pairings (auto-advance).
    // One round; a split start (double elimination) opens both brackets.
    const persisted = await persistGeneratedRound(ctx, plan.rounds, {
      placeholder: { kind: "discardLeftover" },
      // Stage mirror (step M): KO stages keep `rounds = 0` (derived from the
      // bracket — koTotalRounds lives on the tournament), so only the status
      // flips.
      tournamentStep: { kind: "start", alsoSet: { koTotalRounds, ...(ctx.groupKnockout ? { rounds: koTotalRounds } : {}) } },
      // Difference to verify (entropy round 2): no withdrawn re-check — accepted: round 1 is covered by markStageActive's roundOneSeatsAny, a later round has only a millisecond window.
      recheckWithdrawn: "none",
      // As every later bracket round: "open" skips a round created COMPLETED
      // (bye-only), which a first round never is (it has at least one match).
      publish: "open",
      // Round 1 carries a forced unsorted start (the route's fallback then
      // writes nothing). The first round of a double-elimination bracket is
      // made here too.
      audit: {
        meta: { mode: ctx.tournament.koBracketFormat === "DOUBLE_ELIMINATION" ? "knockout-double-elim" : "knockout" },
        startingOrder: true,
      },
    });
    const createdRound = persisted.rounds[0];

    return NextResponse.json(
      { id: createdRound.id, roundNumber: createdRound.roundNumber, status: createdRound.status },
      { status: 201 }
    );
  }

  if (plan.variant === "tiebreak") {
    const stage = plan.data.stage as string;
    const games = plan.data.games as number;
    // The Tournament step is `markStageActive` (global lock order,
    // src/lib/rounds/lock.ts): a rounds DELETE of the round this one follows
    // on meets this generation at the Tournament row
    // (src/lib/stages/stage-status.ts).
    const persisted = await persistGeneratedRound(ctx, [plan.rounds[0]], {
      placeholder: { kind: "discardLeftover" },
      tournamentStep: { kind: "none" },
      // Difference to verify (entropy round 2): no withdrawn re-check — accepted: round 1 is covered by markStageActive's roundOneSeatsAny, a later round has only a millisecond window.
      recheckWithdrawn: "none",
      publish: "all",
      // Difference to verify (entropy round 2): no startingOrder — harmless: the override exists only for round 1, never created here (this round follows an earlier bracket round).
      audit: { meta: { mode: "knockout-tiebreak", stage, gamesPerMatch: games }, startingOrder: false },
    });
    const tbRound = persisted.rounds[0];

    return NextResponse.json(
      {
        id: tbRound.id,
        roundNumber: tbRound.roundNumber,
        status: tbRound.status,
        koBracketType: tbRound.koBracketType,
        koTiebreakStage: tbRound.koTiebreakStage,
        koParentRoundNumber: tbRound.koParentRoundNumber,
        tiebreakRoundCreated: true,
        stage,
        gamesPerMatch: games,
      },
      { status: 201 },
    );
  }

  // Winner bracket next round, then the 3rd place match. The Tournament step
  // is `markStageActive` (see the tiebreak sub-round above).
  const persisted = await persistGeneratedRound(ctx, plan.rounds, {
    placeholder: { kind: "discardLeftover" },
    tournamentStep: { kind: "none" },
    // Difference to verify (entropy round 2): no withdrawn re-check — accepted: round 1 is covered by markStageActive's roundOneSeatsAny, a later round has only a millisecond window.
    recheckWithdrawn: "none",
    publish: "open",
    // Difference to verify (entropy round 2): no startingOrder — harmless: the override exists only for round 1, never created here (this round follows an earlier bracket round).
    audit: { meta: { mode: "knockout" }, startingOrder: false },
  });
  const createdRounds = persisted.rounds;

  return NextResponse.json(
    createdRounds.map((r) => ({
      id: r.id,
      roundNumber: r.roundNumber,
      status: r.status,
      koBracketType: r.koBracketType,
    })),
    { status: 201 }
  );
}
