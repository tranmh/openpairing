/**
 * Locks and guard of the team DELETE (`DELETE /api/tournaments/[id]/teams/
 * [teamId]`), in the global lock order (./lock.ts, ./tournament-wide.ts).
 *
 * Deleting a team cascades to its TeamMember and StageSlot rows; a
 * TeamPairing naming it as home team refuses the delete (ON DELETE
 * RESTRICT, a P2003 500), one naming it as away team is turned into a bye
 * (ON DELETE SET NULL) while its BoardPairings keep the removed members —
 * written into a round the deletion does not hold. The guard therefore
 * refuses a team with any team match, and it must see the matches of a
 * generation running at the same time:
 *
 * 1. `lockTournamentRounds` — the rounds first (tournament-wide operation).
 * 2. `lockTournamentPlayers` — every player, one statement (FOR NO KEY
 *    UPDATE). Round-1 generation holds every player from its rating
 *    snapshot until commit, before it takes any team's key share (a
 *    round-robin round 1 writes StageSlot rows naming the teams, the
 *    TeamPairings follow): a round-1 generation that got there first has
 *    committed when this returns, one that comes later waits for the
 *    deletion.
 * 3. `lockTeamForDeletion` — the team row FOR UPDATE, which conflicts with
 *    the key share of every TeamPairing / StageSlot insert naming it: a
 *    round-2+ generation that paired the team has committed when this
 *    returns; one that has not waits, finds the team gone and refuses with
 *    the participant 409 (src/lib/pairing/round-generation/participant-fk.ts).
 * 4. `lockTournamentRow` — the Tournament row: every generation that passed
 *    its Tournament step has committed.
 * 5. New statements: the round set (a round committed while this waited is
 *    not among the locked ones → the caller runs the transaction again) and
 *    then the guard (`countTeamMatches`).
 *
 * The cascade (TeamMember, StageSlot) after the Tournament row keeps the
 * order: TeamMember rows are outside it, StageSlot rows are Stage rows,
 * which come after the Tournament row.
 */
import type { Prisma } from "@/generated/prisma/client";
import { lockTournamentWide, type TournamentWideLock } from "./tournament-wide";

type Tx = Prisma.TransactionClient;

/** Steps 1–5a above: the locks, then the round set re-read under them. */
export async function lockForTeamDeletion(tx: Tx, tournamentId: string, teamId: string): Promise<TournamentWideLock> {
  return lockTournamentWide(tx, tournamentId, { players: { mode: "update" }, teamId });
}

/** The deletion guard: team matches naming the team (home or away). Read after `lockForTeamDeletion`. */
export async function countTeamMatches(
  tx: { teamPairing: Pick<Tx["teamPairing"], "count"> },
  teamId: string,
): Promise<number> {
  return tx.teamPairing.count({ where: { OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] } });
}
