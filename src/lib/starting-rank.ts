/**
 * The next free starting rank of a tournament, for a transaction that enters
 * new players (an add, a bulk import, a registration approval) or teams (a
 * team add, a team registration approval).
 *
 * `max(startingRank) + 1` read outside a lock gave two entries made at the
 * same moment the same rank (Altbach FINDING-11: the starting list, the
 * reports and the engine's input order showed two players with one number).
 * The read happens under the Tournament row (`lockTournamentRow`, FOR NO KEY
 * UPDATE), so two entering transactions of one tournament take turns: the
 * second reads the maximum after the first committed its rows.
 *
 * An entry into a finished tournament (status COMPLETED, read under the same
 * lock) is refused here: `EntryClosed` (src/lib/late-entry/completed.ts),
 * which the routes answer with the explained 409 ENTRY_TOURNAMENT_COMPLETED
 * (F-A2) — the transaction rolls back, nothing is written.
 *
 * Lock order (src/lib/rounds/lock.ts): the Tournament row is the last lock.
 * A caller locks the rounds it writes missed-round byes into first
 * (`lockMissedRounds`), then calls this, then creates the new Player rows and
 * their bye rows (under the rounds it holds) — new rows, no further lock on
 * an existing Round or Player row. A FIDE-mode revoke then updates the
 * Tournament row it holds.
 *
 * A player move cannot take the Tournament row before its writes (it locks
 * both tournaments' rounds and players first, the Tournament rows last):
 * it writes provisional ranks and settles them with `settleStartingRanks`
 * once it holds the destination's row.
 */
import type { Prisma } from "@/generated/prisma/client";
import { assertEntryOpen, MatchFull } from "@/lib/late-entry/completed";
import { MATCH_PLAYERS } from "@/lib/match-format/match";
import { lockTournamentRowForEntry } from "@/lib/rounds/lock";

export async function nextStartingRank(
  tx: Pick<Prisma.TransactionClient, "$queryRaw" | "player">,
  tournamentId: string,
  /** How many players the transaction enters. */
  adding = 1,
): Promise<number> {
  const row = await lockTournamentRowForEntry(tx, tournamentId);
  assertEntryOpen(tournamentId, row);
  if (row?.isMatch && (await tx.player.count({ where: { tournamentId, active: true } })) + adding > MATCH_PLAYERS) throw new MatchFull(tournamentId);
  const max = await tx.player.aggregate({
    where: { tournamentId },
    _max: { startingRank: true },
  });
  return (max._max.startingRank ?? 0) + 1;
}

/** `nextStartingRank` for Team rows (team add, team registration approval). */
export async function nextTeamStartingRank(
  tx: Pick<Prisma.TransactionClient, "$queryRaw" | "team">,
  tournamentId: string,
): Promise<number> {
  assertEntryOpen(tournamentId, await lockTournamentRowForEntry(tx, tournamentId));
  const max = await tx.team.aggregate({
    where: { tournamentId },
    _max: { startingRank: true },
  });
  return (max._max.startingRank ?? 0) + 1;
}

/**
 * The final starting ranks of rows a transaction put into a tournament with
 * provisional ranks (a player move: re-pointed or copied rows): they follow
 * every other row of the tournament, in the given order. The caller holds
 * the tournament's row already (`lockTournamentRows`), so an add waiting for
 * it reads the maximum after this commit, and one that committed before is
 * seen here. Writes only the rows whose rank changes (rows the transaction
 * created or holds — allowed after the Tournament row).
 */
export async function settleStartingRanks(
  tx: Pick<Prisma.TransactionClient, "player">,
  tournamentId: string,
  playerIds: readonly string[],
): Promise<Map<string, number>> {
  const ranks = new Map<string, number>();
  if (playerIds.length === 0) return ranks;
  const others = await tx.player.aggregate({
    where: { tournamentId, id: { notIn: [...playerIds] } },
    _max: { startingRank: true },
  });
  const current = await tx.player.findMany({
    where: { id: { in: [...playerIds] } },
    select: { id: true, startingRank: true },
  });
  const currentRank = new Map(current.map((p) => [p.id, p.startingRank]));
  let next = (others._max.startingRank ?? 0) + 1;
  for (const id of playerIds) {
    const rank = next++;
    ranks.set(id, rank);
    if (currentRank.get(id) !== rank) {
      await tx.player.update({ where: { id }, data: { startingRank: rank } });
    }
  }
  return ranks;
}
