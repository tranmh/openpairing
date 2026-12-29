/**
 * Memory-bound proof for the pg-COPY bulk insert path against the real FIDE
 * Standard list. Runs the same parseFideXmlStreamFromDisk + bulkInsertRatingEntries
 * flow as production, with a heap-log every 10k rows. The user runs this with
 *
 *   NODE_OPTIONS='--max-old-space-size=1536 --expose-gc' \
 *     npx tsx scripts/proof/fide-sync-memory.ts 2>&1 \
 *     | tee scripts/proof/fide-sync-memory.log
 *
 * to mirror the prod 1.5 GB heap limit. Expect heap to stay flat (under
 * ~400 MB) across the full ~500k-row import.
 *
 * Reads the local zip from /tmp/fide-standard.zip — re-fetching on each run
 * would take longer than the import itself.
 */

import "dotenv/config";
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  extractFideXmlToDisk,
  parseFideXmlStreamFromDisk,
} from "@/lib/rating-lists/fide-parser";
import { bulkInsertRatingEntries } from "@/lib/rating-lists/bulk-insert";
import { db } from "@/lib/db";

const ZIP_PATH = "/tmp/fide-standard.zip";
const BATCH_SIZE = 1000;

async function main() {
  const t0 = Date.now();
  console.log(`[proof:fide] Reading zip from ${ZIP_PATH}...`);
  const buffer = await readFile(ZIP_PATH);
  console.log(
    `[proof:fide] Loaded ${(buffer.length / 1024 / 1024).toFixed(1)} MB.`,
  );

  const ratingList = await db.ratingList.create({
    data: {
      type: "FIDE_STANDARD",
      validityPeriod: `proof-${Date.now()}`,
      playerCount: 0,
    },
  });
  console.log(`[proof:fide] RatingList row id=${ratingList.id}`);

  const ts = Date.now();
  const xmlPath = join(tmpdir(), `proof-fide-${ts}.xml`);
  console.log(`[proof:fide] Extracting XML to ${xmlPath}...`);
  await extractFideXmlToDisk(buffer, xmlPath);
  // Drop the buffer reference so V8 can collect the JSZip state.
  // (No reassignment — just let it go out of scope and rely on the parser.)

  let totalInserted = 0;
  let peakHeapMb = 0;
  const startHeapMb = process.memoryUsage().heapUsed / 1024 / 1024;
  console.log(
    `[proof:fide] Streaming entries in batches of ${BATCH_SIZE}, baseline heap ${startHeapMb.toFixed(0)} MB...`,
  );

  try {
    const result = await parseFideXmlStreamFromDisk(
      xmlPath,
      async (batch) => {
        await bulkInsertRatingEntries(
          batch.map((e) => ({
            ratingListId: ratingList.id,
            name: e.name,
            title: e.title,
            rating: e.rating,
            fideId: e.fideId,
            nationalId: e.nationalId,
            birthDate: e.birthDate,
            federation: e.federation,
            sex: e.sex,
            club: e.club,
            kFactor: e.kFactor,
            pkz: null,
            dwzIndex: null,
            membershipActive: null,
          })),
        );
        totalInserted += batch.length;
        if (totalInserted % 10_000 === 0) {
          const heapMb = process.memoryUsage().heapUsed / 1024 / 1024;
          if (heapMb > peakHeapMb) peakHeapMb = heapMb;
          console.log(
            `[proof:fide] ...${totalInserted} entries inserted (heap ${heapMb.toFixed(0)} MB)`,
          );
        }
      },
      { batchSize: BATCH_SIZE },
    );

    const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
    const finalHeapMb = process.memoryUsage().heapUsed / 1024 / 1024;
    console.log(
      `[proof:fide] Done. playerCount=${result.playerCount} validityPeriod=${result.validityPeriod} elapsed=${elapsed}s peakHeap=${peakHeapMb.toFixed(0)} MB finalHeap=${finalHeapMb.toFixed(0)} MB`,
    );
  } finally {
    await rm(xmlPath, { force: true }).catch(() => {});
    // Cascade-clear: drop the proof rating list (and its entries) so subsequent
    // runs see a clean slate.
    await db.ratingList.delete({ where: { id: ratingList.id } }).catch(() => {});
    await db.$disconnect().catch(() => {});
  }
}

main().catch((err) => {
  console.error("[proof:fide] FAILED:", err);
  process.exit(1);
});
