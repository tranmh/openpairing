import "dotenv/config";
import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { holdRankingEntryTestLock, RANKING_ENTRY_LOCK_WAIT_MS } from "./ranking-entry-lock";
import { db } from "@/lib/db";
import { queryPercentileMap } from "../percentile-map-query";
import { MAP_PERCENTILES, type PercentileMapResult } from "../percentile-map";
import { MIN_COHORT_SIZE } from "../percentile";

// Hits the local Postgres. The query GROUPs BY birthYear over the WHOLE
// RankingEntry table, so it cannot be scoped by a personKey prefix the way the
// refresh test is. Instead we seed IMPOSSIBLE birth years (far future) that no
// real imported player has — each seeded cohort is then perfectly isolated, and
// assertions scope to those birth years. Skipped without DATABASE_URL.

const haveDb = Boolean(process.env.DATABASE_URL);

// Per-run unique key prefix + a private far-future birth-year band so parallel
// runs and foreign data never collide with our cohorts.
const RUN = `PM${Date.now()}${Math.floor(Math.random() * 1e6)}`;
const YEAR = 900000 + Math.floor(Math.random() * 90000);

let seq = 0;
function row(overrides: {
  birthYear: number | null;
  dwz?: number | null;
  fideStd?: number | null;
  sex?: string | null;
  state?: string | null;
  lvCode?: string | null;
  bezirkCode?: string | null;
  active?: boolean;
}) {
  seq += 1;
  return {
    personKey: `${RUN}-${seq}`,
    name: `Test,Cohort${seq}`,
    dwz: overrides.dwz ?? null,
    fideStd: overrides.fideStd ?? null,
    birthYear: overrides.birthYear,
    sex: overrides.sex ?? null,
    state: overrides.state ?? null,
    lvCode: overrides.lvCode ?? null,
    bezirkCode: overrides.bezirkCode ?? null,
    active: overrides.active ?? true,
  };
}

// Cohort birth years (all impossible → isolated).
const Y_MAIN = YEAR; // 30 DWZ players, ratings 1000..1290 step 10
const Y_SPARSE = YEAR + 1; // 29 DWZ players → below MIN_COHORT_SIZE, dropped
const Y_SEX = YEAR + 2; // 30 F + 30 M
const Y_STATE = YEAR + 3; // 30 in "Bayern" + 30 in "Bremen"
const Y_FIDE = YEAR + 4; // 30 fideStd players (dwz null)
const Y_AGE = YEAR + 5; // 30 players, used to check age derivation
const Y_ORG = YEAR + 6; // lv C00: 30 in Bezirk C03 + 30 in Bezirk C04

