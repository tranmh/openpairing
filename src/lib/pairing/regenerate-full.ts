import { stampRoundPhase } from "@/lib/match-format/stamp";
import { NextResponse } from "next/server";
import type { Prisma, Round, SortingDisplay, Tournament } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { stampChess960Positions } from "@/lib/chess960";
import { getPairingEngine } from "@/lib/pairing/engine";
import { loadRegenerateGroups, runSwissEngineInGroups, writeSwissRoundGroups, type SwissRoundGroups } from "@/lib/swiss-groups/round";
import { allocatedByeResult, tableEngineInput } from "@/lib/encounter/pairing-input";
import {
  buildExcludedRoundPairings,
  getByeResult,
  playersToPairingInput,
  roundsToPastGames,
} from "@/lib/pairing/converter";
import { buildPairingControls } from "@/lib/pairing/pairing-controls";
import { playerScoresFromRounds } from "@/lib/pairing/player-scores-from-rounds";
import { loadRegenerateHistory } from "@/lib/pairing/regenerate-history";
import { validatePairingInput } from "@/lib/pairing/preflight-validation";
import type { stageSwissOverridesFromConfig } from "@/lib/stages/stage-pairing-overrides";
import {
  makePlan,
  plannedRound,
  refused,
  writePlannedRows,
  type GenerationPlan,
  type PlannedPairing,
  type PlanResult,
} from "./round-generation/plan";
import { unratedPreflightAnswer } from "./round-generation/block-answer";
import type { RoundTranslators } from "./round-generation/context";
import { deleteOnlineMirror } from "@/lib/online/mirror";
import { LOCKING_ONLINE_STATUSES } from "@/lib/pairing/locked-games";

/**
 * The full regenerate of a PAIRED Swiss round
 * (`POST /rounds/[n]/regenerate`, docs/plans/arbiter-flexibility.md Phase 5
 * split it): every pairing is replaced by a fresh engine run. The plan is the
 * round's new rows — the engine's games, its byes, the requested byes. Reads
 * only.
 */
