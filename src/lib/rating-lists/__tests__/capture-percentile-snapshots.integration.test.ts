import "dotenv/config";
import { describe, test, expect, beforeAll, afterAll } from "vitest";
import {
  bulkInsertRatingEntries,
  type BulkRatingEntry,
} from "@/lib/rating-lists/bulk-insert";
import { capturePercentileSnapshots } from "../capture-percentile-snapshots";
import { db } from "@/lib/db";
import type { RatingListType } from "@/generated/prisma/client";

// Hits the local Postgres. Verifies the Jahrgang-percentile capture: exact
// cume_dist values (incl. tie semantics), the active-club DISTINCT ON pick,
// cohort exclusions (passive / unrated / unknown birth year / cohort < 30),
// the monthly grid gate, and changed-only writes across months.
//
// Cohorts are scoped to the seeded list (candidates filter on ratingListId),
// so exact values are deterministic even on a full dev DB. observedAt uses a
// RANDOM month in 1972–1985 so the global type+month gate can't collide with
// real snapshots (history starts 2026), other runs, or the backfill suite
// (which uses 1986–1999); stale "PC…" rows from crashed runs are cleared up
// front. Modern-era years only: node-pg serializes pre-1900 timestamps with
// minute-truncated LMT offsets, which drifts them by seconds on round-trip.

const haveDb = Boolean(process.env.DATABASE_URL);

const RUN = `PC${Date.now()}${Math.floor(Math.random() * 1e6)}`;
const pkz = (s: string) => `${RUN}${s}`;
const fide = (s: string) => `${RUN}F${s}`;

// Random grid: three consecutive months somewhere in 1972–1985.
const YEAR = 1972 + Math.floor(Math.random() * 14);
const MONTH = Math.floor(Math.random() * 9); // 0..8 so +2 stays in-year
const m1 = new Date(Date.UTC(YEAR, MONTH, 15, 12));
const m1b = new Date(Date.UTC(YEAR, MONTH, 22, 12)); // same month as m1
const m2 = new Date(Date.UTC(YEAR, MONTH + 1, 15, 12));
const m3 = new Date(Date.UTC(YEAR, MONTH + 2, 15, 12));

function entry(
  ratingListId: string,
  overrides: Partial<BulkRatingEntry> = {},
): BulkRatingEntry {
  return {
    ratingListId,
    name: "Test,Player",
    title: null,
    rating: 1500,
    fideId: null,
    nationalId: null,
    birthDate: null,
    federation: null,
    sex: null,
    club: null,
    kFactor: null,
    pkz: null,
    dwzIndex: null,
    membershipActive: null,
    ...overrides,
  };
}

/** The 30-player 2012 cohort: 28 distinct ratings + 2 tied at the top. */
function cohortRows(ratingListId: string): BulkRatingEntry[] {
  const rows: BulkRatingEntry[] = [];
  for (let i = 0; i < 28; i++) {
    rows.push(
      entry(ratingListId, {
        pkz: pkz(`P${String(i).padStart(2, "0")}`),
        rating: 1000 + 10 * i,
        birthDate: "2012",
        membershipActive: true,
      }),
    );
  }
  rows.push(
    entry(ratingListId, {
      pkz: pkz("T1"),
      rating: 1500,
      birthDate: "2012",
      membershipActive: true,
    }),
    entry(ratingListId, {
      pkz: pkz("T2"),
      rating: 1500,
      birthDate: "2012",
      membershipActive: true,
    }),
  );
  return rows;
}

/** Players the cohort must EXCLUDE without changing n=30. */
function excludedRows(ratingListId: string): BulkRatingEntry[] {
  return [
    // Second (passive) club row of P00 with a HIGHER rating — the active-club
    // row (1000) must win the DISTINCT ON, or P00's percentile jumps.
    entry(ratingListId, {
      pkz: pkz("P00"),
      rating: 2200,
      birthDate: "2012",
      membershipActive: false,
    }),
    // Passive-only, unrated, unknown-birth-year players: not in the cohort.
    entry(ratingListId, {
      pkz: pkz("XPASSIVE"),
      rating: 1100,
      birthDate: "2012",
      membershipActive: false,
    }),
    entry(ratingListId, {
      pkz: pkz("XUNRATED"),
      rating: 0,
      birthDate: "2012",
      membershipActive: true,
    }),
    entry(ratingListId, {
      pkz: pkz("XNOBIRTH"),
      rating: 1400,
      birthDate: null,
      membershipActive: true,
    }),
    // A 5-player 2015 cohort — below MIN_COHORT_SIZE, must yield no rows.
    ...[0, 1, 2, 3, 4].map((i) =>
      entry(ratingListId, {
        pkz: pkz(`S${i}`),
        rating: 900 + i,
        birthDate: "2015",
        membershipActive: true,
      }),
    ),
  ];
}

