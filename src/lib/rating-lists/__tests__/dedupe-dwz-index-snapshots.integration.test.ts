import "dotenv/config";
import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { Client } from "pg";
import { db } from "@/lib/db";
import {
  dedupeDwzIndexSnapshots,
  previewDwzIndexDedupe,
} from "../dedupe-dwz-index-snapshots";

// Hits the local Postgres. Verifies the one-time cleanup of DWZ same-index
// duplicate snapshots: nu-era groups collapse to the oldest row carrying the
// newest rating + correctedAt; legacy groups (validityPeriod null) and other
// types stay untouched. Skipped without DATABASE_URL.

const haveDb = Boolean(process.env.DATABASE_URL);

const RUN = `IT${Date.now()}${Math.floor(Math.random() * 1e6)}`;
const key = (s: string) => `${RUN}${s}`;

function snap(
  subjectKey: string,
  rating: number,
  dwzIndex: number | null,
  observedAt: string,
  validityPeriod: string | null,
  type: "DWZ" | "FIDE_STANDARD" = "DWZ",
) {
  return {
    type,
    subjectKey,
    rating,
    dwzIndex,
    validityPeriod,
    observedAt: new Date(observedAt),
  };
}

describe.runIf(haveDb)("dedupeDwzIndexSnapshots — one-time cleanup", () => {
  let client: Client;

  beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
  });

  afterAll(async () => {
    await db.ratingHistorySnapshot.deleteMany({
      where: { subjectKey: { startsWith: RUN } },
    });
    await client.end().catch(() => {});
  });

  test("collapses nu-era duplicate groups and leaves everything else alone", async () => {
    await db.ratingHistorySnapshot.createMany({
      data: [
        // nu-era duplicate: index 31 first seen 1490, republished as 1512.
        snap(key("dup"), 1426, 30, "2026-08-03", "202632"),
        snap(key("dup"), 1490, 31, "2026-08-17", "202634"),
        snap(key("dup"), 1512, 31, "2026-08-24", "202635"),
        // three-variant group: only the newest value survives.
        snap(key("tri"), 1000, 5, "2026-06-01", "202623"),
        snap(key("tri"), 1010, 5, "2026-06-08", "202624"),
        snap(key("tri"), 1020, 5, "2026-06-15", "202625"),
        // legacy group (validityPeriod null) — out of scope, must survive.
        snap(key("leg"), 900, 7, "2024-01-01", null),
        snap(key("leg"), 910, 7, "2024-02-01", null),
        // mixed legacy+nu group — bool_and(validityPeriod not null) is false.
        snap(key("mix"), 950, 9, "2025-01-01", null),
        snap(key("mix"), 960, 9, "2026-07-06", "202628"),
        // healthy nu-era history — untouched.
        snap(key("ok"), 1400, 20, "2026-07-13", "202629"),
        snap(key("ok"), 1420, 21, "2026-07-20", "202630"),
        // FIDE rows share null dwzIndex by design — never grouped.
        snap(key("fide"), 2400, null, "2026-06-01", "2026-06", "FIDE_STANDARD"),
        snap(key("fide"), 2410, null, "2026-07-01", "2026-07", "FIDE_STANDARD"),
      ],
    });

    // Scoped to this run's keys so the shared dev DB's own duplicates (real
    // data) are never touched by the test.
    const scope = { subjectKeyLike: `${RUN}%` };
    const preview = await previewDwzIndexDedupe(client, {
      ...scope,
      sampleSize: 100,
    });
    expect(preview.groups).toBe(2);
    expect(preview.rowsToDelete).toBe(3); // 1 from "dup", 2 from "tri"
    expect(preview.keepersToCorrect).toBe(2);
    expect(preview.sample.map((s) => s.subjectKey).sort()).toEqual([
      key("dup"),
      key("tri"),
    ]);

    const result = await dedupeDwzIndexSnapshots(client, scope);
    expect(result).toEqual({ groups: 2, corrected: 2, deleted: 3 });

    const dup = await db.ratingHistorySnapshot.findMany({
      where: { subjectKey: key("dup") },
      orderBy: { observedAt: "asc" },
    });
    expect(dup).toHaveLength(2); // index 30 + collapsed index 31
    expect(dup[1]).toMatchObject({
      rating: 1512, // newest value …
      dwzIndex: 31,
      validityPeriod: "202634", // … on the oldest row of the group
    });
    expect(dup[1].observedAt.toISOString().slice(0, 10)).toBe("2026-08-17");
    expect(dup[1].correctedAt?.toISOString().slice(0, 10)).toBe("2026-08-24");
    expect(dup[0].correctedAt).toBeNull(); // index 30 untouched

    const tri = await db.ratingHistorySnapshot.findMany({
      where: { subjectKey: key("tri") },
    });
    expect(tri).toHaveLength(1);
    expect(tri[0]).toMatchObject({ rating: 1020, validityPeriod: "202623" });

    for (const k of ["leg", "mix", "ok", "fide"] as const) {
      expect(
        await db.ratingHistorySnapshot.count({
          where: { subjectKey: key(k) },
        }),
      ).toBe(2);
    }

    // Idempotent: a second run finds none of our groups anymore.
    const again = await previewDwzIndexDedupe(client, scope);
    expect(again.groups).toBe(0);
  });
});
