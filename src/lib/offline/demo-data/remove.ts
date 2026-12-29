/**
 * "Remove demo data" (docs/plans/offline-single-binary.md, Phase 2c): deletes
 * exactly the rows the record names, never anything found by name.
 *
 * Order and paths:
 * 1. Each recorded tournament the way `DELETE /api/tournaments/[id]` deletes
 *    one: in its own transaction, in the global lock order
 *    (`lockTournamentWide`: rounds ascending, players FOR UPDATE, Stage and
 *    Team rows, no NO KEY UPDATE on the Tournament row), re-run when a round
 *    appeared meanwhile (`rerunOnRoundSetChange`), the held rounds then the
 *    tournament (`deleteMany`: an already-gone tournament is no error); then
 *    its stored image files (`deleteAllTournamentImages`). The same
 *    statements as the route, pinned by `remove.test.ts` against the route.
 *    Everything a tournament owns cascades with it.
 * 2. The recorded event. A tournament the user attached to it is detached
 *    (`Tournament.eventId` ON DELETE SET NULL), not deleted.
 * 3. The recorded player profiles (badges, erasure requests cascade), the
 *    arbiter alias and the rating lists (entries cascade). Nothing outside
 *    the seed points at them by a foreign key.
 * 4. The recorded users — each only when no row references it any more
 *    (every foreign key to "User", read from the catalogue, so a future table
 *    is covered). A demo user the user made a collaborator on their own
 *    tournament, say, is kept and reported.
 * 5. The record itself, last: a removal killed half-way leaves it (state
 *    `removing`) and simply runs again — every step tolerates rows already
 *    gone.
 *
 * Each step is its own short statement or transaction, so other requests
 * get the one PGlite session between them.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { deleteAllTournamentImages } from "@/lib/images/service";
import { lockTournamentWide, rerunOnRoundSetChange, RERUN } from "@/lib/rounds/tournament-wide";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import type { DemoDataRecord } from "./record";
import { deleteDemoDataRecord } from "./store";

export interface RemovalProgress {
  done: number;
  total: number;
}

export interface RemovalResult {
  tournamentsRemoved: number;
  /** Recorded users still referenced by data that is not the seed's: kept. */
  keptUserIds: string[];
}

/**
 * One tournament, as `DELETE /api/tournaments/[id]` deletes it. Returns whether a row went.
 * `other` (Phase 3b: the sync's re-key of a local tournament in a test's own
 * database): that database instead of the app's, and no image files are
 * touched (the storage layer belongs to the app's database).
 */
export async function deleteTournamentAsTheRouteDoes(id: string, other?: PrismaClient): Promise<boolean> {
  const client = other ?? db;
  const deleted = await rerunOnRoundSetChange((finalAttempt) =>
    client.$transaction(async (tx) => {
      const lock = await lockTournamentWide(tx, id, {
        players: { mode: "delete", playerId: null },
        stagesAndTeams: true,
        tournamentRow: false,
      });
      if (lock.roundsChanged && !finalAttempt) return RERUN;
      await tx.round.deleteMany({ where: { tournamentId: id } });
      return (await tx.tournament.deleteMany({ where: { id } })).count;
    }, TOURNAMENT_WRITE_TX),
  );
  if (!other) await deleteAllTournamentImages(id);
  return deleted > 0;
}

/** The foreign-key columns that reference "User"."id", from the catalogue. */
async function userReferenceColumns(): Promise<Array<{ table: string; column: string }>> {
  return db.$queryRaw<Array<{ table: string; column: string }>>`
    SELECT cl.relname AS "table", a.attname AS "column"
    FROM pg_constraint c
    JOIN pg_class cl ON cl.oid = c.conrelid
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.contype = 'f' AND c.confrelid = '"User"'::regclass
    ORDER BY 1, 2`;
}

const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;

/** Is any row still pointing at this user? */
async function isUserReferenced(
  userId: string,
  columns: Array<{ table: string; column: string }>,
): Promise<boolean> {
  for (const { table, column } of columns) {
    // Identifiers from the catalogue (quoted), the id as a parameter.
    const rows = await db.$queryRawUnsafe<Array<{ one: number }>>(
      `SELECT 1 AS one FROM ${quoteIdent(table)} WHERE ${quoteIdent(column)} = $1 LIMIT 1`,
      userId,
    );
    if (rows.length > 0) return true;
  }
  return false;
}

export async function removeRecordedDemoData(
  record: DemoDataRecord,
  onProgress: (progress: RemovalProgress) => void = () => {},
): Promise<RemovalResult> {
  const { rows } = record;
  const total = rows.tournament.length + 2;
  let done = 0;
  const step = () => onProgress({ done: ++done, total });
  onProgress({ done, total });

  let tournamentsRemoved = 0;
  for (const id of rows.tournament) {
    if (await deleteTournamentAsTheRouteDoes(id)) tournamentsRemoved++;
    step();
  }

  await db.event.deleteMany({ where: { id: { in: rows.event } } });
  await db.playerProfile.deleteMany({ where: { id: { in: rows.playerProfile } } });
  await db.arbiterAlias.deleteMany({ where: { id: { in: rows.arbiterAlias } } });
  await db.ratingList.deleteMany({ where: { id: { in: rows.ratingList } } });
  step();

  const columns = rows.user.length > 0 ? await userReferenceColumns() : [];
  const keptUserIds: string[] = [];
  for (const userId of rows.user) {
    if (await isUserReferenced(userId, columns)) keptUserIds.push(userId);
    else await db.user.deleteMany({ where: { id: userId } });
  }

  await deleteDemoDataRecord();
  step();
  return { tournamentsRemoved, keptUserIds };
}
