import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { cumulativeDisplayScores, orderPairingsForDisplay } from "@/lib/pairing/board-order";
import { buildExcludedRoundPairings, getByeResult } from "@/lib/pairing/converter";
import { pairsByTable, tableScores } from "@/lib/encounter/pairing-input";
import { engineFailedBlock } from "@/lib/blocks/engine";
import { blockAnswer, refusalAnswer, unratedPreflightAnswer } from "./block-answer";
import type { RoundGenerationContext } from "./context";
import { persistGeneratedRound, placeholderGoneAnswer } from "./persist-round";
import { SWISS_ENGINE_PLAYER_SELECT } from "./swiss-engine-run";
import { loadSwissRoundGroups, runSwissEngineInGroups, scoreInGroups, writeSwissRoundGroups, type SwissRoundGroups } from "@/lib/swiss-groups/round";
import {
  makePlan,
  plannedRound,
  type GenerationPlan,
  type PlannedPairing,
  type PlanResult,
} from "./plan";

/**
 * Swiss tournament flow.
 *
 * Reached for `stageSystem === "SWISS"` — the dispatcher's fallthrough. Nothing
 * else can land here: the tournament-type guard in the prelude rejects any type
 * outside the seven, a classic tournament's single stage mirrors its type 1:1,
 * and PLACEMENT_BRACKET has its own generator.
 */
export async function generateSwissRound(
  ctx: RoundGenerationContext,
): Promise<NextResponse> {
  const planned = await planSwissRound(ctx);
  if (!planned.ok) return planned.response;
  return persistSwissRound(ctx, planned.plan);
}

/**
 * The Swiss plan: the engine's pairings in display order, its byes and the
 * announced byes, as the rows of the new round. Reads only.
 */
