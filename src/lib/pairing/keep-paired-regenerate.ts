import { stampRoundPhase } from "@/lib/match-format/stamp";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import type { Prisma, Round, Tournament } from "@/generated/prisma/client";
import { logAudit, userActor } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { stampChess960Positions } from "@/lib/chess960";
import { lockRound } from "@/lib/rounds/lock";
import { cumulativeDisplayScores } from "@/lib/pairing/board-order";
import { getByeResult } from "@/lib/pairing/converter";
import { allocatedByeResult, pairsByTable, tableScores } from "@/lib/encounter/pairing-input";
import { loadRegenerateHistory } from "@/lib/pairing/regenerate-history";
import {
  assembleKeepPairedBoards,
  isEnteredGameResult,
  selectKeepPaired,
} from "@/lib/pairing/keep-paired";
import type { stageSwissOverridesFromConfig } from "@/lib/stages/stage-pairing-overrides";
import type { RoundGenerationSession, RoundTranslators } from "./round-generation/context";
import { fireRoundPublishedEmail } from "./round-generation/notify";
import { fireRoundChanged, snapshotRoundPush } from "@/lib/push/change";
import { SWISS_ENGINE_PLAYER_SELECT } from "./round-generation/swiss-engine-run";
import { loadRegenerateGroups, runSwissEngineInGroups, scoreInGroups, writeSwissRoundGroups, type SwissRoundGroups } from "@/lib/swiss-groups/round";
import { unratedPreflightAnswer } from "./round-generation/block-answer";
import {
  makePlan,
  plannedRound,
  refused,
  type GenerationPlan,
  type PlannedPairing,
  type PlanResult,
} from "./round-generation/plan";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { deleteOnlineMirror } from "@/lib/online/mirror";

/** Thrown inside the transaction when the round is no longer PAIRED under the lock. */
class RoundNoLongerPairedError extends Error {}

/** Thrown inside the transaction when the round row is gone under the lock (deleted concurrently). */
class RoundGoneError extends Error {}

/**
 * Thrown inside the transaction when the round's pairings under the lock are
 * not the ones the engine ran on (a manual edit, colour swap or result change
 * committed during the engine run). Nothing is written; the arbiter retries
 * on the current boards.
 */
class RoundPairingsChangedError extends Error {}

type PairingSnapshotRow = {
  id: string;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
};

/** Same rows (ids), same players on the same colours, same results. */
function samePairings(a: readonly PairingSnapshotRow[], b: readonly PairingSnapshotRow[]): boolean {
  if (a.length !== b.length) return false;
  const byId = new Map(a.map((r) => [r.id, r]));
  return b.every((r) => {
    const o = byId.get(r.id);
    return (
      o !== undefined &&
      o.whitePlayerId === r.whitePlayerId &&
      o.blackPlayerId === r.blackPlayerId &&
      o.result === r.result
    );
  });
}

/** Tournament types "pair the rest automatically" supports. */
export const KEEP_PAIRED_TOURNAMENT_TYPES: ReadonlySet<string> = new Set(["SWISS"]);

/**
 * `POST /rounds/[n]/regenerate { keepPaired: true }` — "pair the rest
 * automatically" (Swiss-Chess: "automatisch fortsetzen").
 *
 * The arbiter paired some boards by hand; the engine pairs every remaining
 * player. Selection rules live in `@/lib/pairing/keep-paired` (pure).
 *
 * Only individual SWISS. Excluded on purpose:
 * - ROUND_ROBIN / RR_TEAM: fixed Berger tables, nothing for an engine to fill in;
 * - KNOCKOUT / KNOCKOUT_TEAM: bracket slots, not a pairing engine;
 * - WAM: its rounds are round-robin groups generated all at once, not Swiss;
 * - SWISS_TEAM: product decision — individual Swiss only for now.
 *
 * FIDE mode: no break-glass here. The hand-paired boards were already saved
 * through PATCH /pairings, which is FIDE-mode-locked (break-glass revokes the
 * mode). Pairing the remainder runs the regular engine (C.04) — the subgroup
 * pass is skipped while FIDE mode is ACTIVE, same as generation — so this
 * call adds no manual override of its own.
 *
 * Caller (the regenerate route) has already authorized the request, loaded the
 * tournament + round and checked `round.status === "PAIRED"`.
 */
export async function regenerateSwissKeepPaired(args: {
  tournament: Tournament;
  round: Round;
  session: RoundGenerationSession;
  stageSwissOverrides: ReturnType<typeof stageSwissOverridesFromConfig>;
  t: RoundTranslators;
}): Promise<NextResponse> {
  const planned = await planSwissKeepPaired(args);
  if (!planned.ok) return planned.response;
  return persistSwissKeepPaired(args, planned.plan);
}

