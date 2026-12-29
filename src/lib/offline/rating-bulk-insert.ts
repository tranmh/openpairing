/**
 * The rating-list bulk load on PGlite (docs/plans/offline-single-binary.md,
 * Phase 1 "Raw pg users"): `bulkInsertRatingEntries`
 * (src/lib/rating-lists/bulk-insert.ts) hands over here in the offline profile,
 * where there is no `DATABASE_URL` and no second connection.
 *
 * The same three statements in one transaction — temp table, COPY (from a
 * blob instead of a socket stream: PGlite reads `COPY … FROM '/dev/blob'`
 * from the query's `blob` option), INSERT … SELECT … ON CONFLICT DO NOTHING —
 * so the skip-duplicates rule of the partial unique indexes is the same. The
 * transaction runs on the process's one PGlite instance and queues behind an
 * open Prisma transaction like any other query.
 *
 * A CHECKPOINT follows every batch: PGlite has no checkpointer process, so
 * without it the write-ahead log of a whole list (≈ 576 MB for a million
 * FIDE rows) stays on disk until the next checkpoint (finding 6). With the
 * WAL settings of `openPGlite` it then shrinks back to one segment.
 */
import type { BulkRatingEntry } from "@/lib/rating-lists/bulk-insert";
import { csvLineIterator, copySql, INSERT_SQL, TEMP_TABLE_SQL } from "@/lib/rating-lists/bulk-insert";
import { getOfflinePGlite } from "./prisma-adapter";

/** One batch: the callers already split a list into batches. */
export async function bulkInsertRatingEntriesOffline(entries: BulkRatingEntry[]): Promise<void> {
  if (entries.length === 0) return;
  const blob = new Blob([...csvLineIterator(entries)], { type: "text/csv" });
  const pg = await getOfflinePGlite();
  await pg.transaction(async (tx) => {
    await tx.query(TEMP_TABLE_SQL);
    await tx.query(copySql("'/dev/blob'"), [], { blob });
    await tx.query(INSERT_SQL);
  });
  await pg.exec("CHECKPOINT");
}
