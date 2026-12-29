import "dotenv/config";
import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { holdRankingEntryTestLock, RANKING_ENTRY_LOCK_WAIT_MS } from "./ranking-entry-lock";
import {
  bulkInsertRatingEntries,
  type BulkRatingEntry,
} from "@/lib/rating-lists/bulk-insert";
import { backfillPercentileSnapshots } from "../backfill-percentile-snapshots";
import { refreshRankings } from "../refresh-rankings";
import { db } from "@/lib/db";

// Hits the local Postgres. Verifies the as-of reconstruction of Jahrgang
// percentiles from the RatingHistorySnapshot change-log: exact cume_dist per
// historic month, changed-only writes between months, subjects without a
// RankingEntry birth year skipped, unrated rows skipped, and idempotent
// re-runs.
//
// Isolation strategy on a shared full-scale dev DB:
//  - History months live in a RANDOM year in 1986–1999 (real history starts
//    2026; the capture suite uses 1972–1985; pre-1900 years would hit
//    node-pg's second-drifting LMT offset serialization), and the run passes
//    `until: Jan 1 of YEAR+1` so real months never enter the grid.
//  - Subjects reach RankingEntry through a seeded rating list + a global
//    refresh — NOT direct inserts, which a concurrently-running rebuild from
//    another integration suite would wipe. A list survives any rebuild.
//  - The whole suite runs ONE global refresh (~1 min on the full dev DB).

const haveDb = Boolean(process.env.DATABASE_URL);

const REFRESH_TIMEOUT = 10 * 60 * 1000;

const RUN = `PB${Date.now()}${Math.floor(Math.random() * 1e6)}`;
const pkz = (s: string) => `${RUN}${s}`;
const subj = (i: number) => pkz(`B${String(i).padStart(2, "0")}`);

const YEAR = 1986 + Math.floor(Math.random() * 13);
const MONTH = Math.floor(Math.random() * 9);
const m1 = new Date(Date.UTC(YEAR, MONTH, 15, 12));
const m2 = new Date(Date.UTC(YEAR, MONTH + 1, 15, 12));
const m3 = new Date(Date.UTC(YEAR, MONTH + 2, 15, 12));
const UNTIL = new Date(Date.UTC(YEAR + 1, 0, 1));

const N = 30;

function entry(
  ratingListId: string,
  overrides: Partial<BulkRatingEntry>,
): BulkRatingEntry {
  return {
    ratingListId,
    name: "Backfill,Person",
    title: null,
    rating: 1500,
    fideId: null,
    nationalId: null,
    birthDate: "2010",
    federation: null,
    sex: null,
    club: null,
    kFactor: null,
    pkz: null,
    dwzIndex: null,
    membershipActive: true,
    ...overrides,
  };
}