/** One statement of the rebuild, in board order: a kept row re-numbered, or a new row. */
type KeepPairedOp =
  | { op: "update"; id: string; data: { boardNumber: number; result?: "NOT_PLAYED" } }
  | { op: "create"; data: PlannedPairing };

/**
 * The "pair the rest" plan (docs/plans/arbiter-flexibility.md, Phase 5): the
 * engine's pairing of everyone not on a kept board, the boards in standard
 * order, and the round as it will look afterwards (`rounds[0]`, for the
 * preview). Reads only.
 */
export async function planSwissKeepPaired(args: {
  tournament: Tournament;
  round: Round;
  stageSwissOverrides: ReturnType<typeof stageSwissOverridesFromConfig>;
  t: RoundTranslators;
}): Promise<PlanResult> {
  const { tournament, round, stageSwissOverrides } = args;
  const { tApi, tp, tsd } = args.t;
  const id = tournament.id;
  const roundNumber = round.roundNumber;

  // Same exclusion set as the full regenerate: PENDING requests count (the
  // arbiter pairing around them is the approval; flipped below).
  const exclusions = await db.excludedRound.findMany({
    where: { roundId: round.id, status: { in: ["AUTO", "APPROVED", "PENDING"] } },
    select: { playerId: true },
  });
  const excludedPlayerIds = new Set(exclusions.map((e) => e.playerId));

  // startingRank ASC is CRITICAL: array index = TRF pairing number.
  const allPlayers = await db.player.findMany({
    where: { tournamentId: id },
    orderBy: { startingRank: "asc" },
    select: SWISS_ENGINE_PLAYER_SELECT,
  });

  const roundPairings = await db.pairing.findMany({
    where: { roundId: round.id },
    orderBy: { boardNumber: "asc" },
    select: { id: true, boardNumber: true, whitePlayerId: true, blackPlayerId: true, result: true },
  });

  // A withdrawn player's exclusion gives no requested-bye row (D4 Q6: a
  // withdrawn player gets no row in a round paired after the withdrawal);
  // a requested-bye row of theirs already in the round is dropped.
  const activePlayerIds = allPlayers.filter((p) => p.active).map((p) => p.id);
  const activeIdSet = new Set(activePlayerIds);
  const selection = selectKeepPaired({
    pairings: roundPairings,
    activePlayerIds,
    excludedPlayerIds: new Set([...excludedPlayerIds].filter((pid) => activeIdSet.has(pid))),
  });
  if (!selection.ok) {
    return refused(NextResponse.json(
      {
        error:
          selection.reason === "RESULT_ENTERED"
            ? tApi("keepPairedResultsEntered")
            : tApi("keepPairedTooFew"),
      },
      { status: 400 }
    ));
  }

  // Game history: every paired round before this one, an unfinished one
  // included (as in regenerate; regenerate-history.ts).
  const historyRounds = await loadRegenerateHistory(id, roundNumber);
  const forbiddenPairs = await db.forbiddenPair.findMany({
    where: { tournamentId: id },
    select: { player1Id: true, player2Id: true },
  });

  const inGroups = await loadRegenerateGroups(tournament, round, args.t);
  if (!inGroups.ok) return inGroups;
  const { groupOf, write: groupWrite } = inGroups.groups;

  const engineRun = await runSwissEngineInGroups({
    tournament,
    stageSwissOverrides,
    allPlayers,
    pairablePlayerIds: new Set(selection.toPairPlayerIds),
    completedRounds: historyRounds,
    forbiddenPairs,
    roundNumber,
    t: { tp, tsd },
    // Round 1 with players the rating display cannot rank: the explained
    // block of generation, without the lottery (F-A4).
    onPreflightFailure: (error) =>
      unratedPreflightAnswer(
        { id, t: args.t, tournament, stageSystem: "SWISS", nextRoundNumber: roundNumber },
        error,
        { regenerate: true },
      ),
  }, groupOf);
  // Engine failure: nothing written yet — the arbiter's boards stay as they are.
  if (!engineRun.ok) return refused(engineRun.response);
  const { output } = engineRun;

  // Standard board order (same inputs as generateSwissRound): every point
  // earned before this round, starting rank as tiebreak.
  const roundsWithResults = await db.round.findMany({
    where: { tournamentId: id, roundNumber: { lt: roundNumber } },
    orderBy: { roundNumber: "asc" },
    select: {
      roundNumber: true,
      // A round's system matters only where the table counts more than games.
      ...(pairsByTable(tournament) ? { pairingSystem: true } : {}),
      pairings: { select: { whitePlayerId: true, blackPlayerId: true, result: true, encounterResults: true } },
    },
  });
  const cumulativeScoreByPlayer =
    tableScores(tournament, roundsWithResults, roundNumber) ?? cumulativeDisplayScores(roundsWithResults);
  const startingRankByPlayer = new Map<string, number>();
  allPlayers.forEach((p, idx) => startingRankByPlayer.set(p.id, idx + 1));

  const boards = assembleKeepPairedBoards({
    keptRows: selection.keptRows,
    enginePairings: output.pairings,
    engineByes: output.byes,
    requestedByePlayerIds: selection.requestedByePlayerIds,
    scoreOf: scoreInGroups((pid) => cumulativeScoreByPlayer.get(pid) ?? 0, groupOf),
    rankOf: (pid) => startingRankByPlayer.get(pid) ?? Number.MAX_SAFE_INTEGER,
  });

  const keptById = new Map(selection.keptRows.map((r) => [r.id, r]));
  const byeResult = allocatedByeResult(tournament);
  const requestedByeResult = getByeResult(tournament.pointsForRequestedBye);

  // The statements of the rebuild, and the round as it will look afterwards.
  const ops: KeepPairedOp[] = [];
  const after: PlannedPairing[] = [];
  for (const board of boards) {
    switch (board.kind) {
      case "kept": {
        const kept = keptById.get(board.pairingId)!;
        // A full board still carrying the manual round's placeholder bye
        // result is a game that has not been played yet.
        const resetPlaceholder =
          kept.blackPlayerId !== null &&
          kept.result !== "NOT_PLAYED" &&
          !isEnteredGameResult(kept.result);
        ops.push({
          op: "update",
          id: kept.id,
          data: resetPlaceholder
            ? { boardNumber: board.boardNumber, result: "NOT_PLAYED" }
            : { boardNumber: board.boardNumber },
        });
        after.push({
          boardNumber: board.boardNumber,
          whitePlayerId: kept.whitePlayerId,
          blackPlayerId: kept.blackPlayerId,
          result: (resetPlaceholder ? "NOT_PLAYED" : kept.result) as PlannedPairing["result"],
          isManual: true,
        });
        break;
      }
      case "game":
      case "bye":
      case "requestedBye": {
        const data: PlannedPairing =
          board.kind === "game"
            ? {
                boardNumber: board.boardNumber,
                whitePlayerId: board.white,
                blackPlayerId: board.black,
                result: "NOT_PLAYED",
                isManual: false,
              }
            : {
                boardNumber: board.boardNumber,
                whitePlayerId: board.playerId,
                blackPlayerId: null,
                result: board.kind === "bye" ? byeResult : requestedByeResult,
                isManual: false,
              };
        ops.push({ op: "create", data });
        after.push(data);
        break;
      }
    }
  }

  return makePlan("swiss-regenerate", "keep-paired", roundNumber, [plannedRound(roundNumber, {}, after)], {
    roundId: round.id,
    roundPairings: roundPairings.map((r) => ({
      id: r.id,
      whitePlayerId: r.whitePlayerId,
      blackPlayerId: r.blackPlayerId,
      result: r.result,
    })),
    removedRowIds: selection.removedRowIds,
    ops: ops as unknown as GenerationPlan["data"][string],
    kept: selection.keptRows.filter((r) => r.blackPlayerId !== null).length,
    paired: selection.toPairPlayerIds.length,
    ...(groupWrite ? { groupWrite } : {}),
  });
}

