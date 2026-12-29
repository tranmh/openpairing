/**
 * Memory-bound proof for the pg-COPY bulk insert path against the real DWZ
 * LV-0 list. Same shape as fide-sync-memory.ts. Run with:
 *
 *   NODE_OPTIONS='--max-old-space-size=1536 --expose-gc' \
 *     npx tsx scripts/proof/dwz-sync-memory.ts 2>&1 \
 *     | tee scripts/proof/dwz-sync-memory.log
 *
 * Reads /tmp/dwz-lv0.zip (download once with curl from the URL in
 * src/lib/rating-lists/constants.ts).
 */

import "dotenv/config";
import { readFile } from "node:fs/promises";
import { parseDwzZipStream } from "@/lib/rating-lists/dwz-parser";
import { bulkInsertRatingEntries } from "@/lib/rating-lists/bulk-insert";
import { db } from "@/lib/db";

const ZIP_PATH = "/tmp/dwz-lv0.zip";
const BATCH_SIZE = 1000;

async function main() {
  const t0 = Date.now();
  console.log(`[proof:dwz] Reading zip from ${ZIP_PATH}...`);
  const buffer = await readFile(ZIP_PATH);
  console.log(
    `[proof:dwz] Loaded ${(buffer.length / 1024 / 1024).toFixed(1)} MB.`,
  );

  const ratingList = await db.ratingList.create({
    data: {
      type: "DWZ",
      validityPeriod: `proof-${Date.now()}`,
      playerCount: 0,
    },
  });
  console.log(`[proof:dwz] RatingList row id=${ratingList.id}`);

  let totalInserted = 0;
  let peakHeapMb = 0;
  const startHeapMb = process.memoryUsage().heapUsed / 1024 / 1024;
  console.log(
    `[proof:dwz] Streaming entries in batches of ${BATCH_SIZE}, baseline heap ${startHeapMb.toFixed(0)} MB...`,
  );

  try {
    const result = await parseDwzZipStream(
      buffer,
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
            pkz: e.pkz,
            dwzIndex: e.dwzIndex,
            membershipActive: e.membershipActive,
          })),
        );
        totalInserted += batch.length;
        if (totalInserted % 10_000 === 0) {
          const heapMb = process.memoryUsage().heapUsed / 1024 / 1024;
          if (heapMb > peakHeapMb) peakHeapMb = heapMb;
          console.log(
            `[proof:dwz] ...${totalInserted} entries inserted (heap ${heapMb.toFixed(0)} MB)`,
          );
        }
      },
      { batchSize: BATCH_SIZE },
    );

    const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
    const finalHeapMb = process.memoryUsage().heapUsed / 1024 / 1024;
    console.log(
      `[proof:dwz] Done. playerCount=${result.playerCount} validityPeriod=${result.validityPeriod} elapsed=${elapsed}s peakHeap=${peakHeapMb.toFixed(0)} MB finalHeap=${finalHeapMb.toFixed(0)} MB`,
    );
  } finally {
    await db.ratingList.delete({ where: { id: ratingList.id } }).catch(() => {});
    await db.$disconnect().catch(() => {});
  }
}

main().catch((err) => {
  console.error("[proof:dwz] FAILED:", err);
  process.exit(1);
});
