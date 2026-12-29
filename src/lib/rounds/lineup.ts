/**
 * Lineup edit of a team round, `PATCH /api/tournaments/[id]/rounds/[n]`
 * `{ boardPlayerUpdates }`: change the players on boards that have no result
 * yet (docs/plans/entropy-refactoring-round-2.md, Issue 3).
 *
 * The route keeps the body parsing, the pre-transaction read and check, the
 * transaction opener and the response (a lineup edit writes no backup, audit
 * entry or status sync).
 */
import type { Prisma } from "@/generated/prisma/client";
import { applyLineupUpdates } from "@/lib/results/apply";
import { lockRoundForEntry, LINEUP_PAIRING_INCLUDE, type RoundEntryRefusal } from "@/lib/results/entry";
import {
  lineupResultBoard,
  validateLineupUpdates,
  type LineupTeamPairing,
  type LineupUpdate,
  type ResultValidationError,
} from "@/lib/results/validate";

/**
 * The refusal of a lineup edit. A board with a result is the explained
 * LINEUP_AFTER_RESULT block (class ii, 409; docs/plans/arbiter-flexibility.md,
 * Phase 4) naming the board, the way out the round's result entry; every
 * other lineup error stays the 400 of the validator's key (`INVALID`).
 */
export function lineupRefusal(
  err: ResultValidationError,
  teamPairings: readonly LineupTeamPairing[],
  updates: readonly LineupUpdate[],
  roundNumber: number,
): RoundEntryRefusal {
  if (err.code === "cannotChangeLineupAfterResult") {
    const board = lineupResultBoard(teamPairings, updates);
    return {
      ok: false,
      code: "BLOCKED",
      block: {
        code: "LINEUP_AFTER_RESULT",
        error: { ns: "tournamentApi", key: "cannotChangeLineupAfterResult" },
        params: { board: board ?? "?" },
        workaroundParams: { enterResults: { roundNumber } },
      },
    };
  }
  return { ok: false, code: "INVALID", error: err };
}

/**
 * The transaction body. A lineup edit rewrites board rows of the round:
 * round lock first (global lock order, ./lock.ts), then the boards are
 * validated again as they are under the lock — a result entered on a board
 * while this edit waited still refuses it. Nothing is written on a refusal.
 */
export async function editLineupTx(
  tx: Prisma.TransactionClient,
  input: { roundId: string; roundNumber: number; boardPlayerUpdates: readonly LineupUpdate[] },
): Promise<{ ok: true } | RoundEntryRefusal> {
  const { roundId, roundNumber, boardPlayerUpdates } = input;
  const locked = await lockRoundForEntry(tx, roundId);
  if (!locked.ok) return locked;
  const lockedTeamPairings = await tx.teamPairing.findMany({
    where: { roundId },
    include: LINEUP_PAIRING_INCLUDE,
  });
  const lockedLineupError = validateLineupUpdates(lockedTeamPairings, boardPlayerUpdates);
  if (lockedLineupError) {
    return lineupRefusal(lockedLineupError, lockedTeamPairings, boardPlayerUpdates, roundNumber);
  }
  await applyLineupUpdates(tx, boardPlayerUpdates);
  return { ok: true };
}