/** Write a "pair the rest" plan: backup, then the rebuild under the round lock. */
export async function persistSwissKeepPaired(
  args: {
    tournament: Tournament;
    round: Round;
    session: RoundGenerationSession;
    t: Pick<RoundTranslators, "tApi">;
  },
  plan: GenerationPlan,
): Promise<NextResponse> {
  const { tournament, round, session } = args;
  const { tApi } = args.t;
  const id = tournament.id;
  const roundNumber = round.roundNumber;
  const roundPairings = plan.data.roundPairings as unknown as PairingSnapshotRow[];
  const removedRowIds = plan.data.removedRowIds as string[];
  const ops = plan.data.ops as unknown as KeepPairedOp[];

  await createAutoBackup(id, "PAIRING_REGENERATED", roundNumber);
  // The round's push state before the rebuild: only what changes is sent.
  const pushBefore = await snapshotRoundPush(round.id);

  /** The rebuild itself — runs inside the transaction, under the round lock. */
  const rebuildKeepPairedRound = async (tx: Prisma.TransactionClient) => {
    await writeSwissRoundGroups(tx, (plan.data.groupWrite as unknown as SwissRoundGroups["write"]) ?? null);
    const previousPairings = await tx.pairing.findMany({
      where: { roundId: round.id },
      orderBy: { boardNumber: "asc" },
      select: { boardNumber: true, whitePlayerId: true, blackPlayerId: true, result: true },
    });

    if (removedRowIds.length > 0) {
      await tx.pairing.deleteMany({
        where: { roundId: round.id, id: { in: removedRowIds } },
      });
      // Their online games cascaded away; their mirror rows go with them.
      await deleteOnlineMirror(tx, [round.id]);
    }

    for (const op of ops) {
      if (op.op === "update") {
        await tx.pairing.update({ where: { id: op.id }, data: op.data });
      } else {
        await tx.pairing.create({ data: { ...op.data, roundId: round.id } });
      }
    }

    await stampRoundPhase(tx, tournament, round);

    await tx.excludedRound.updateMany({
      where: { roundId: round.id, status: "PENDING" },
      data: { status: "APPROVED" },
    });

    // GAME mode: fresh draws for the newly created games only (stamping
    // fills null SPs; kept games keep theirs).
    if (tournament.chess960Mode === "GAME") {
      await stampChess960Positions(tx, tournament, [round.id]);
    }

    const newPairings = await tx.pairing.findMany({
      where: { roundId: round.id },
      orderBy: { boardNumber: "asc" },
      select: { boardNumber: true, whitePlayerId: true, blackPlayerId: true, result: true },
    });

    await logAudit(
      {
        tournamentId: id,
        actor: userActor(session),
        type: "ROUND_REGENERATED",
        entity: { type: "round", id: String(roundNumber) },
        before: { pairingCount: previousPairings.length, pairings: previousPairings },
        after: { pairingCount: newPairings.length, pairings: newPairings },
        meta: {
          roundNumber,
          mode: "swiss-keep-paired",
          kept: plan.data.kept as number,
          paired: plan.data.paired as number,
        },
      },
      tx,
    );
  };

  try {
    await db.$transaction(async (tx) => {
      // Round lock first (global lock order, src/lib/rounds/lock.ts), so the
      // rebuild serializes with result writers of this round; the caller's
      // PAIRED check is repeated on the status as locked.
      const lockedStatus = await lockRound(tx, round.id);
      if (lockedStatus === null) throw new RoundGoneError();
      if (lockedStatus !== "PAIRED") throw new RoundNoLongerPairedError();
      // The selection was read before the engine run. A manual edit or
      // colour swap leaves the round PAIRED, so the status alone does not
      // show it: the pairings under the lock must still be exactly the ones
      // the engine ran on, or the rebuild would keep boards whose players
      // the engine also paired (double-seated) or touch a deleted row.
      const lockedPairings = await tx.pairing.findMany({
        where: { roundId: round.id },
        orderBy: { boardNumber: "asc" },
        select: { id: true, whitePlayerId: true, blackPlayerId: true, result: true },
      });
      if (!samePairings(roundPairings, lockedPairings)) throw new RoundPairingsChangedError();
      await rebuildKeepPairedRound(tx);
    }, ROUND_WRITE_TX);
  } catch (err) {
    // Deleted while this waited: the route's 404 for a missing round.
    if (err instanceof RoundGoneError) {
      return NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 });
    }
    if (err instanceof RoundNoLongerPairedError) {
      return NextResponse.json({ error: tApi("regenerateOnlyWhenPaired") }, { status: 400 });
    }
    // 409 (the request was valid for the boards it was made on): the client
    // reloads the round and the arbiter retries on the current boards. No
    // dedicated message key exists; regenerateOnlyWhenPaired is the closest
    // existing one ("only on an untouched PAIRED round").
    if (err instanceof RoundPairingsChangedError) {
      return NextResponse.json({ error: tApi("regenerateOnlyWhenPaired") }, { status: 409 });
    }
    throw err;
  }

  // The email goes out again as it always did; the push sends only the difference.
  fireRoundPublishedEmail(round.id);
  fireRoundChanged(pushBefore, round.id);

  const updatedRound = await db.round.findUnique({
    where: { id: round.id },
    include: {
      pairings: {
        orderBy: { boardNumber: "asc" },
        include: {
          whitePlayer: {
            select: { id: true, name: true, ratingNational: true, ratingInternational: true, startingRank: true },
          },
          blackPlayer: {
            select: { id: true, name: true, ratingNational: true, ratingInternational: true, startingRank: true },
          },
        },
      },
    },
  });
  return NextResponse.json(updatedRound);
}
