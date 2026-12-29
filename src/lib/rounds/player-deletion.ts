/**
 * Locks and guard of the player deletions (`DELETE /api/tournaments/[id]/
 * players/[playerId]`, `DELETE /api/tournaments/[id]/players`), in the global
 * lock order (./lock.ts).
 *
 * Deleting a player cascades to rows under rounds (the white side of its
 * Pairing / BoardPairing rows, its ExcludedRound and ResultDispute rows) and
 * nulls the black side. The guard therefore refuses a player with any game,
 * and it must see the games of a generation running at the same time:
 *
 * 1. `lockTournamentRounds` — the rounds first (tournament-wide operation).
 * 2. `lockPlayersForDeletion` — the player row(s) `FOR UPDATE`. Round-1
 *    generation holds every player of the tournament from its rating
 *    snapshot until commit, and every generation holds the FK key share of
 *    each player its pairings name; both conflict with `FOR UPDATE`. A
 *    generation that got there first has committed when this returns (the
 *    guard below sees its games); one that comes later waits, finds the row
 *    gone and refuses with its 409 (the FK refusal of the rounds POST, or
 *    `markStageActive`'s participant re-read for round 1).
 * 3. `lockTournamentRow` — the Tournament row last: every generation that
 *    passed its Tournament step has committed.
 * 4. New statements: the round set (a round committed while this waited is
 *    not among the locked ones → the caller runs the transaction again, so
 *    the rows under it are written only with it locked) and then the guard
 *    (`countPlayerGames`).
 *
 * Writing the rows under the locked rounds (the cascade) after the
 * Tournament row keeps the order: nobody else can hold a row under a round
 * this transaction holds.
 */
import type { Prisma, TournamentType } from "@/generated/prisma/client";
import { lockTournamentWide, ROUND_SET_ATTEMPTS } from "./tournament-wide";

type Tx = Prisma.TransactionClient;

/**
 * How often a deletion re-runs its transaction for rounds created while it
 * waited; the last attempt proceeds. The cap every tournament-wide
 * operation shares (./tournament-wide.ts).
 */
export const PLAYER_DELETION_ATTEMPTS = ROUND_SET_ATTEMPTS;

export interface PlayerDeletionLock {
  /** The player ids locked (one or none for a single delete). */
  playerIds: string[];
  /** A round exists that the deletion did not lock (created while it waited). */
  roundsChanged: boolean;
  /** The tournament's type, from the Tournament row lock. */
  tournamentType: TournamentType | null;
}

/**
 * Steps 1–4a above: the locks, then the round set re-read under them
 * (`lockTournamentWide`, ./tournament-wide.ts).
 */
export async function lockForPlayerDeletion(
  tx: Tx,
  tournamentId: string,
  playerId: string | null,
): Promise<PlayerDeletionLock> {
  const { playerIds, roundsChanged, tournamentType } = await lockTournamentWide(tx, tournamentId, {
    players: { mode: "delete", playerId },
  });
  return { playerIds, roundsChanged, tournamentType };
}

/**
 * The deletion guard: games (Pairing and BoardPairing rows, either colour)
 * of one player, or of every player of the tournament. Read after
 * `lockForPlayerDeletion`.
 */
export async function countPlayerGames(
  tx: { pairing: Pick<Tx["pairing"], "count">; boardPairing: Pick<Tx["boardPairing"], "count"> },
  target: { tournamentId: string; playerId: string | null },
): Promise<number> {
  const { tournamentId, playerId } = target;
  if (playerId) {
    const either = { OR: [{ whitePlayerId: playerId }, { blackPlayerId: playerId }] };
    return (await tx.pairing.count({ where: either })) + (await tx.boardPairing.count({ where: either }));
  }
  return (
    (await tx.pairing.count({ where: { round: { tournamentId } } })) +
    (await tx.boardPairing.count({ where: { teamPairing: { round: { tournamentId } } } }))
  );
}
