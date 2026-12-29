/**
 * Experiment: how much of the stage-3 INSERT cost is index maintenance?
 *
 * Builds the same _combined/_ratings temp tables, then:
 *   A. INSERT into an index-less clone of RankingEntry  (heap-only cost)
 *   B. CREATE all RankingEntry indexes on the filled clone (bulk-build cost)
 * Everything runs in one transaction that is ROLLED BACK.
 *
 * Usage: npx tsx scripts/profile-insert-variants.ts
 */
import "dotenv/config";
import { Client } from "pg";
import {
  COMBINED_SQL,
  RATINGS_SQL,
  buildRankingInsertSql,
} from "@/lib/rankings/refresh-rankings";

const dbUrl = process.env.DATABASE_URL ?? "";
if (!/localhost|127\.0\.0\.1/.test(dbUrl)) {
  console.error("[profile-insert-variants] DATABASE_URL is not local — refusing.");
  process.exit(1);
}

async function timed(client: Client, label: string, sql: string) {
  const t = Date.now();
  const res = await client.query(sql);
  console.log(`${label}: ${((Date.now() - t) / 1000).toFixed(1)}s (${res.rowCount ?? 0} rows)`);
  return res;
}

async function main() {
  const client = new Client({ connectionString: dbUrl });
  await client.connect();

  // Grab the real index definitions up front (outside the tx).
  const idx = await client.query<{ indexdef: string; indexname: string }>(
    `SELECT indexname, indexdef FROM pg_indexes
     WHERE tablename = 'RankingEntry' AND schemaname = 'public'`,
  );

  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL synchronous_commit = off`);
    await client.query(`SET LOCAL work_mem = '128MB'`);
    await client.query(`SET LOCAL maintenance_work_mem = '256MB'`);
    await client.query(`SET LOCAL max_parallel_workers_per_gather = 0`);
    await client.query(`SET LOCAL jit = off`);
    await timed(client, "stage1 _combined", COMBINED_SQL);
    await client.query(`ANALYZE _combined`);
    await timed(client, "stage2 _ratings", RATINGS_SQL);
    await client.query(`ANALYZE _ratings`);

    // A: index-less clone fed by the exact same INSERT statement.
    await client.query(
      `CREATE TABLE "RankingEntry_noidx" (LIKE "RankingEntry" INCLUDING DEFAULTS)`,
    );
    await timed(
      client,
      "A: INSERT (no indexes, jit off)",
      buildRankingInsertSql(`"RankingEntry_noidx"`),
    );

    // B: build every production index on the filled clone.
    const tB = Date.now();
    for (const row of idx.rows) {
      const def = row.indexdef
        .replace(/ INDEX "(.+?)" ON/, ` INDEX "$1_noidx" ON`)
        .replace(`ON public."RankingEntry"`, `ON "RankingEntry_noidx"`);
      const t = Date.now();
      await client.query(def);
      console.log(`  build ${row.indexname}: ${((Date.now() - t) / 1000).toFixed(1)}s`);
    }
    console.log(`B: all ${idx.rows.length} indexes: ${((Date.now() - tB) / 1000).toFixed(1)}s`);
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    await client.end().catch(() => {});
  }
  console.log("(rolled back)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
