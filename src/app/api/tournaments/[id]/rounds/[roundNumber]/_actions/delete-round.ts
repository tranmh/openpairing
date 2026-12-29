/**
 * `DELETE /api/tournaments/[id]/rounds/[roundNumber]`, after the route's guard
 * and its read of the round. The policy, the guards and the transaction body
 * live in src/lib/rounds/delete-round.ts.
 */
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import type { Round } from "@/generated/prisma/client";
import { createAutoBackup } from "@/lib/backup";
import { logAudit, userActor } from "@/lib/audit";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { assertFideModeAllows, revokeFideMode } from "@/lib/fide-mode";
import {
  checkRoundDeletable,
  countRecordedResults,
  countRunningOnlineGamesForDeletion,
  deletionReadsRounds,
  onlineGamesRunningBlock,
  planRoundDeletion,
  runRoundDeletionTx,
  type RoundForDeletion,
} from "@/lib/rounds/delete-round";
import { blocked, exit } from "@/lib/api/route";
import { ackSearchParams, isAcknowledged, parseAcknowledgements } from "@/lib/blocks/acks";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { fireRoundWithdrawn, snapshotRoundWithdrawal } from "@/lib/push/change";
import type { PatchContext } from "./shared";

/** What the DELETE handler read before the deletion. */
export type DeleteContext = {
  id: string;
  roundNumber: number;
  session: PatchContext["session"];
  tApi: PatchContext["tApi"];
  round: Round;
  request: Request;
};

