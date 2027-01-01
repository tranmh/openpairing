/**
 * A new participant in a finished tournament (follow-up F-A2 of Altbach
 * FINDING-21): adding a player or a team, approving a registration or a
 * team registration, a bulk import — every way a new entrant gets into a
 * tournament whose status is COMPLETED — would change its final standings,
 * prize list and rating report after the fact. Refused as an explained
 * class-ii block; the way out is the overview's "Reopen", then add again.
 * The player move answers its own MOVE_DEST_COMPLETED (same rule,
 * `moveDestCompletedBlock`).
 *
 * Checked where the entry's starting rank is read, under the Tournament row
 * (`nextStartingRank` / `nextTeamStartingRank`, src/lib/starting-rank.ts):
 * they throw `EntryClosed`, which rolls the transaction back; the routes'
 * `onError` (`lateEntryConflictResponse`, src/lib/api/late-entry.ts) answers
 * the explained 409. A tournament finished while the add waited is seen.
 */
import type { BlockInstance } from "@/lib/blocks/response";
import { isKnockoutTournament } from "@/lib/tournament-types";

export function isEntryClosed(status: string): boolean {
  return status === "COMPLETED";
}

/**
 * The block of an entry into a finished tournament. A knockout (individual or
 * team) completes by its bracket and has no "Reopen" (its overview hides the
 * status control): its way out is a copy of the tournament instead.
 */
export function entryCompletedBlock(tournament: { id: string; name: string; type?: string | null }): BlockInstance {
  const params = { tournament: tournament.name };
  const knockout = tournament.type ? isKnockoutTournament(tournament.type) : false;
  return {
    code: "ENTRY_TOURNAMENT_COMPLETED",
    error: { ns: "blocks", key: "reason.ENTRY_TOURNAMENT_COMPLETED", params },
    params,
    workarounds: knockout ? ["copyTournament"] : ["reopenTournamentToAdd"],
    ...(knockout
      ? {}
      : { workaroundParams: { reopenTournamentToAdd: { tournamentId: tournament.id, tournament: tournament.name } } }),
  };
}

/**
 * The block of a player move into a finished tournament (MOVE_DEST_COMPLETED,
 * Altbach FINDING-21). Answered on the SOURCE's route, so every way out names
 * the target through its `tournamentId` param. Reopen exists on the target's
 * overview for every type but the knockouts (individual and team), whose
 * overview has no "Reopen" (the bracket decides the end, F-B8): there the
 * way out is a copy of the target.
 */
export function moveDestCompletedBlock(destination: { id: string; name: string; type?: string | null }): BlockInstance {
  const params = { target: destination.name };
  const knockout = destination.type ? isKnockoutTournament(destination.type) : false;
  const target = { tournamentId: destination.id, tournament: destination.name };
  return {
    code: "MOVE_DEST_COMPLETED",
    error: { ns: "blocks", key: "reason.MOVE_DEST_COMPLETED", params },
    params,
    workarounds: knockout ? ["copyTournament"] : ["reopenTournament"],
    workaroundParams: knockout ? { copyTournament: target } : { reopenTournament: target },
  };
}

/** Thrown inside an entering transaction when the tournament is finished. */
export class EntryClosed extends Error {
  constructor(readonly tournament: { id: string; name: string; type?: string | null }) {
    super(`Tournament ${tournament.id} is completed: no new participant`);
    this.name = "EntryClosed";
  }
}

/** Thrown inside an entering transaction of a 1-against-1 match that has its two players. */
export class MatchFull extends Error {
  constructor(tournamentId: string) {
    super(`Tournament ${tournamentId} is a match of two players`);
    this.name = "MatchFull";
  }
}

export function isEntryClosedError(err: unknown): err is EntryClosed {
  return err instanceof EntryClosed;
}

/** Throws `EntryClosed` for a finished tournament (the row read under the lock). */
export function assertEntryOpen(
  tournamentId: string,
  row: { status?: string; name?: string; type?: string } | null,
): void {
  if (row?.status && isEntryClosed(row.status)) {
    throw new EntryClosed({ id: tournamentId, name: row.name ?? "", type: row.type ?? null });
  }
}
