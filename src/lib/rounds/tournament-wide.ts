/**
 * The lock step of the tournament-wide operations that delete rounds,
 * players or teams — reset, TRF re-sync, backup restore, tournament DELETE,
 * the player deletions (./player-deletion.ts) and the team DELETE
 * (./team-deletion.ts) — in the global lock order
 * (./lock.ts), and the bounded re-run when a round appeared while they
 * waited.
 *
 * 1. `lockTournamentRounds` — every round, ascending, FOR UPDATE.
 * 2. The Player rows in one statement: `lockTournamentPlayers` (FOR NO KEY
 *    UPDATE; the reset, which writes no player) or `lockPlayersForDeletion`
 *    (FOR UPDATE; the operations that delete them). With `stagesAndTeams`
 *    also the Stage and Team rows FOR UPDATE (`lockTournamentStagesAndTeams`;
 *    restore and tournament DELETE delete them), in the order a generation
 *    that may be running takes them: without a started round only round 1
 *    can be generated, and it holds the players (rating snapshot) before the
 *    key share of its stage and teams → players first; from round 2 on a
 *    generation takes the stage's and teams' key shares (Round and
 *    TeamPairing inserts) before the players' (pairing inserts) → stages and
 *    teams first. With `teamId` (team DELETE) then that one Team row FOR
 *    UPDATE: after the players, as a round-1 generation takes the players
 *    (rating snapshot) before the key share of its teams; a round-2+
 *    generation holds no player lock that conflicts with the deletion's
 *    FOR NO KEY UPDATE.
 * 3. `lockTournamentRow` (FOR NO KEY UPDATE), unless `tournamentRow: false`
 *    (tournament DELETE: its delete takes the row FOR UPDATE, which waits
 *    for the key share every Round insert holds; holding NO KEY UPDATE
 *    first would wait on a generation that waits on it).
 * 4. A new statement: the round set. A generation that inserted its round
 *    holds its players' or its stage's key share and, past its Tournament
 *    step, the Tournament row — all of which steps 2–3 waited for — so its
 *    round is committed and visible now. A round that is not among the
 *    locked ones (`roundsChanged`) was created while this waited: the caller
 *    ends its transaction before any write and runs it again
 *    (`rerunOnRoundSetChange`), so the delete covers that round with it
 *    locked first. A generation that
 *    comes later waits on these locks and then refuses (its Tournament
 *    step's re-checks in `markStageActive`, or a pairing / round insert
 *    failing the foreign key of a row deleted meanwhile, see
 *    src/lib/pairing/round-generation/participant-fk.ts).
 *
 * Everything the caller then deletes or writes is held already (the rounds
 * and the rows under them, the players, stages and teams) or outside the
 * order, so writing it after the Tournament row keeps the rule.
 */
import type { Prisma, TournamentType } from "@/generated/prisma/client";
import {
  hasStartedRound,
  lockPlayersForDeletion,
  lockTeamForDeletion,
  lockTournamentPlayers,
  lockTournamentRounds,
  lockTournamentRow,
  lockTournamentStagesAndTeams,
  readTournamentRoundIds,
} from "./lock";

type Tx = Prisma.TransactionClient;

/**
 * How often a tournament-wide operation runs its transaction when a round
 * appeared while it waited; the last attempt proceeds (its delete statement
 * covers the round, without having locked it first).
 */
export const ROUND_SET_ATTEMPTS = 3;

export interface TournamentWideLockOptions {
  /**
   * The Player rows: `update` locks every player FOR NO KEY UPDATE; `delete`
   * locks one player (`playerId`) or every player (`null`) FOR UPDATE.
   */
  players?: { mode: "update" } | { mode: "delete"; playerId: string | null };
  /** Also the Stage and Team rows, FOR UPDATE (operations that delete them). */
  stagesAndTeams?: boolean;
  /** One Team row FOR UPDATE after the players (the team DELETE). */
  teamId?: string;
  /** Take the Tournament row before the round-set re-read (default true). */
  tournamentRow?: boolean;
}

export interface TournamentWideLock {
  /** The rounds locked in step 1, ascending. */
  roundIds: string[];
  /** The players locked in step 2 (empty without `players`). */
  playerIds: string[];
  /** The team locked in step 2 (`null` without `teamId` or when it is gone). */
  teamId: string | null;
  /** A round exists that step 1 did not lock (created while this waited). */
  roundsChanged: boolean;
  /** The tournament's type, read with the Tournament row lock (null without it). */
  tournamentType: TournamentType | null;
}

/** Steps 1–4 above. */
export async function lockTournamentWide(
  tx: Tx,
  tournamentId: string,
  options: TournamentWideLockOptions = {},
): Promise<TournamentWideLock> {
  const roundIds = await lockTournamentRounds(tx, tournamentId);
  let playerIds: string[] = [];
  const lockPlayers = async () => {
    const { players } = options;
    if (!players) return;
    playerIds =
      players.mode === "update"
        ? await lockTournamentPlayers(tx, tournamentId)
        : await lockPlayersForDeletion(tx, tournamentId, players.playerId);
  };
  if (options.stagesAndTeams && (await hasStartedRound(tx, tournamentId))) {
    await lockTournamentStagesAndTeams(tx, tournamentId);
    await lockPlayers();
  } else {
    await lockPlayers();
    if (options.stagesAndTeams) await lockTournamentStagesAndTeams(tx, tournamentId);
  }
  const teamId = options.teamId ? await lockTeamForDeletion(tx, tournamentId, options.teamId) : null;
  const tournamentType = options.tournamentRow !== false ? await lockTournamentRow(tx, tournamentId) : null;
  const locked = new Set(roundIds);
  const roundsNow = await readTournamentRoundIds(tx, tournamentId);
  return { roundIds, playerIds, teamId, roundsChanged: roundsNow.some((id) => !locked.has(id)), tournamentType };
}

/** Returned by an attempt that saw `roundsChanged`, before it wrote anything. */
export const RERUN = Symbol("rerun");

/**
 * Runs `attempt` (one transaction) until it returns something other than
 * `RERUN`, at most `ROUND_SET_ATTEMPTS` times: `finalAttempt` is true on the
 * last one, which must proceed. An attempt returns `RERUN` right after
 * `lockTournamentWide`, before any write (its transaction then commits
 * nothing but its locks); anything that must happen once per request — the
 * auto-backup, an audit entry — comes before this call or after the check.
 */
export async function rerunOnRoundSetChange<T>(
  attempt: (finalAttempt: boolean) => Promise<T | typeof RERUN>,
): Promise<T> {
  for (let n = 1; ; n++) {
    const outcome = await attempt(n >= ROUND_SET_ATTEMPTS);
    if (outcome !== RERUN) return outcome as T;
  }
}
