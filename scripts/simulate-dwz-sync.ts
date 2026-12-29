/**
 * Simulate the full DWZ sync (Wertungsportal REST source) against the LOCAL
 * dev database, with per-step wall-clock timing.
 *
 * Runs the exact production chain: download → importDwzZipBuffer (bulk insert,
 * org hierarchy, three captures) → refreshClubsForSync → refreshRankingsForSync.
 *
 * Usage:
 *   npx tsx scripts/simulate-dwz-sync.ts [--force]
 *
 * Refuses to run against anything but localhost — this is a dev-only harness.
 */
import "dotenv/config";

const dbUrl = process.env.DATABASE_URL ?? "";
if (!/localhost|127\.0\.0\.1/.test(dbUrl)) {
  console.error(
    "[simulate-dwz-sync] DATABASE_URL is not local — refusing to run.",
  );
  process.exit(1);
}

const force = process.argv.includes("--force");
const t0 = Date.now();
let last = t0;

function log(line: string) {
  const now = Date.now();
  const total = ((now - t0) / 1000).toFixed(1).padStart(7);
  const delta = ((now - last) / 1000).toFixed(1).padStart(6);
  last = now;
  console.log(`[+${total}s Δ${delta}s] ${line}`);
}

async function main() {
  const { syncDwzRatingList } = await import("@/lib/rating-lists/dwz-sync");
  log(`Starting DWZ sync simulation (force=${force})...`);
  const result = await syncDwzRatingList(log, force);
  log(
    `DONE: players=${result.playerCount} period=${result.validityPeriod} skipped=${result.skipped}`,
  );
  log(`Total wall clock: ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  process.exit(0);
}

main().catch((err) => {
  log(`FAILED: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  process.exit(1);
});
