import "dotenv/config";
import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { holdRankingEntryTestLock, RANKING_ENTRY_LOCK_WAIT_MS } from "./ranking-entry-lock";
import {
  bulkInsertRatingEntries,
  type BulkRatingEntry,
} from "@/lib/rating-lists/bulk-insert";
import { Client } from "pg";
import {
  RANKING_REFRESH_LOCK_KEY,
  refreshRankings,
  type RefreshRankingsResult,
} from "../refresh-rankings";
import { db } from "@/lib/db";
import type { RatingListType } from "@/generated/prisma/client";
import { MIN_COHORT_SIZE, narrowestBracket } from "../percentile";
import { ageAdjustedRating } from "../age-adjusted";
import { birthYearRangeFor, type AgeBracket } from "../age-brackets";

// Hits the local Postgres (docker compose service `db`). Verifies the set-based
// RankingEntry rebuild: one row per human (fideId-first identity, matching
// identityKeyFor), active-club preference for DWZ multi-club players, DWZ+FIDE
// merge, FIDE-only rows, region attach via the Club directory, and idempotent
// full rebuilds. Skipped without DATABASE_URL.
//
// The rebuild is GLOBAL — on a dev DB holding full imported lists (~1.4M rows)
// one refresh takes ~1 minute. All fixtures are therefore seeded up front and
// the whole suite runs exactly TWO refreshes (initial + the vanished-person
// re-run in the final test). Assertions scope to this run's keys, so foreign
// data in the DB is fine.

const haveDb = Boolean(process.env.DATABASE_URL);

const REFRESH_TIMEOUT = 10 * 60 * 1000;

// Unique-ish keys per run so parallel/repeat runs don't collide.
const RUN = `RK${Date.now()}${Math.floor(Math.random() * 1e6)}`;
const pkz = (s: string) => `${RUN}P${s}`;
const fide = (s: string) => `${RUN}F${s}`;
const VKZ = `${RUN}9`;
// Birth year of the seeded age-adjusted cohort (see beforeAll).
const COHORT_BIRTH_YEAR = 1931;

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