export async function planSwissRound(ctx: RoundGenerationContext): Promise<PlanResult> {
  const {
    id,
    tournament,
    stageSwissOverrides,
    nextRoundNumber,
    byeResult,
  } = ctx;
  const { tp, tsd } = ctx.t;

  // Load all players (including withdrawn) for correct game history in TRF.
  // orderBy startingRank is CRITICAL: the pairing engine uses the input array
  // index as the TRF pairing number, which drives R1 seeding.
  const allPlayers = await db.player.findMany({
    where: { tournamentId: id },
    orderBy: { startingRank: "asc" },
    select: SWISS_ENGINE_PLAYER_SELECT,
  });

  // Load excluded players for the upcoming round (announced byes). A
  // PENDING round may exist for this roundNumber either from backup/
  // restore or as the placeholder a player bye request created; APPROVED
  // (and arbiter AUTO) ExcludedRound entries attached to it pair the
  // player out below. PENDING requests await arbiter review; REJECTED
  // ones must not pair out.
  const pendingRoundForExclusions = await db.round.findFirst({
    where: { tournamentId: id, roundNumber: nextRoundNumber, status: "PENDING" },
    select: { id: true },
  });
  const excludedRoundEntries = pendingRoundForExclusions
    ? await db.excludedRound.findMany({
        where: {
          roundId: pendingRoundForExclusions.id,
          status: { in: ["AUTO", "APPROVED"] },
        },
        select: { playerId: true },
      })
    : [];
  const excludedPlayerIds = new Set(excludedRoundEntries.map((e) => e.playerId));

  const players = allPlayers.filter((p) => p.active && !excludedPlayerIds.has(p.id));

  if (players.length < 2) {
    return { ok: false, response: refusalAnswer(ctx, "minTwoActivePlayersRequired") };
  }

  const inGroups = await loadSwissRoundGroups(tournament, ctx.activeStage, ctx.t);
  if (!inGroups.ok) return inGroups;
  const { groupOf, write: groupWrite } = inGroups.groups;

  // Load completed rounds with pairings for game history
  const completedRounds = await db.round.findMany({
    where: { tournamentId: id, status: "COMPLETED" },
    orderBy: { roundNumber: "asc" },
    include: {
      pairings: {
        select: {
          whitePlayerId: true,
          blackPlayerId: true,
          result: true,
          encounterResults: true,
        },
      },
    },
  });

  // Load forbidden pairs for pairing controls
  const forbiddenPairs = await db.forbiddenPair.findMany({
    where: { tournamentId: id },
    select: { player1Id: true, player2Id: true },
  });

  // Controls, engine input, preflight, engine run and the subgroup-preference
  // pass are shared with "pair the rest automatically" (regenerate
  // keepPaired) — see swiss-engine-run.ts.
  const engineRun = await runSwissEngineInGroups({
    tournament,
    stageSwissOverrides,
    allPlayers,
    pairablePlayerIds: new Set(players.map((p) => p.id)),
    completedRounds,
    forbiddenPairs,
    roundNumber: nextRoundNumber,
    t: { tp, tsd },
    // No legal pairing: explained, with the hand-made round (`?manual=1`)
    // and the other engine as ways out.
    onEngineFailure: ({ message, engine }) =>
      blockAnswer(engineFailedBlock({ message, engine, manualRound: true }), id, ctx.t),
    // Unrated players in round 1: explained, with the lottery and the
    // settings as ways out (altbach-day FINDING-03).
    onPreflightFailure: (error) => unratedPreflightAnswer(ctx, error),
    checkOnly: ctx.checkOnly,
  }, groupOf);
  if (!engineRun.ok) return { ok: false, response: engineRun.response };
  // The readiness check stops before the engine: nothing refused up to here.
  if (ctx.checkOnly) return makePlan("swiss", "check", nextRoundNumber, []);
  const pairingOutput = engineRun.output;

  const requestedByeResult = getByeResult(tournament.pointsForRequestedBye);

  // Order pairings for display so board 1 holds the leading players
  // (FIDE/DSB convention). This only RE-ORDERS engine output — it never
  // changes who is paired or who receives a bye.
  //
  // Board-order scores must reflect EVERY point earned so far, including
  // rounds whose results are entered but whose status has not yet flipped
  // to COMPLETED (e.g. still PAIRED/IN_PROGRESS at pairing time). Using
  // only `completedRounds` here omitted those points and let low-scoring
  // pairings sit above high-scoring ones. We therefore re-query all prior
  // rounds carrying pairing results — independent of the engine's game
  // history (which intentionally stays COMPLETED-only).
  const roundsWithResults = await db.round.findMany({
    where: { tournamentId: id, roundNumber: { lt: nextRoundNumber } },
    orderBy: { roundNumber: "asc" },
    select: {
      roundNumber: true,
      // A round's system matters only where the table counts more than games.
      ...(pairsByTable(tournament) ? { pairingSystem: true } : {}),
      pairings: {
        select: {
          whitePlayerId: true,
          blackPlayerId: true,
          result: true,
          encounterResults: true,
        },
      },
    },
  });
  const cumulativeScoreByPlayer =
    tableScores(tournament, roundsWithResults, nextRoundNumber) ?? cumulativeDisplayScores(roundsWithResults);
  // Starting rank: allPlayers is already ordered by startingRank ASC, so
  // index gives a stable, lower-is-better rank fallback for round 1.
  const startingRankByPlayer = new Map<string, number>();
  allPlayers.forEach((p, idx) => startingRankByPlayer.set(p.id, idx + 1));

  pairingOutput.pairings = orderPairingsForDisplay(pairingOutput.pairings, {
    idsOf: (pr) => [pr.white, pr.black],
    scoreOf: scoreInGroups((pid) => cumulativeScoreByPlayer.get(pid) ?? 0, groupOf),
    rankOf: (pid) =>
      startingRankByPlayer.get(pid) ?? Number.MAX_SAFE_INTEGER,
  });


  // The rows of the new round: regular pairings, the engine-allocated byes
  // (odd-player-out), then the requested byes of the excluded players
  // (announced byes).
  const rows: PlannedPairing[] = [];
  let boardNumber = 1;
  for (const pairing of pairingOutput.pairings) {
    rows.push({
      boardNumber: boardNumber++,
      whitePlayerId: pairing.white,
      blackPlayerId: pairing.black,
      result: "NOT_PLAYED",
    });
  }
  for (const bye of pairingOutput.byes) {
    rows.push({
      boardNumber: boardNumber++,
      whitePlayerId: bye.player,
      blackPlayerId: null,
      result: byeResult,
    });
  }
  // A withdrawn player gets no row, not even the requested bye of an
  // exclusion still on file (FIDE C.04.2 Art. 3.2; D4 Q6).
  for (const row of buildExcludedRoundPairings({
    excludedPlayerIds: [...excludedPlayerIds].filter((pid) => allPlayers.some((p) => p.id === pid && p.active)),
    startBoardNumber: boardNumber,
    byeResult: requestedByeResult,
    roundId: "",
  })) {
    rows.push({
      boardNumber: row.boardNumber,
      whitePlayerId: row.whitePlayerId,
      blackPlayerId: row.blackPlayerId,
      result: row.result,
    });
  }

  return makePlan("swiss", "engine", nextRoundNumber, [plannedRound(nextRoundNumber, {}, rows)], {
    placeholderRoundId: pendingRoundForExclusions?.id ?? null,
    ...(groupWrite ? { groupWrite } : {}),
  });
}

