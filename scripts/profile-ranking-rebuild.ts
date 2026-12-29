/**
 * Profile the staged RankingEntry rebuild against the LOCAL dev database.
 *
 * Replays the exact statements rebuildRankings() runs (same SET LOCALs, same
 * transaction shape) but times each stage and EXPLAIN ANALYZEs the stage-3
 * INSERT. Runs inside a transaction that is ROLLED BACK — the live
 * RankingEntry table is untouched.
 *
 * Usage: npx tsx scripts/profile-ranking-rebuild.ts [--explain]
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
  console.error("[profile-ranking-rebuild] DATABASE_URL is not local — refusing.");
  process.exit(1);
}

const explain = process.argv.includes("--explain");

async function timed(client: Client, label: string, sql: string) {
  const t = Date.now();
  const res = await client.query(sql);
  console.log(`${label}: ${((Date.now() - t) / 1000).toFixed(1)}s (${res.rowCount ?? 0} rows)`);
  return res;
}

async function main() {
  const client = new Client({ connectionString: dbUrl });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL synchronous_commit = off`);
    await client.query(`SET LOCAL work_mem = '128MB'`);
    await client.query(`SET LOCAL max_parallel_workers_per_gather = 0`);
    await timed(client, "stage1 _combined", COMBINED_SQL);
    await timed(client, "stage1 ANALYZE", `ANALYZE _combined`);
    await timed(client, "stage2 _ratings", RATINGS_SQL);
    await timed(client, "stage2 ANALYZE", `ANALYZE _ratings`);
    await timed(client, "stage3 DELETE", `DELETE FROM "RankingEntry"`);
    if (explain) {
      const res = await client.query(
        `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) ${buildRankingInsertSql(`"RankingEntry"`)}`,
      );
      console.log(res.rows.map((r) => r["QUERY PLAN"]).join("\n"));
    } else {
      await timed(client, "stage3 INSERT", buildRankingInsertSql(`"RankingEntry"`));
    }
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    await client.end().catch(() => {});
  }
  console.log("(rolled back — RankingEntry untouched)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