describe.runIf(haveDb)("backfillPercentileSnapshots", () => {
  // One file at a time over the whole RankingEntry table (ranking-entry-lock.ts).
  // Registered first: this beforeAll runs before the seeding, this afterAll
  // (hooks run as a stack) after the cleanup.
  let releaseRankingEntryLock: (() => Promise<void>) | undefined;
  beforeAll(async () => {
    releaseRankingEntryLock = await holdRankingEntryTestLock();
  }, RANKING_ENTRY_LOCK_WAIT_MS);
  afterAll(async () => {
    await releaseRankingEntryLock?.();
  });

  const listIds: string[] = [];
  const logs: string[] = [];
  const log = (line: string) => logs.push(line);

  async function ours() {
    return db.percentileSnapshot.findMany({
      where: { type: "DWZ", subjectKey: { startsWith: RUN } },
      orderBy: [{ observedAt: "asc" }, { subjectKey: "asc" }],
    });
  }

  beforeAll(async () => {
    // Clear debris from crashed runs of THIS suite — stale history rows would
    // re-enter the grid, stale percentile rows would trip the month gate.
    await db.ratingHistorySnapshot.deleteMany({
      where: { subjectKey: { startsWith: "PB" } },
    });
    await db.percentileSnapshot.deleteMany({
      where: { subjectKey: { startsWith: "PB" } },
    });
    await db.ratingList.deleteMany({
      where: { validityPeriod: { startsWith: "PB" } },
    });

    // Subjects (with birth years) enter RankingEntry via list + refresh.
    const list = await db.ratingList.create({
      data: { type: "DWZ", validityPeriod: RUN, playerCount: N + 2 },
    });
    listIds.push(list.id);
    await bulkInsertRatingEntries([
      ...Array.from({ length: N }, (_, i) =>
        entry(list.id, {
          pkz: subj(i),
          nationalId: `10001-${100 + i}`,
          rating: 1000 + 10 * i,
        }),
      ),
      // Has history but rating 0 as-of every month → excluded from cohorts.
      entry(list.id, { pkz: pkz("ZERO"), nationalId: "10001-90", rating: 1111 }),
    ]);
    await refreshRankings();

    // The change-log: full cohort at m1; at m2 only B00 moves WITHOUT crossing
    // anyone (1000 → 1005 stays lowest ⇒ no percentile changes at all); at m3
    // B00 jumps to the top ⇒ every percentile shifts.
    await db.ratingHistorySnapshot.createMany({
      data: [
        ...Array.from({ length: N }, (_, i) => ({
          type: "DWZ" as const,
          subjectKey: subj(i),
          rating: 1000 + 10 * i,
          observedAt: m1,
        })),
        // GHOST has history but no RankingEntry row → no birth year → skipped.
        { type: "DWZ" as const, subjectKey: pkz("GHOST"), rating: 1400, observedAt: m1 },
        { type: "DWZ" as const, subjectKey: pkz("ZERO"), rating: 0, observedAt: m1 },
        { type: "DWZ" as const, subjectKey: subj(0), rating: 1005, observedAt: m2 },
        { type: "DWZ" as const, subjectKey: subj(0), rating: 2000, observedAt: m3 },
      ],
    });
  }, REFRESH_TIMEOUT);

  afterAll(async () => {
    for (const id of listIds.splice(0)) {
      await db.ratingList.delete({ where: { id } }).catch(() => {});
    }
    await db.ratingHistorySnapshot.deleteMany({
      where: { subjectKey: { startsWith: RUN } },
    });
    await db.percentileSnapshot.deleteMany({
      where: { subjectKey: { startsWith: RUN } },
    });
    await db.rankingEntry.deleteMany({
      where: { pkz: { startsWith: RUN } },
    });
  });

  test(
    "reconstructs exact as-of percentiles per month, changed-only",
    async () => {
      const res = await backfillPercentileSnapshots(log, { until: UNTIL });

      // Grid: exactly our three DWZ months (real history lies beyond `until`).
      expect(res.monthsEvaluated).toBe(3);
      expect(res.monthsSkipped).toBe(0);
      // m1 writes the full cohort, m2 nothing (no rank moved), m3 everyone.
      expect(res.inserted).toBe(N + N);

      const rows = await ours();
      const atM1 = rows.filter((r) => r.observedAt.getTime() === m1.getTime());
      const atM2 = rows.filter((r) => r.observedAt.getTime() === m2.getTime());
      const atM3 = rows.filter((r) => r.observedAt.getTime() === m3.getTime());
      expect(atM1).toHaveLength(N);
      expect(atM2).toHaveLength(0);
      expect(atM3).toHaveLength(N);

      // Exact cume_dist at m1: subject i has i+1 of 30 at-or-below.
      const m1ByKey = new Map(atM1.map((r) => [r.subjectKey, r]));
      expect(m1ByKey.get(subj(5))!.percentile).toBeCloseTo(20, 5); // 6/30
      expect(m1ByKey.get(subj(29))!.percentile).toBe(100);
      expect(m1ByKey.get(subj(0))!.cohortSize).toBe(N);
      expect(m1ByKey.get(subj(0))!.birthYear).toBe(2010);

      // m3: B00 is now on top, the former leader dropped to 29/30.
      const m3ByKey = new Map(atM3.map((r) => [r.subjectKey, r]));
      expect(m3ByKey.get(subj(0))!.percentile).toBe(100);
      expect(m3ByKey.get(subj(29))!.percentile).toBeCloseTo(
        Math.round((1000 * 29) / N) / 10,
        5,
      );

      // Ghost (no RankingEntry) and unrated subjects never appear.
      expect(rows.some((r) => r.subjectKey === pkz("GHOST"))).toBe(false);
      expect(rows.some((r) => r.subjectKey === pkz("ZERO"))).toBe(false);
    },
    REFRESH_TIMEOUT,
  );

  test("re-runs are idempotent — no new rows", async () => {
    const before = (await ours()).length;
    const res = await backfillPercentileSnapshots(log, { until: UNTIL });
    // m1 and m3 stored rows, so their month gate skips them. m2 stored NOTHING
    // (no percentile moved), leaving no gate marker — it is re-evaluated and
    // again inserts 0. Idempotent in effect, not in evaluation count.
    expect(res.monthsEvaluated).toBe(1);
    expect(res.monthsSkipped).toBe(2);
    expect(res.inserted).toBe(0);
    expect((await ours()).length).toBe(before);
  });

  test(
    "recompute rebuilds populated months after history changed underneath them",
    { timeout: REFRESH_TIMEOUT },
    async () => {
      // History arrives late (the Portal64 legacy-import scenario): B00 turns
      // out to have been at 5000 just after m1's snapshot — the as-of state of
      // month 1 (and every month after it) is now different.
      const m1b = new Date(m1.getTime() + 60 * 60 * 1000);
      await db.ratingHistorySnapshot.create({
        data: { type: "DWZ", subjectKey: subj(0), rating: 5000, observedAt: m1b },
      });

      // Without the flag the month gate hides the change.
      const skipped = await backfillPercentileSnapshots(log, { until: UNTIL });
      expect(skipped.monthsSkipped).toBe(2);
      const stale = new Map(
        (await ours())
          .filter((r) => r.observedAt.getTime() === m1b.getTime())
          .map((r) => [r.subjectKey, r]),
      );
      expect(stale.size).toBe(0);

      const res = await backfillPercentileSnapshots(log, {
        until: UNTIL,
        recompute: true,
      });
      expect(res.monthsEvaluated).toBe(3);
      expect(res.monthsSkipped).toBe(0);

      const rows = await ours();
      // Month 1's as-of point moved to m1b and B00 now tops the cohort there.
      const atM1 = new Map(
        rows
          .filter((r) => r.observedAt.getTime() === m1b.getTime())
          .map((r) => [r.subjectKey, r]),
      );
      expect(atM1.size).toBe(N);
      expect(atM1.get(subj(0))!.percentile).toBe(100);
      expect(atM1.get(subj(5))!.percentile).toBeCloseTo(
        Math.round((1000 * 5) / N) / 10,
        5,
      );

      // Month 2: B00 drops back to 1005 — the bottom of the cohort. Everyone
      // shifts relative to the new month-1 chain, so the full cohort is
      // re-stored.
      const atM2 = new Map(
        rows
          .filter((r) => r.observedAt.getTime() === m2.getTime())
          .map((r) => [r.subjectKey, r]),
      );
      expect(atM2.size).toBe(N);
      expect(atM2.get(subj(0))!.percentile).toBeCloseTo(
        Math.round(1000 / N) / 10,
        5,
      );
    },
  );
});
