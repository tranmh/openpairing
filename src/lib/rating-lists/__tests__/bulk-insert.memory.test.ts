import "dotenv/config";
import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { bulkInsertRatingEntries, type BulkRatingEntry } from "../bulk-insert";
import { db } from "@/lib/db";

/**
 * Heap-bound test for the pg-COPY bulk insert path.
 *
 * The leaky `createMany({ skipDuplicates: true })` path grew ~5.5 MB per 1000
 * rows on prod (slope of 5.5 KB/row). A 50k-row run with that slope would
 * push heap by ~270 MB. This test inserts 50k synthetic rows and asserts the
 * heap-used delta from start to finish stays under 100 MB — generous to avoid
 * GC-timing flakes, but fails loudly if anyone reintroduces a per-row leak.
 *
 * Requires `--expose-gc` so global.gc() can force collection between batches.
 * If the runtime doesn't expose it, the test is skipped (the assertion is
 * meaningless without it because V8 timing is non-deterministic).
 *
 * Skipped if DATABASE_URL is missing.
 */

const haveDb = Boolean(process.env.DATABASE_URL);
const haveGc = typeof global.gc === "function";

const BATCHES = 50;
const ROWS_PER_BATCH = 1000;
const HEAP_GROWTH_LIMIT_MB = 100;

function makeBatch(ratingListId: string, batchIndex: number): BulkRatingEntry[] {
  const out: BulkRatingEntry[] = new Array(ROWS_PER_BATCH);
  for (let i = 0; i < ROWS_PER_BATCH; i++) {
    const row = batchIndex * ROWS_PER_BATCH + i;
    out[i] = {
      ratingListId,
      name: `Player,Synthetic-${row}`,
      title: null,
      rating: 1000 + (row % 1500),
      fideId: null,
      nationalId: null,
      birthDate: null,
      federation: null,
      sex: null,
      club: null,
      kFactor: null,
      // Unique pkz so the partial unique index doesn't dedup any rows.
      pkz: `MEM${row.toString().padStart(8, "0")}`,
      dwzIndex: null,
      membershipActive: null,
    };
  }
  return out;
}

describe.runIf(haveDb && haveGc)("bulkInsertRatingEntries — heap stays bounded", () => {
  let listId: string;

  beforeAll(async () => {
    const created = await db.ratingList.create({
      data: {
        type: "DWZ",
        validityPeriod: `mem-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        playerCount: 0,
      },
    });
    listId = created.id;
  });

  afterAll(async () => {
    if (listId) {
      await db.ratingList.delete({ where: { id: listId } }).catch(() => {});
    }
  });

  test(
    `inserting ${BATCHES * ROWS_PER_BATCH} rows in ${BATCHES} batches: heap delta < ${HEAP_GROWTH_LIMIT_MB} MB`,
    async () => {
      // Warm up + initial GC, then capture baseline.
      global.gc!();
      global.gc!();
      const baseline = process.memoryUsage().heapUsed;
      let peakDelta = 0;

      for (let b = 0; b < BATCHES; b++) {
        const batch = makeBatch(listId, b);
        await bulkInsertRatingEntries(batch);
        // Drop the local reference so this batch is collectable.
        // (Reassigning out of scope after the call is enough; explicit nulling
        // is defensive against minifiers preserving the reference.)
        global.gc!();
        const delta = process.memoryUsage().heapUsed - baseline;
        if (delta > peakDelta) peakDelta = delta;
      }

      expect(peakDelta).toBeLessThan(HEAP_GROWTH_LIMIT_MB * 1024 * 1024);
    },
    300_000,
  );
});

describe.runIf(haveDb && !haveGc)("bulkInsertRatingEntries — heap test skipped (no --expose-gc)", () => {
  test.skip("set NODE_OPTIONS='--expose-gc' to enable the heap-bound assertion", () => {});
});