describe.runIf(haveDb)("refreshRankings — set-based rebuild", () => {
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
  const clubIds: string[] = [];
  let firstRun: RefreshRankingsResult;
  let dwzListId: string;

  async function importList(
    type: RatingListType,
    rows: (id: string) => BulkRatingEntry[],
    playerCount = 1,
  ): Promise<string> {
    const list = await db.ratingList.create({
      data: { type, validityPeriod: `${RUN}`, playerCount },
    });
    listIds.push(list.id);
    await bulkInsertRatingEntries(rows(list.id));
    return list.id;
  }

  async function ours() {
    return db.rankingEntry.findMany({
      where: {
        OR: [{ pkz: { startsWith: RUN } }, { fideId: { startsWith: RUN } }],
      },
      orderBy: { personKey: "asc" },
    });
  }

  beforeAll(async () => {
    // Leftover lists from crashed runs of THIS suite would leak into the
    // global rebuild; clear them (validityPeriod carries the RK-run marker).
    await db.ratingList.deleteMany({
      where: { validityPeriod: { startsWith: "RK" } },
    });
    await db.percentileSnapshot.deleteMany({
      where: { subjectKey: { startsWith: "RK" } },
    });

    const club = await db.club.create({
      data: {
        slug: `${RUN}-sc-aktiv`.toLowerCase(),
        name: "SC Aktiv",
        clubKey: `vkz:${VKZ}`,
        city: "Musterstadt",
        state: "Bayern",
        postalCode: "80000",
      },
    });
    clubIds.push(club.id);

    dwzListId = await importList(
      "DWZ",
      (id) => [
        // Multi-club person: the ACTIVE club row must win.
        entry(id, {
          name: "Aktiv,Anna",
          pkz: pkz("1"),
          nationalId: `${VKZ}-5`,
          club: "SC Aktiv",
          rating: 1900,
          membershipActive: true,
          birthDate: "1990",
          sex: "F",
        }),
        entry(id, {
          name: "Aktiv,Anna",
          pkz: pkz("1"),
          nationalId: "20002-9",
          club: "SC Zweitverein",
          rating: 1900,
          membershipActive: false,
        }),
        // Passive-only person → active=false.
        entry(id, {
          name: "Passiv,Peter",
          pkz: pkz("2"),
          nationalId: "10001-7",
          club: "SC Passiv",
          rating: 1700,
          membershipActive: false,
        }),
        // DSB person who also appears on all three FIDE lists.
        entry(id, {
          name: "Beide,Bernd",
          pkz: pkz("3"),
          fideId: fide("300"),
          nationalId: `${VKZ}-11`,
          club: "SC Aktiv",
          rating: 2100,
          dwzIndex: 42,
          membershipActive: true,
          federation: "GER",
        }),
        // Youth pair sharing a birth year (percentile monotonicity + TS/SQL
        // bracket-ladder agreement checks).
        entry(id, {
          name: "Jugend,Stark",
          pkz: pkz("Y1"),
          nationalId: "10001-41",
          rating: 1600,
          membershipActive: true,
          birthDate: "2012",
        }),
        entry(id, {
          name: "Jugend,Schwach",
          pkz: pkz("Y2"),
          nationalId: "10001-42",
          rating: 1200,
          membershipActive: true,
          birthDate: "2012",
        }),
        // A full same-birth-year cohort (MIN_COHORT_SIZE active, rated DWZ
        // players) so the age-adjusted score is computed on any database —
        // an empty migrated CI database included — instead of relying on
        // the cohorts of a full dev import.
        ...Array.from({ length: MIN_COHORT_SIZE }, (_, i) =>
          entry(id, {
            name: `Kohorte,K${i}`,
            pkz: pkz(`C${i}`),
            nationalId: `10002-${i + 1}`,
            rating: 1400 + 10 * i,
            membershipActive: true,
            birthDate: String(COHORT_BIRTH_YEAR),
          }),
        ),
      ],
      6 + MIN_COHORT_SIZE,
    );

    // Percentile-history endpoints for the 12-month delta columns: Y1 has a
    // point ≥ 12 months old AND a recent one → delta = 90 − 80; Y2 only has a
    // recent point → delta stays NULL (min-data-span guard).
    const now = Date.now();
    const monthsAgo = (m: number) => new Date(now - m * 30 * 24 * 3600 * 1000);
    await db.percentileSnapshot.createMany({
      data: [
        {
          type: "DWZ",
          subjectKey: pkz("Y1"),
          birthYear: 2012,
          percentile: 80,
          cohortSize: 100,
          observedAt: monthsAgo(14),
        },
        {
          type: "DWZ",
          subjectKey: pkz("Y1"),
          birthYear: 2012,
          percentile: 90,
          cohortSize: 100,
          observedAt: monthsAgo(1),
        },
        {
          type: "DWZ",
          subjectKey: pkz("Y2"),
          birthYear: 2012,
          percentile: 40,
          cohortSize: 100,
          observedAt: monthsAgo(1),
        },
      ],
    });

    // In-progress list (playerCount=0 sentinel) — must be ignored entirely.
    await importList(
      "DWZ",
      (id) => [
        entry(id, {
          name: "Halb,Hugo",
          pkz: pkz("8"),
          nationalId: "10001-31",
          rating: 1500,
          membershipActive: true,
        }),
      ],
      0,
    );

    await importList("FIDE_STANDARD", (id) => [
      entry(id, {
        name: "Beide,Bernd",
        fideId: fide("300"),
        rating: 2150,
        title: "FM",
        federation: "GER",
        membershipActive: true,
      }),
      // FIDE-only, carries the inactivity flag (membershipActive=false).
      entry(id, {
        name: "World,Wanda",
        fideId: fide("400"),
        rating: 2300,
        federation: "ESP",
        sex: "F",
        birthDate: "2001",
        membershipActive: false,
      }),
      // FIDE-only with rating 0 → fideStd must be null, not 0.
      entry(id, {
        name: "Unrated,Uwe",
        fideId: fide("401"),
        rating: 0,
        federation: "AUT",
        membershipActive: true,
      }),
    ]);
    await importList("FIDE_RAPID", (id) => [
      entry(id, {
        name: "Beide,Bernd",
        fideId: fide("300"),
        rating: 2050,
        membershipActive: true,
      }),
    ]);
    await importList("FIDE_BLITZ", (id) => [
      entry(id, {
        name: "Beide,Bernd",
        fideId: fide("300"),
        rating: 1999,
        membershipActive: true,
      }),
    ]);

    firstRun = await refreshRankings();
  }, REFRESH_TIMEOUT);

  afterAll(async () => {
    for (const id of listIds.splice(0)) {
      await db.ratingList.delete({ where: { id } }).catch(() => {});
    }
    for (const id of clubIds.splice(0)) {
      await db.club.delete({ where: { id } }).catch(() => {});
    }
    await db.rankingEntry.deleteMany({
      where: {
        OR: [{ pkz: { startsWith: RUN } }, { fideId: { startsWith: RUN } }],
      },
    });
    await db.percentileSnapshot.deleteMany({
      where: { subjectKey: { startsWith: RUN } },
    });
  });

  test("multi-club DWZ player collapses to the ACTIVE club row; passive-only player is inactive", async () => {
    const rows = await ours();
    const anna = rows.find((r) => r.pkz === pkz("1"))!;
    expect(anna).toBeDefined();
    expect(anna.personKey).toBe(`pkz:${pkz("1")}`);
    expect(anna.club).toBe("SC Aktiv");
    expect(anna.dwz).toBe(1900);
    expect(anna.active).toBe(true);
    expect(anna.birthYear).toBe(1990);
    expect(anna.sex).toBe("F");
    // Exactly one row for the multi-club person.
    expect(rows.filter((r) => r.pkz === pkz("1"))).toHaveLength(1);

    const peter = rows.find((r) => r.pkz === pkz("2"))!;
    expect(peter.active).toBe(false);
    expect(peter.club).toBe("SC Passiv");
  });

  test("DWZ + FIDE rows merge into ONE person keyed fide:<id>, with all ratings side by side", async () => {
    const rows = await ours();
    const bernds = rows.filter(
      (r) => r.fideId === fide("300") || r.pkz === pkz("3"),
    );
    expect(bernds).toHaveLength(1);
    const bernd = bernds[0];
    expect(bernd.personKey).toBe(`fide:${fide("300")}`);
    expect(bernd.pkz).toBe(pkz("3"));
    expect(bernd.dwz).toBe(2100);
    expect(bernd.dwzIndex).toBe(42);
    expect(bernd.fideStd).toBe(2150);
    expect(bernd.fideRapid).toBe(2050);
    expect(bernd.fideBlitz).toBe(1999);
    // Identity fields prefer the DWZ row; title falls through to FIDE's FM.
    expect(bernd.club).toBe("SC Aktiv");
    expect(bernd.title).toBe("FM");
    expect(bernd.federation).toBe("GER");
    expect(bernd.active).toBe(true);
  });

  test("FIDE-only person gets own row; inactivity flag → active=false; rating 0 → null", async () => {
    const rows = await ours();
    const wanda = rows.find((r) => r.fideId === fide("400"))!;
    expect(wanda.personKey).toBe(`fide:${fide("400")}`);
    expect(wanda.active).toBe(false);
    expect(wanda.fideStd).toBe(2300);
    expect(wanda.dwz).toBeNull();
    expect(wanda.pkz).toBeNull();
    expect(wanda.federation).toBe("ESP");
    expect(wanda.birthYear).toBe(2001);

    const uwe = rows.find((r) => r.fideId === fide("401"))!;
    expect(uwe.fideStd).toBeNull();
    expect(uwe.active).toBe(true);
  });

  test("region attaches from the Club directory via the vkz club key", async () => {
    const rows = await ours();
    // Anna and Bernd both sit in vkz:<RUN>9 = "SC Aktiv" with geo data.
    for (const key of [`pkz:${pkz("1")}`, `fide:${fide("300")}`]) {
      const row = rows.find((r) => r.personKey === key)!;
      expect(row.clubSlug).toBe(`${RUN}-sc-aktiv`.toLowerCase());
      expect(row.city).toBe("Musterstadt");
      expect(row.state).toBe("Bayern");
    }
    // Peter's club has no directory row → region stays null.
    const peter = rows.find((r) => r.pkz === pkz("2"))!;
    expect(peter.clubSlug).toBeNull();
    expect(peter.state).toBeNull();
  });

  test("ignores in-progress lists (playerCount=0 sentinel)", async () => {
    const rows = await ours();
    expect(rows.find((r) => r.pkz === pkz("8"))).toBeUndefined();
  });

  test("returns global counts", () => {
    expect(firstRun.personCount).toBeGreaterThanOrEqual(5);
    expect(firstRun.personCount).toBeGreaterThanOrEqual(firstRun.activeCount);
    expect(firstRun.dwzCount).toBeGreaterThanOrEqual(3);
    expect(firstRun.fideOnlyCount).toBeGreaterThanOrEqual(2);
    expect(firstRun.regionMatchedCount).toBeGreaterThanOrEqual(2);
    // Age-adjusted scores exist for rated players of any age whose birth-year
    // cohort clears MIN_COHORT_SIZE; the suite seeds one such cohort itself.
    expect(firstRun.talentIndexCount).toBeGreaterThanOrEqual(MIN_COHORT_SIZE);
  });

  test("the seeded same-birth-year cohort carries an age-adjusted score", async () => {
    const cohort = (await ours()).filter((r) => r.birthYear === COHORT_BIRTH_YEAR);
    expect(cohort).toHaveLength(MIN_COHORT_SIZE);
    for (const row of cohort) expect(row.dwzAgeAdjusted).not.toBeNull();
  });

  // TS mirror of the rebuild's percentile: count-of-≤ over the cohort that
  // narrowestBracket() selects, against the SAME RankingEntry state the
  // stored value sits in — pins the SQL CASE ladder + cume_dist to the TS
  // implementation. Everything reads inside ONE REPEATABLE READ transaction:
  // concurrent integration suites trigger global rebuilds, and each rebuild
  // rewrites rows + percentiles atomically-consistently, so any single
  // snapshot of the table self-agrees while cross-statement reads may not.
  async function expectedDwzPercentile(
    tx: Pick<typeof db, "rankingEntry">,
    birthYear: number | null,
    rating: number,
  ): Promise<number | null> {
    const year = new Date().getFullYear();
    const bracket = narrowestBracket(birthYear, year);
    const birthYearFilter =
      bracket === "ALL"
        ? {}
        : (() => {
            const range = birthYearRangeFor(bracket as AgeBracket, year);
            return {
              birthYear: {
                ...(range.minBirthYear !== undefined
                  ? { gte: range.minBirthYear }
                  : {}),
                ...(range.maxBirthYear !== undefined
                  ? { lte: range.maxBirthYear }
                  : {}),
              },
            };
          })();
    const n = await tx.rankingEntry.count({
      where: { active: true, dwz: { not: null }, ...birthYearFilter },
    });
    const le = await tx.rankingEntry.count({
      where: { active: true, dwz: { lte: rating }, ...birthYearFilter },
    });
    if (n < MIN_COHORT_SIZE) return null;
    return Math.round((1000 * le) / n) / 10;
  }

  test("percentiles: inactive and unrated players stay NULL", async () => {
    const rows = await ours();
    const peter = rows.find((r) => r.pkz === pkz("2"))!; // passive → inactive
    expect(peter.dwzPercentile).toBeNull();
    const wanda = rows.find((r) => r.fideId === fide("400"))!; // FIDE-inactive
    expect(wanda.fideStdPercentile).toBeNull();
    const uwe = rows.find((r) => r.fideId === fide("401"))!; // rating 0 → unrated
    expect(uwe.fideStdPercentile).toBeNull();
  });

  test("percentiles: bounded to (0,100] and monotonic within a shared cohort", async () => {
    const rows = await ours();
    const strong = rows.find((r) => r.pkz === pkz("Y1"))!;
    const weak = rows.find((r) => r.pkz === pkz("Y2"))!;
    for (const p of [strong.dwzPercentile, weak.dwzPercentile]) {
      if (p !== null) {
        expect(p).toBeGreaterThan(0);
        expect(p).toBeLessThanOrEqual(100);
      }
    }
    if (strong.dwzPercentile !== null && weak.dwzPercentile !== null) {
      expect(strong.dwzPercentile).toBeGreaterThanOrEqual(weak.dwzPercentile);
    }
  });

  test("percentiles: SQL bracket ladder + cume_dist agree with the TS mirror", async () => {
    await db.$transaction(
      async (tx) => {
        const rows = await tx.rankingEntry.findMany({
          where: { pkz: { in: [pkz("1"), pkz("Y1"), pkz("Y2")] } },
        });
        expect(rows).toHaveLength(3);
        // Anna (born 1990 → ALL cohort) and the 2012 youths (→ U-bracket cohort).
        for (const row of rows) {
          const expected = await expectedDwzPercentile(
            tx,
            row.birthYear,
            row.dwz!,
          );
          if (expected === null) {
            expect(row.dwzPercentile).toBeNull();
          } else {
            expect(row.dwzPercentile).not.toBeNull();
            expect(row.dwzPercentile!).toBeCloseTo(expected, 1);
          }
        }
      },
      { isolationLevel: "RepeatableRead", timeout: 60_000 },
    );
  });

  // Postgres percentile_cont(0.5): linear interpolation between the two nearest
  // ranks. Mirrors the SQL cohort median so the pin is exact.
  function percentileCont(sorted: number[], p: number): number {
    const n = sorted.length;
    const rank = p * (n - 1);
    const lo = Math.floor(rank);
    const hi = Math.ceil(rank);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (rank - lo) * (sorted[hi] - sorted[lo]);
  }

  // TS mirror of the age-adjusted score: rating − round(median of the active,
  // rated DWZ players born the SAME year), computed against the same table
  // snapshot the stored value sits in. Null below MIN_COHORT_SIZE. Reads inside
  // the caller's RepeatableRead tx (same discipline as the percentile pin).
  async function expectedDwzAgeAdjusted(
    tx: Pick<typeof db, "rankingEntry">,
    birthYear: number | null,
    rating: number,
  ): Promise<number | null> {
    if (birthYear === null) return null;
    const cohort = await tx.rankingEntry.findMany({
      where: { active: true, dwz: { not: null }, birthYear },
      select: { dwz: true },
    });
    if (cohort.length < MIN_COHORT_SIZE) return null;
    const sorted = cohort.map((c) => c.dwz!).sort((a, b) => a - b);
    const median = Math.round(percentileCont(sorted, 0.5));
    return ageAdjustedRating(rating, median);
  }

  test("age-adjusted: SQL score agrees with the cohort-median TS mirror (all ages)", async () => {
    await db.$transaction(
      async (tx) => {
        const rows = await tx.rankingEntry.findMany({
          where: { pkz: { in: [pkz("1"), pkz("Y1"), pkz("Y2")] } },
        });
        expect(rows).toHaveLength(3);
        for (const row of rows) {
          const expected = await expectedDwzAgeAdjusted(
            tx,
            row.birthYear,
            row.dwz!,
          );
          if (expected === null) {
            expect(row.dwzAgeAdjusted).toBeNull();
          } else {
            expect(row.dwzAgeAdjusted).toBe(expected);
          }
        }
        // Same-age players (both born 2012) differ by exactly their rating gap
        // when both are scored — the cohort median cancels.
        const y1 = rows.find((r) => r.pkz === pkz("Y1"))!;
        const y2 = rows.find((r) => r.pkz === pkz("Y2"))!;
        if (y1.dwzAgeAdjusted !== null && y2.dwzAgeAdjusted !== null) {
          expect(y1.dwzAgeAdjusted - y2.dwzAgeAdjusted).toBe(400);
        }
      },
      { isolationLevel: "RepeatableRead", timeout: 60_000 },
    );
  });

  test("percentile deltas: latest minus ≥12-month-old snapshot; NULL without the span", async () => {
    const rows = await ours();
    const y1 = rows.find((r) => r.pkz === pkz("Y1"))!;
    expect(y1.dwzPercentileDelta12m).toBeCloseTo(10, 5); // 90 − 80
    const y2 = rows.find((r) => r.pkz === pkz("Y2"))!; // only a recent point
    expect(y2.dwzPercentileDelta12m).toBeNull();
    const anna = rows.find((r) => r.pkz === pkz("1"))!; // no snapshots at all
    expect(anna.dwzPercentileDelta12m).toBeNull();
  });

  test(
    "rebuild is idempotent and drops persons that vanished from the lists",
    async () => {
      // Simulate the next import cycle: DWZ list replaced, only Boris remains.
      await db.ratingList.delete({ where: { id: dwzListId } });
      listIds.splice(listIds.indexOf(dwzListId), 1);
      await importList("DWZ", (id) => [
        entry(id, {
          name: "Bleibt,Boris",
          pkz: pkz("6"),
          nationalId: "10001-21",
          rating: 1810,
          membershipActive: true,
        }),
      ]);

      await refreshRankings();
      const rows = await ours();

      // Anna/Peter vanished with the old list; Bernd survives via his FIDE
      // rows but no longer carries a DWZ; Boris is new.
      expect(rows.find((r) => r.pkz === pkz("1"))).toBeUndefined();
      expect(rows.find((r) => r.pkz === pkz("2"))).toBeUndefined();
      const boris = rows.find((r) => r.pkz === pkz("6"))!;
      expect(boris.dwz).toBe(1810);
      const bernd = rows.find((r) => r.fideId === fide("300"))!;
      expect(bernd.dwz).toBeNull();
      expect(bernd.fideStd).toBe(2150);
    },
    REFRESH_TIMEOUT,
  );

  // A rebuild of another process (a script beside the server, another test
  // worker) held the "ranking-refresh" advisory lock: this one waits for it
  // instead of racing it into a deadlock at DROP TABLE "RankingEntry" (40P01,
  // seen with refresh-rankings and backfill-percentile-snapshots running in
  // parallel workers). The other process is a second connection here.
  test(
    "a rebuild waits for a rebuild of another process (advisory lock)",
    async () => {
      const other = new Client({ connectionString: process.env.DATABASE_URL });
      await other.connect();
      try {
        await other.query("BEGIN");
        await other.query("SELECT pg_advisory_xact_lock(hashtext($1))", [RANKING_REFRESH_LOCK_KEY]);
        const otherPid = (await other.query("SELECT pg_backend_pid() AS pid")).rows[0].pid as number;
        let done = false;
        const run = refreshRankings().then((r) => {
          done = true;
          return r;
        });
        // The rebuild's transaction waits on the other process's advisory lock.
        let waiting = false;
        for (let i = 0; i < 300 && !waiting && !done; i++) {
          const { rows } = await other.query(
            `SELECT count(*)::int AS n FROM pg_stat_activity
             WHERE wait_event_type = 'Lock' AND wait_event = 'advisory' AND $1 = ANY(pg_blocking_pids(pid))`,
            [otherPid],
          );
          waiting = rows[0].n > 0;
          if (!waiting) await new Promise((r) => setTimeout(r, 100));
        }
        expect(waiting, "the rebuild waits for the other process's rebuild").toBe(true);
        expect(done).toBe(false);
        await other.query("COMMIT");
        const result = await run;
        expect(result.personCount).toBeGreaterThan(0);
      } finally {
        await other.query("ROLLBACK").catch(() => {});
        await other.end();
      }
    },
    REFRESH_TIMEOUT,
  );
});