export async function planFullRegenerate(args: {
  tournament: Tournament;
  round: Round;
  stageSwissOverrides: ReturnType<typeof stageSwissOverridesFromConfig>;
  t: RoundTranslators;
  /**
   * The round is paired by the Swiss system (not a manual round robin): its
   * round 1 is checked for ratings like generation (F-A4).
   */
  swiss?: boolean;
}): Promise<PlanResult> {
  const { tournament, round, stageSwissOverrides } = args;
  const { tApi } = args.t;
  const id = tournament.id;
  const roundNumber = round.roundNumber;

  // Get excluded player IDs for this round. PENDING player requests are
  // included: applying a regenerate is the arbiter's approval (they are
  // flipped to APPROVED inside the transaction). REJECTED requests must
  // never pair a player out.
  const exclusions = await db.excludedRound.findMany({
    where: { roundId: round.id, status: { in: ["AUTO", "APPROVED", "PENDING"] } },
    select: { playerId: true },
  });
  const excludedPlayerIds = new Set(exclusions.map((e) => e.playerId));

  // Load all players (including withdrawn) for correct game history in TRF.
  // orderBy startingRank is CRITICAL: the pairing engine uses the input array
  // index as the TRF pairing number, which drives seeding.
  const allPlayersIncludingWithdrawn = await db.player.findMany({
    where: { tournamentId: id },
    orderBy: { startingRank: "asc" },
    select: {
      id: true,
      name: true,
      active: true,
      ratingNational: true,
      ratingInternational: true,
      // Frozen tournament-start ratings drive pairing exactly like generate
      // (RISK-028 parity).
      ratingNationalAtStart: true,
      ratingInternationalAtStart: true,
      clubNumber: true,
      subgroupId: true,
    },
  });
  const allPlayers = allPlayersIncludingWithdrawn.filter((p) => p.active);
  const players = allPlayers.filter((p) => !excludedPlayerIds.has(p.id));

  if (players.length < 2) {
    return refused(NextResponse.json({ error: tApi("minTwoActivePlayersRequired") }, { status: 400 }));
  }

  // Game history: every paired round before this one, an unfinished one
  // included (regenerate-history.ts).
  const historyRounds = await loadRegenerateHistory(id, roundNumber);

  // Load forbidden pairs for pairing controls
  const forbiddenPairs = await db.forbiddenPair.findMany({
    where: { tournamentId: id },
    select: { player1Id: true, player2Id: true },
  });

  // Pre-compute cumulative scores so club-protection thresholds can
  // release high scorers for this round.
  // With encounters or weighted sections: the table points, as in swiss-engine-run.ts.
  const table = args.swiss ? tableEngineInput(tournament, historyRounds, roundNumber) : null;
  const playerScoresForControls = table?.scores ?? playerScoresFromRounds(historyRounds);

  // Build pairing controls
  const controls = buildPairingControls(
    {
      accelerationType: table
        ? "NONE"
        : (stageSwissOverrides.accelerationType ?? tournament.accelerationType),
      initialColor:
        stageSwissOverrides.initialColor ?? tournament.initialColor,
      clubProtection: tournament.clubProtection,
      clubProtectionUntilRound: tournament.clubProtectionUntilRound,
      clubProtectionMinScore: tournament.clubProtectionMinScore,
      rounds: tournament.rounds,
      pairingAlgorithm:
        stageSwissOverrides.pairingAlgorithm ?? tournament.pairingAlgorithm,
    },
    players,
    table ? [...forbiddenPairs, ...table.metPairs] : forbiddenPairs,
    roundNumber,
    playerScoresForControls
  );

  // Generate new pairings — include all players for correct game history
  // Mark withdrawn and excluded players so TRF writer adds "Z" result
  const engine = getPairingEngine(
    stageSwissOverrides.pairingEngine ?? tournament.pairingEngine,
  );
  const allPlayersForTrf = allPlayersIncludingWithdrawn.map((p) => ({
    ...p,
    active: p.active && !excludedPlayerIds.has(p.id),
  }));
  // Baku's GA is fixed by the participants of round 1 (C.04.7 Art. 1.2): a
  // regenerated round 1 counts the players with a requested bye too.
  if (controls?.accelerationType === "BAKU" && historyRounds.length === 0) {
    controls.roundOneParticipantIds = new Set(allPlayers.map((p) => p.id));
  }
  const pairingInput = {
    players: playersToPairingInput(
      allPlayersForTrf,
      tournament.sortingDisplay as SortingDisplay,
      // Unrated policy parity with generate (RISK-028).
      {
        unratedHandling: tournament.unratedHandling,
        unratedDefaultRating: tournament.unratedDefaultRating,
      },
    ),
    gameHistory: roundsToPastGames(historyRounds),
    controls,
    ...(table ? { scoreHistory: table.scoreHistory } : {}),
  };

  // The round-1 rating preflight of generation (swiss-engine-run.ts), with
  // its explained block (F-A4): a regenerate of round 1 must not pair a field
  // the rating display cannot rank. No lottery here: round 1 exists already.
  if (args.swiss && roundNumber === 1) {
    const unratedPolicy = {
      unratedHandling: tournament.unratedHandling,
      unratedDefaultRating: tournament.unratedDefaultRating,
    };
    const preflightError = validatePairingInput(
      pairingInput.players.filter((p) => !p.withdrawn),
      tournament.sortingDisplay as SortingDisplay,
      players,
      unratedPolicy,
    );
    if (preflightError) {
      return refused(
        unratedPreflightAnswer(
          { id, t: args.t, tournament, stageSystem: "SWISS", nextRoundNumber: roundNumber },
          preflightError,
          { regenerate: true },
        ),
      );
    }
  }

  const inGroups = args.swiss ? await loadRegenerateGroups(tournament, round, args.t) : null;
  if (inGroups && !inGroups.ok) return inGroups;
  const groupOf = inGroups?.groups.groupOf ?? new Map<string, number>();

  let pairingOutput;
  try {
    if (groupOf.size > 0) {
      const run = await runSwissEngineInGroups(
        { tournament, stageSwissOverrides, allPlayers: allPlayersIncludingWithdrawn, pairablePlayerIds: new Set(players.map((p) => p.id)), completedRounds: historyRounds, forbiddenPairs, roundNumber, t: args.t },
        groupOf,
      );
      if (!run.ok) return refused(run.response);
      pairingOutput = run.output;
    } else {
      pairingOutput = await engine.generatePairings(pairingInput);
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Pairing generation failed";
    return refused(NextResponse.json({ error: message }, { status: 400 }));
  }

  const byeResult = args.swiss ? allocatedByeResult(tournament) : getByeResult(tournament.pointsForBye);
  const requestedByeResult = getByeResult(tournament.pointsForRequestedBye);

  // The new rows: the engine's games, its byes, then the requested byes.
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
  // A withdrawn player gets no row, even with an exclusion still on file
  // (D4 Q6: withdrawn = out of every round paired after the withdrawal).
  const activeIds = new Set(allPlayers.map((p) => p.id));
  for (const row of buildExcludedRoundPairings({
    excludedPlayerIds: [...excludedPlayerIds].filter((pid) => activeIds.has(pid)),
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

  return makePlan("swiss-regenerate", "full", roundNumber, [plannedRound(roundNumber, {}, rows)], {
    roundId: round.id,
    ...(inGroups?.groups.write ? { groupWrite: inGroups.groups.write } : {}),
  });
}


/**
 * The hand-made decision as of the round lock: a pairing placed by hand in
 * the pairing editor after the route's pre-read is refused like one seen
 * before (409 REGENERATE_HAND_MADE_ROUND, rolled back), or replaced and
 * audited when accepted.
 */
export async function hasHandMadePairing(tx: Prisma.TransactionClient, roundId: string): Promise<boolean> {
  return (
    (await tx.pairing.findFirst({
      where: { roundId, isManual: true },
      select: { id: true },
    })) !== null
  );
}

/**
 * Online play: a game of the round played in the browser that has started and
 * was not aborted (`LOCKING_ONLINE_STATUSES`). Its players are at the board,
 * so the full regenerate (which deletes every row, the games by cascade)
 * treats it like an entered result: the round is no longer an untouched
 * PAIRED round (400 regenerateOnlyWhenPaired). Read before the engine run and
 * again under the round lock. "Pair the rest" keeps these games (a full board
 * is always kept).
 */
export async function hasStartedOnlineGame(
  client: Pick<Prisma.TransactionClient, "onlineGame">,
  roundId: string,
): Promise<boolean> {
  return (
    (await client.onlineGame.findFirst({
      where: { roundId, status: { in: [...LOCKING_ONLINE_STATUSES] } },
      select: { id: true },
    })) !== null
  );
}

/**
 * Write a full-regenerate plan: the round's rows are replaced by the plan's.
 * Runs inside the route's transaction, under the round lock, after the
 * hand-made decision; no audit (the route writes ROUND_REGENERATED from the
 * pairings returned here).
 */
export async function persistFullRegenerate(
  tx: Prisma.TransactionClient,
  args: { tournament: Tournament; round: Pick<Round, "id" | "roundNumber" | "pairingSystem">; plan: GenerationPlan },
) {
  const { tournament, round, plan } = args;
  // Snapshot pairings before deletion so the audit carries the regenerated-over state.
  const previousPairings = await tx.pairing.findMany({
    where: { roundId: round.id },
    orderBy: { boardNumber: "asc" },
    select: { boardNumber: true, whitePlayerId: true, blackPlayerId: true, result: true },
  });

  await writeSwissRoundGroups(tx, (plan.data.groupWrite as unknown as SwissRoundGroups["write"]) ?? null);

  // Delete all existing pairings for this round
  await tx.pairing.deleteMany({
    where: { roundId: round.id },
  });
  // Their online games cascaded away; their mirror rows go with them.
  await deleteOnlineMirror(tx, [round.id]);

  // The engine's games, its byes, the requested byes (plan order).
  await writePlannedRows(tx, round.id, plan.rounds[0]);
  await stampRoundPhase(tx, tournament, round);

  // Regenerating with the exclusions applied IS the arbiter's approval —
  // flip PENDING requests so the player portal stops showing them as
  // awaiting review.
  await tx.excludedRound.updateMany({
    where: { roundId: round.id, status: "PENDING" },
    data: { status: "APPROVED" },
  });

  // ROUND/TOURNAMENT mode SPs live on Round/Tournament and survive the
  // pairing rebuild untouched; only GAME mode needs fresh draws for the
  // newly created pairings.
  if (tournament.chess960Mode === "GAME") {
    await stampChess960Positions(tx, tournament, [round.id]);
  }

  const newPairings = await tx.pairing.findMany({
    where: { roundId: round.id },
    orderBy: { boardNumber: "asc" },
    select: { boardNumber: true, whitePlayerId: true, blackPlayerId: true, result: true },
  });

  return { previousPairings, newPairings };
}

const PLAYER_SELECT = {
  id: true,
  name: true,
  ratingNational: true,
  ratingInternational: true,
  startingRank: true,
} as const;

/** The regenerated round with full pairing data (the full regenerate's answer). */
export async function loadRegeneratedRound(roundId: string) {
  return db.round.findUnique({
    where: { id: roundId },
    include: {
      pairings: {
        orderBy: { boardNumber: "asc" },
        include: {
          whitePlayer: { select: PLAYER_SELECT },
          blackPlayer: { select: PLAYER_SELECT },
        },
      },
    },
  });
}