describe.runIf(haveDb)("capturePercentileSnapshots", () => {
  const listIds: string[] = [];
  let listId: string;

  async function makeList(
    type: RatingListType,
    rows: (id: string) => BulkRatingEntry[],
  ): Promise<string> {
    const list = await db.ratingList.create({
      data: { type, validityPeriod: RUN, playerCount: 1 },
    });
    listIds.push(list.id);
    await bulkInsertRatingEntries(rows(list.id));
    return list.id;
  }

  async function oursFor(type: RatingListType) {
    return db.percentileSnapshot.findMany({
      where: { type, subjectKey: { startsWith: RUN } },
      orderBy: [{ observedAt: "asc" }, { subjectKey: "asc" }],
    });
  }

  beforeAll(async () => {
    // Stale rows from crashed runs of THIS suite could trip the month gate.
    await db.percentileSnapshot.deleteMany({
      where: { subjectKey: { startsWith: "PC" } },
    });
    await db.ratingList.deleteMany({
      where: { validityPeriod: { startsWith: "PC" } },
    });

    listId = await makeList("DWZ", (id) => [
      ...cohortRows(id),
      ...excludedRows(id),
    ]);
  });

  afterAll(async () => {
    for (const id of listIds.splice(0)) {
      await db.ratingList.delete({ where: { id } }).catch(() => {});
    }
    await db.percentileSnapshot.deleteMany({
      where: { subjectKey: { startsWith: RUN } },
    });
  });

  test("first capture writes exact cume_dist percentiles for the eligible cohort", async () => {
    const res = await capturePercentileSnapshots({
      ratingListId: listId,
      type: "DWZ",
      validityPeriod: null,
      observedAt: m1,
    });
    expect(res.skipped).toBe(false);
    expect(res.inserted).toBe(30);

    const rows = await oursFor("DWZ");
    expect(rows).toHaveLength(30);
    const byKey = new Map(rows.map((r) => [r.subjectKey, r]));

    // Distinct ladder: player i has exactly i+1 cohort members ≤ their rating.
    for (const i of [0, 9, 27]) {
      const row = byKey.get(pkz(`P${String(i).padStart(2, "0")}`))!;
      expect(row.percentile).toBeCloseTo(
        Math.round((1000 * (i + 1)) / 30) / 10,
        5,
      );
      expect(row.cohortSize).toBe(30);
      expect(row.birthYear).toBe(2012);
    }
    // Ties share the same (upper-bound) percentile — both top players at 100.
    expect(byKey.get(pkz("T1"))!.percentile).toBe(100);
    expect(byKey.get(pkz("T2"))!.percentile).toBe(100);
    // P00's ACTIVE row (1000) won over the passive 2200 row: lowest percentile.
    expect(byKey.get(pkz("P00"))!.percentile).toBeCloseTo(3.3, 5);
    // Exclusions: passive / unrated / no birth year / sub-30 cohort.
    for (const k of ["XPASSIVE", "XUNRATED", "XNOBIRTH", "S0", "S4"]) {
      expect(byKey.has(pkz(k))).toBe(false);
    }
  });

  test("a second import in the same month is skipped by the monthly grid", async () => {
    const res = await capturePercentileSnapshots({
      ratingListId: listId,
      type: "DWZ",
      validityPeriod: null,
      observedAt: m1b,
    });
    expect(res).toEqual({ inserted: 0, skipped: true });
  });

  test("an unchanged list in a NEW month writes nothing (changed-only)", async () => {
    const res = await capturePercentileSnapshots({
      ratingListId: listId,
      type: "DWZ",
      validityPeriod: null,
      observedAt: m2,
    });
    expect(res.skipped).toBe(false);
    expect(res.inserted).toBe(0);
  });

  test("a cohort change re-writes exactly the subjects whose percentile moved", async () => {
    // Next import cycle: same 30 players plus a NEW top player → n=31, so
    // every percentile shifts and all 31 are written.
    const list2 = await makeList("DWZ", (id) => [
      ...cohortRows(id),
      entry(id, {
        pkz: pkz("NEWTOP"),
        rating: 2000,
        birthDate: "2012",
        membershipActive: true,
      }),
    ]);
    const res = await capturePercentileSnapshots({
      ratingListId: list2,
      type: "DWZ",
      validityPeriod: null,
      observedAt: m3,
    });
    expect(res.skipped).toBe(false);
    expect(res.inserted).toBe(31);

    // The capture writes observedAt through raw pg, which serializes the JS
    // Date as LOCAL wall time into the timestamp column — the stored instant
    // is shifted by the runner's UTC offset. Chronology is preserved, so
    // identify the m3 batch as the LATER of the two distinct capture times
    // instead of comparing exact epoch ms.
    const rows = await oursFor("DWZ");
    const times = [...new Set(rows.map((r) => r.observedAt.getTime()))].sort(
      (a, b) => a - b,
    );
    expect(times).toHaveLength(2); // m1 batch + m3 batch (m2 wrote nothing)
    const atM3 = rows.filter((r) => r.observedAt.getTime() === times[1]);
    expect(atM3).toHaveLength(31);
    const newTop = atM3.find((r) => r.subjectKey === pkz("NEWTOP"))!;
    expect(newTop.percentile).toBe(100);
    expect(newTop.cohortSize).toBe(31);
    // The former tied leaders now sit at 30/31.
    const t1 = atM3.find((r) => r.subjectKey === pkz("T1"))!;
    expect(t1.percentile).toBeCloseTo(Math.round((1000 * 30) / 31) / 10, 5);
  });

  test("FIDE lists are keyed by fideId", async () => {
    const fideList = await makeList("FIDE_STANDARD", (id) =>
      Array.from({ length: 30 }, (_, i) =>
        entry(id, {
          fideId: fide(String(i)),
          rating: 1800 + i,
          birthDate: "2010",
          membershipActive: true,
        }),
      ),
    );
    const res = await capturePercentileSnapshots({
      ratingListId: fideList,
      type: "FIDE_STANDARD",
      validityPeriod: null,
      observedAt: m1,
    });
    expect(res.inserted).toBe(30);
    const rows = await oursFor("FIDE_STANDARD");
    expect(rows[0].subjectKey.startsWith(`${RUN}F`)).toBe(true);
    expect(rows.every((r) => r.birthYear === 2010)).toBe(true);
  });

  test("NATIONAL lists are a no-op", async () => {
    const res = await capturePercentileSnapshots({
      ratingListId: listId,
      type: "NATIONAL",
      validityPeriod: null,
      observedAt: m1,
    });
    expect(res).toEqual({ inserted: 0, skipped: true });
  });
});