describe.runIf(haveDb)("queryPercentileMap", () => {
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

  beforeAll(async () => {
    const rows: ReturnType<typeof row>[] = [];

    // Main cohort: dwz = 1000 + 10*i for i in 0..29 → median (p50) = 1145.
    for (let i = 0; i < MIN_COHORT_SIZE; i++)
      rows.push(row({ birthYear: Y_MAIN, dwz: 1000 + 10 * i }));
    // Noise that must be EXCLUDED from the main cohort's count/values:
    rows.push(row({ birthYear: Y_MAIN, dwz: 5000, active: false })); // inactive
    rows.push(row({ birthYear: Y_MAIN, dwz: null })); // unrated
    rows.push(row({ birthYear: null, dwz: 9999 })); // no birth year

    // Sparse cohort: 29 rated active players → dropped.
    for (let i = 0; i < MIN_COHORT_SIZE - 1; i++)
      rows.push(row({ birthYear: Y_SPARSE, dwz: 1500 }));

    // Sex cohort: 30 F + 30 M.
    for (let i = 0; i < MIN_COHORT_SIZE; i++)
      rows.push(row({ birthYear: Y_SEX, dwz: 1200, sex: "F" }));
    for (let i = 0; i < MIN_COHORT_SIZE; i++)
      rows.push(row({ birthYear: Y_SEX, dwz: 1800, sex: "M" }));

    // State cohort: 30 Bayern + 30 Bremen.
    for (let i = 0; i < MIN_COHORT_SIZE; i++)
      rows.push(row({ birthYear: Y_STATE, dwz: 1100, state: "Bayern" }));
    for (let i = 0; i < MIN_COHORT_SIZE; i++)
      rows.push(row({ birthYear: Y_STATE, dwz: 1900, state: "Bremen" }));

    // FIDE cohort: 30 fideStd players, dwz null → invisible to a DWZ query.
    for (let i = 0; i < MIN_COHORT_SIZE; i++)
      rows.push(row({ birthYear: Y_FIDE, fideStd: 2000, dwz: null }));

    // Age cohort.
    for (let i = 0; i < MIN_COHORT_SIZE; i++)
      rows.push(row({ birthYear: Y_AGE, dwz: 1234 }));

    // Organization cohort: one Landesverband (C00) with two Bezirke.
    for (let i = 0; i < MIN_COHORT_SIZE; i++)
      rows.push(
        row({ birthYear: Y_ORG, dwz: 1050, lvCode: "C00", bezirkCode: "C03" }),
      );
    for (let i = 0; i < MIN_COHORT_SIZE; i++)
      rows.push(
        row({ birthYear: Y_ORG, dwz: 1750, lvCode: "C00", bezirkCode: "C04" }),
      );

    await db.rankingEntry.createMany({ data: rows });
  });

  afterAll(async () => {
    await db.rankingEntry.deleteMany({
      where: { personKey: { startsWith: `${RUN}-` } },
    });
  });

  const find = (result: PercentileMapResult, by: number) =>
    result.rows.find((r) => r.birthYear === by);

  test("computes percentile_cont values for a 30-player cohort", async () => {
    const result = await queryPercentileMap({ type: "DWZ" });
    const cohort = find(result, Y_MAIN);
    expect(cohort).toBeDefined();
    expect(cohort!.cohortSize).toBe(MIN_COHORT_SIZE); // inactive/unrated excluded
    // percentile_cont(0.5) over 1000,1010,…,1290 = (1140+1150)/2 = 1145.
    expect(cohort!.values[50]).toBe(1145);
    // Endpoints (rounded, ±1 for float interpolation) and monotonic.
    expect(cohort!.values[5]).toBeGreaterThanOrEqual(1010);
    expect(cohort!.values[5]).toBeLessThanOrEqual(1020);
    expect(cohort!.values[95]).toBeGreaterThanOrEqual(1270);
    expect(cohort!.values[95]).toBeLessThanOrEqual(1285);
    const ordered = MAP_PERCENTILES.map((p) => cohort!.values[p]);
    for (let i = 1; i < ordered.length; i++)
      expect(ordered[i]).toBeGreaterThanOrEqual(ordered[i - 1]);
  });

  test("drops a sub-MIN_COHORT_SIZE cohort (not in rows)", async () => {
    const result = await queryPercentileMap({ type: "DWZ" });
    expect(find(result, Y_SPARSE)).toBeUndefined();
    expect(result.droppedCohorts).toBeGreaterThanOrEqual(1);
  });

  test("sex filter narrows the cohort", async () => {
    const all = await queryPercentileMap({ type: "DWZ" });
    expect(find(all, Y_SEX)!.cohortSize).toBe(2 * MIN_COHORT_SIZE);

    const female = await queryPercentileMap({ type: "DWZ", sex: "F" });
    const fCohort = find(female, Y_SEX);
    expect(fCohort!.cohortSize).toBe(MIN_COHORT_SIZE);
    expect(fCohort!.values[50]).toBe(1200); // all F rated 1200
  });

  test("state filter narrows the cohort (and can drop it below the minimum)", async () => {
    const bayern = await queryPercentileMap({ type: "DWZ", state: "Bayern" });
    const bCohort = find(bayern, Y_STATE);
    expect(bCohort!.cohortSize).toBe(MIN_COHORT_SIZE);
    expect(bCohort!.values[50]).toBe(1100);
  });

  test("lv filter keeps the whole Landesverband (both Bezirke)", async () => {
    const lv = await queryPercentileMap({ type: "DWZ", lv: "C00" });
    const cohort = find(lv, Y_ORG);
    expect(cohort!.cohortSize).toBe(2 * MIN_COHORT_SIZE);
    // Other seeded cohorts have no lvCode → filtered out entirely.
    expect(find(lv, Y_MAIN)).toBeUndefined();
  });

  test("bezirk filter narrows to one Bezirk of the Landesverband", async () => {
    const bezirk = await queryPercentileMap({ type: "DWZ", bezirk: "C03" });
    const cohort = find(bezirk, Y_ORG);
    expect(cohort!.cohortSize).toBe(MIN_COHORT_SIZE);
    expect(cohort!.values[50]).toBe(1050); // all C03 players rated 1050
  });

  test("FIDE_STANDARD reads fideStd and ignores dwz-only cohorts", async () => {
    const dwz = await queryPercentileMap({ type: "DWZ" });
    expect(find(dwz, Y_FIDE)).toBeUndefined(); // FIDE cohort has null dwz

    const fide = await queryPercentileMap({ type: "FIDE_STANDARD" });
    const fCohort = find(fide, Y_FIDE);
    expect(fCohort!.cohortSize).toBe(MIN_COHORT_SIZE);
    expect(fCohort!.values[50]).toBe(2000);
  });

  test("referenceYear drives the derived age", async () => {
    const result = await queryPercentileMap({
      type: "DWZ",
      referenceYear: Y_AGE + 15,
    });
    expect(find(result, Y_AGE)!.age).toBe(15);
  });
});
