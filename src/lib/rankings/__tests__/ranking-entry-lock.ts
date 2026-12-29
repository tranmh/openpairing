/**
 * Serializes the integration files that change the whole RankingEntry table
 * or assert over the whole of it (refresh-rankings, backfill-percentile-
 * snapshots, percentile-map-query).
 *
 * RankingEntry is one global derived table: a rebuild recomputes every
 * stored percentile over every row, and the percentile pins read the whole
 * table back (the ALL bracket counts every active rated row). The files run
 * in parallel workers against one database, so one file's rebuild, or its
 * rows inserted or deleted without a rebuild, landed between another file's
 * rebuild and its read: refresh-rankings' TS mirror then counted another
 * population than the stored value (98.5 vs 97.1 after
 * backfill-percentile-snapshots deleted its rows), and a rebuild drops the
 * rows percentile-map-query inserted by hand.
 *
 * Each of those files holds this session-level advisory lock from its
 * beforeAll to its afterAll, on its own connection. The key differs from the
 * rebuild's transaction lock (RANKING_REFRESH_LOCK_KEY), which the file's own
 * rebuilds still take.
 */
import { Client } from "pg";

const RANKING_ENTRY_TEST_LOCK_KEY = "ranking-entry-integration-tests";

/** Long enough to wait for another file's whole run (refresh-rankings: ~1.5 min). */
export const RANKING_ENTRY_LOCK_WAIT_MS = 10 * 60 * 1000;

/** Waits for the lock; the returned function releases it and closes the connection. */
export async function holdRankingEntryTestLock(): Promise<() => Promise<void>> {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  await client.query("SELECT pg_advisory_lock(hashtext($1))", [RANKING_ENTRY_TEST_LOCK_KEY]);
  return async () => {
    try {
      await client.query("SELECT pg_advisory_unlock(hashtext($1))", [RANKING_ENTRY_TEST_LOCK_KEY]);
    } finally {
      await client.end();
    }
  };
}
