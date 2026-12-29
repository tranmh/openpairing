/**
 * Reopening a COMPLETED round, `PATCH /api/tournaments/[id]/rounds/[n]`
 * `{ action: "reopen" }` (docs/plans/entropy-refactoring-round-2.md, Issue 3).
 *
 * The transaction body: the round lock and the status write. The route keeps
 * the pre-check on the round it read, the config permission, the transaction
 * opener, the ROUND_REOPENED audit entry, the status sync and the response.
 */
import type { Prisma } from "@/generated/prisma/client";
import { lockRoundForResultWrite } from "@/lib/results/apply";

/**
 * - `ROUND_GONE`: the round row is gone once the lock is granted (a concurrent
 *   deletion); the route answers 404 roundNotFound.
 * - `ROUND_NOT_COMPLETED`: another reopen (or a result write) changed the
 *   status while this request waited; the route answers 400 roundNotCompleted.
 */
export type ReopenRoundOutcome =
  | { ok: true }
  | { ok: false; code: "ROUND_GONE" }
  | { ok: false; code: "ROUND_NOT_COMPLETED" };

/**
 * First statement: the round lock (`lockRoundForResultWrite`). A second
 * reopen (or a result write) may have changed the status since the route's
 * check; it is re-checked under the lock so a double reopen answers the same
 * 400 instead of a second audit entry. Then the round goes IN_PROGRESS.
 * Nothing is written on a refusal.
 */
export async function reopenRoundTx(
  tx: Prisma.TransactionClient,
  roundId: string,
): Promise<ReopenRoundOutcome> {
  const lockedStatus = await lockRoundForResultWrite(tx, roundId);
  if (lockedStatus === null) return { ok: false, code: "ROUND_GONE" };
  if (lockedStatus !== "COMPLETED") return { ok: false, code: "ROUND_NOT_COMPLETED" };
  await tx.round.update({
    where: { id: roundId },
    data: { status: "IN_PROGRESS" },
  });
  return { ok: true };
}