/** Write a Swiss plan: the round (reusing the PENDING placeholder), its rows, the start. */
export async function persistSwissRound(
  ctx: RoundGenerationContext,
  plan: GenerationPlan,
): Promise<NextResponse> {
  const placeholderId = plan.data.placeholderRoundId;

  // Reuse a pre-existing PENDING round (import/restore or a player
  // bye-request placeholder) instead of deleting it: deleting the Round
  // cascade-deletes its ExcludedRound rows and would silently erase the
  // bye-request history this generation just honored. Locked first; a
  // PENDING round created after the plan's read is discarded.
  const persisted = await persistGeneratedRound(ctx, [plan.rounds[0]], {
    placeholder: {
      kind: "lockOrDiscard",
      id: typeof placeholderId === "string" ? placeholderId : null,
      // Difference to verify (entropy round 2): only the Pairing rows (the round made by hand: TeamPairing too) — harmless: a Swiss round has no team matches.
      clear: "pairings",
    },
    beforeRounds: plan.data.groupWrite ? (tx) => writeSwissRoundGroups(tx, plan.data.groupWrite as unknown as SwissRoundGroups["write"]) : undefined,
    tournamentStep: { kind: "start" },
    // A player withdrawn / moved out while the engine ran (Phase 4).
    recheckWithdrawn: "players",
    // The created round with full pairing data for the response.
    load: (rounds) =>
      db.round.findUnique({
        where: { id: rounds[0].id },
        include: {
          pairings: {
            orderBy: { boardNumber: "asc" },
            include: {
              whitePlayer: {
                select: {
                  id: true,
                  name: true,
                  ratingNational: true,
                  ratingInternational: true,
                  startingRank: true,
                },
              },
              blackPlayer: {
                select: {
                  id: true,
                  name: true,
                  ratingNational: true,
                  ratingInternational: true,
                  startingRank: true,
                },
              },
            },
          },
        },
      }),
    // Difference to verify (entropy round 2): announced only if the read found the round (the round made by hand: regardless) — harmless: it is missing only if deleted right after the commit.
    announceOnlyIfLoaded: true,
    publish: "all",
    audit: { meta: { mode: "swiss" }, startingOrder: true },
  });
  if (persisted.status === "placeholderGone") return placeholderGoneAnswer(ctx);
  return NextResponse.json(persisted.loaded, { status: 201 });
}