export async function deleteRound(ctx: DeleteContext) {
  const { id, roundNumber, session, tApi, round, request } = ctx;
  const tournament = await db.tournament.findUnique({
    where: { id },
    select: { type: true, rrMode: true, fideMode: true, _count: { select: { stages: true } } },
  });

  // Single round or the whole schedule, latest round only or any round,
  // per tournament type and rrMode, the type the guards judge by and the
  // schedule block (pure, src/lib/rounds/delete-round.ts). A round-robin /
  // WAM type reads its rounds first.
  const rounds: RoundForDeletion[] | null = deletionReadsRounds(tournament?.type)
    ? ((await db.round.findMany({
        where: { tournamentId: id },
        orderBy: { roundNumber: "asc" },
        select: {
          id: true,
          status: true,
          stageId: true,
          pairingSystem: true,
          pairings: { select: { isManual: true } },
          teamPairings: { select: { isManual: true } },
        },
      })) ?? [])
    : null;
  // A pipeline's later stage, which a package deletion resets too (review
  // finding 3): the schedule block says so.
  const laterStage = (tournament?._count?.stages ?? 0) > 1;
  const plan = planRoundDeletion(tournament, round, rounds, { laterStage });
  const { policy, roundsWithResults, guardType, scheduleBlock } = plan;

  // Rejection guards answer before anything is written (the ROUND_DELETED
  // audit entry commits with the deletion itself). Swiss/knockout/
  // SWISS_TEAM allow deleting only the LATEST non-PENDING round; COMPLETED
  // rounds only for the RR-style types (see checkRoundDeletable for the
  // guard order). This is the early answer on the pre-transaction read;
  // the transaction repeats the guards on the locked round.
  const deletionError = await checkRoundDeletable(
    { type: guardType, status: round.status, roundNumber, latestOnly: policy.latestOnly },
    () =>
      db.round.findFirst({
        where: { tournamentId: id, status: { not: "PENDING" } },
        orderBy: { roundNumber: "desc" },
      }),
  );
  if (deletionError) {
    return NextResponse.json(
      { error: tApi(deletionError.code) },
      { status: 400 }
    );
  }

  // Online play: a game of the rounds to delete that runs or is paused is
  // refused (explained, class ii: finish or abort it on the Online tab first).
  const runningOnline = await countRunningOnlineGamesForDeletion(db, policy.scope, { tournamentId: id, roundId: round.id });
  if (runningOnline > 0) blocked(onlineGamesRunningBlock(runningOnline), id);

  // A round robin / WAM schedule is deleted as one unit. When it holds
  // results that is never silent: an explained block the arbiter accepts
  // (`?ack=` or `acknowledge[]`), with the backup below taken first.
  // DELETE requests usually ship no body: it is read at most once, and
  // only when it can matter.
  let bodyRead: Promise<unknown> | null = null;
  const readBody = () => (bodyRead ??= request.json().catch(() => null));
  if (scheduleBlock) {
    const acks = parseAcknowledgements({ searchParams: ackSearchParams(request), body: await readBody() });
    if (!isAcknowledged(scheduleBlock, acks)) blocked(scheduleBlock, id);
  }

  // FIDE Mode hard lock: deleting a round that already carries recorded
  // results discards played games and re-opens the pairing sequence — a
  // pairing override under C.04. Deleting a round with NO results stays
  // allowed (regenerating an unplayed round is not an override). Bye-type
  // results (BYE / HALF_POINT_BYE / ZERO_POINT_BYE) are stamped at pairing
  // generation, not recorded by an arbiter, so they don't count.
  // `breakGlass: true` in the body irreversibly revokes the mode (inside
  // the deletion transaction below) and proceeds. Throws 409 +
  // FIDE_MODE_LOCKED otherwise — route() answers it with the ApiError's
  // status and code, so the client can offer the break-glass confirmation.
  let fideModeRevoke = false;
  if (tournament?.fideMode === "ACTIVE") {
    const recordedResults = await countRecordedResults(db, round.id);
    if (recordedResults > 0) {
      // DELETE requests usually ship no body — treat an absent/invalid
      // body as "no break-glass".
      const body = (await readBody()) ?? {};
      fideModeRevoke = assertFideModeAllows(
        tournament,
        "ROUND_DELETION",
        (body as { breakGlass?: unknown }).breakGlass === true,
      );
    }
  }

  await createAutoBackup(id, "ROUND_DELETION", roundNumber);
  // Read before the delete: the round and its games are gone afterwards.
  const pushWithdrawn = await snapshotRoundWithdrawal({
    tournamentId: id,
    roundId: round.id,
    allRounds: policy.scope === "package",
  });

  const deleted = await db.$transaction(async (tx) => {
    // The locks, the guards again on what they show, the FIDE-mode and
    // package re-checks, the deletion (lib). ROUND_GONE: a concurrent
    // deletion of this round won the race — nothing written, the loser
    // answers the 404 below; the other refusals roll back.
    const deletion = await runRoundDeletionTx(tx, {
      tournamentId: id,
      roundId: round.id,
      roundNumber,
      plan,
      tournament,
      fideModeRevoke,
    });
    if (!deletion.ok) {
      if (deletion.code === "ROUND_GONE") return false;
      if (deletion.code === "NOT_DELETABLE") {
        exit(NextResponse.json({ error: tApi(deletion.error.code) }, { status: 400 }));
      }
      blocked(deletion.block, id);
    }
    const { lockedStatus } = deletion;

    if (scheduleBlock) {
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "BLOCK_OVERRIDDEN",
          entity: { type: "round", id: String(roundNumber) },
          meta: { block: scheduleBlock.code, action: "deleteRound", roundNumber, roundsWithResults },
        },
        tx,
      );
    }

    // ROUND_DELETED commits with the deletion and only with it: a lost race
    // leaves no entry. The audit table cascades with the tournament, not
    // with the deleted round.
    await logAudit(
      {
        tournamentId: id,
        actor: userActor(session),
        type: "ROUND_DELETED",
        entity: { type: "round", id: String(roundNumber) },
        before: { roundNumber, status: lockedStatus },
        meta: { tournamentType: tournament?.type ?? null },
      },
      tx,
    );

    // Only the SWISS/KNOCKOUT/KNOCKOUT_TEAM policy carries
    // `revokesFideMode` (fideMode can only ever be ACTIVE for SWISS — enable
    // validation), so that is the only deletion a break-glass can reach. The
    // revoke commits atomically with the round deletion, after it: the
    // Tournament row comes last.
    if (policy.revokesFideMode && fideModeRevoke) {
      await revokeFideMode(tx, id, userActor(session), "ROUND_DELETION");
    }
    return true;
  }, ROUND_WRITE_TX);
  if (!deleted) {
    return NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 });
  }
  fireRoundWithdrawn(pushWithdrawn);

  // Deleting the final completed round un-finishes the tournament. When
  // deleteRoundTx has reset the tournament to SETUP (no rounds left, or a
  // package deletion), the sync leaves it there.
  await syncTournamentStatus(id, undefined, { scheduleChanged: true });

  // `scope` tells the view whether one round or the whole schedule went.
  return NextResponse.json({ success: true, scope: policy.scope });
}
