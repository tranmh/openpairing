/**
 * One-time cleanup of DWZ same-index duplicate snapshots — the companion to
 * the correction branch in src/lib/rating-lists/capture-rating-history.ts.
 * Semantics and scope live in src/lib/rating-lists/dedupe-dwz-index-snapshots.ts.
 *
 * ── Usage ─────────────────────────────────────────────────────────────────
 *   npx tsx scripts/dedupe-dwz-index-snapshots.ts            # dry run (default)
 *   npx tsx scripts/dedupe-dwz-index-snapshots.ts --apply    # actually fix
 *
 * Uses DATABASE_URL. Against production, run it from a dev machine through an
 * SSH tunnel (the prod app image has no tsx/source tree):
 *   ssh -N -L 15432:localhost:5432 root@openpairing01 &
 *   DATABASE_URL="postgresql://openpairing2:<pw>@localhost:15432/openpairing2" \
 *     npx tsx scripts/dedupe-dwz-index-snapshots.ts --apply
 * The prod migration adding RatingHistorySnapshot.correctedAt must be deployed
 * first (the script fails cleanly on the missing column otherwise).
 *
 * Idempotent — a second run finds no duplicate groups and changes nothing.
 */
import "dotenv/config";
import { Client } from "pg";
import {
  dedupeDwzIndexSnapshots,
  previewDwzIndexDedupe,
} from "@/lib/rating-lists/dedupe-dwz-index-snapshots";

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  const client = new Client({ connectionString });
  await client.connect();
  try {
    const preview = await previewDwzIndexDedupe(client);
    console.log(
      `[DWZ Dedupe] ${preview.groups} duplicate (player, index) group(s): ` +
        `${preview.rowsToDelete} row(s) to delete, ` +
        `${preview.keepersToCorrect} keeper(s) to correct in place.`,
    );
    if (preview.sample.length > 0) {
      console.log(`[DWZ Dedupe] Largest spreads:`);
      for (const s of preview.sample) {
        console.log(
          `  ${s.subjectKey} index ${s.dwzIndex}: ${s.rows} rows, ` +
            `${s.firstRating} → ${s.latestRating} (spread ${s.spread})`,
        );
      }
    }

    if (!apply) {
      console.log(`[DWZ Dedupe] Dry run — pass --apply to execute.`);
      return;
    }
    if (preview.groups === 0) {
      console.log(`[DWZ Dedupe] Nothing to do.`);
      return;
    }

    const result = await dedupeDwzIndexSnapshots(client);
    console.log(
      `[DWZ Dedupe] Done: ${result.groups} group(s) collapsed — ` +
        `${result.corrected} snapshot(s) corrected, ${result.deleted} deleted.`,
    );
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
