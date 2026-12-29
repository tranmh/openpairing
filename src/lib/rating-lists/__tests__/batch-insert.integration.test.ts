import "dotenv/config";
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import { insertEntriesInBatches } from "../batch-insert";
import { db } from "@/lib/db";
import type { DwzParsedEntry } from "../dwz-parser";

// Hits the local Postgres (docker compose service `db`). Verifies that the
// partial unique indexes from migrations 20260425151452 + 20260628200937 work
// as designed: insertEntriesInBatches is idempotent on retry, yet a DSB player
// with multiple club memberships keeps one row per club (pkz is not a dedup key).
//
// Skipped if DATABASE_URL is missing (e.g. on a build box without docker).

const haveDb = Boolean(process.env.DATABASE_URL);

function entry(overrides: Partial<DwzParsedEntry> = {}): DwzParsedEntry {
  return {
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

describe.runIf(haveDb)("batch-insert integration: partial unique indexes", () => {
  let listId: string;

  beforeAll(async () => {
    // Confirm the schema is on migration 20260628200937: the nationalId
    // membership index exists and the pkz uniqueness has been dropped. If not,
    // the migration didn't run or the suite hit a pre-this-work database.
    const idx = await db.$queryRawUnsafe<Array<{ indexname: string }>>(
      `SELECT indexname FROM pg_indexes
        WHERE tablename = 'RatingListEntry'
          AND indexname IN (
            'RatingListEntry_ratingListId_nationalId_key',
            'RatingListEntry_ratingListId_pkz_key'
          );`,
    );
    const names = new Set(idx.map((r) => r.indexname));
    if (!names.has("RatingListEntry_ratingListId_nationalId_key")) {
      throw new Error(
        "Expected RatingListEntry_ratingListId_nationalId_key partial unique index — run migrations first.",
      );
    }
    if (names.has("RatingListEntry_ratingListId_pkz_key")) {
      throw new Error(
        "RatingListEntry_ratingListId_pkz_key still exists — migration 20260628200937 (drop pkz uniqueness) has not been applied.",
      );
    }
  });

  afterEach(async () => {
    if (listId) {
      // Cascade clears the entries.
      await db.ratingList.delete({ where: { id: listId } }).catch(() => {});
    }
  });

  async function freshList(): Promise<string> {
    const created = await db.ratingList.create({
      data: {
        type: "DWZ",
        validityPeriod: `test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        playerCount: 0,
      },
    });
    listId = created.id;
    return created.id;
  }

  test("re-running the same batch is idempotent (skipDuplicates + nationalId key)", async () => {
    const id = await freshList();
    const entries = [
      entry({ name: "A,One", pkz: "10000001", nationalId: "C0001-1" }),
      entry({ name: "B,Two", pkz: "10000002", nationalId: "C0001-2" }),
      entry({ name: "C,Three", pkz: "10000003", nationalId: "C0001-3" }),
    ];

    await insertEntriesInBatches(id, entries);
    await insertEntriesInBatches(id, entries); // exact retry

    const count = await db.ratingListEntry.count({ where: { ratingListId: id } });
    expect(count).toBe(3);
  });

  test("pkz alone no longer dedupes — a person keeps one row per club", async () => {
    const id = await freshList();
    // Same person (pkz), two clubs (different nationalId): both rows survive.
    const entries = [
      entry({ name: "Multi,Club", pkz: "11000001", nationalId: "C0100-7" }),
      entry({ name: "Multi,Club", pkz: "11000001", nationalId: "C0200-9" }),
    ];

    await insertEntriesInBatches(id, entries);

    const count = await db.ratingListEntry.count({
      where: { ratingListId: id, pkz: "11000001" },
    });
    expect(count).toBe(2);
  });

  test("overlapping batches: union not sum", async () => {
    const id = await freshList();
    const first = [
      entry({ name: "A,One", pkz: "20000001", nationalId: "C0002-1" }),
      entry({ name: "B,Two", pkz: "20000002", nationalId: "C0002-2" }),
    ];
    const second = [
      entry({ name: "B,Two", pkz: "20000002", nationalId: "C0002-2" }), // overlaps
      entry({ name: "C,Three", pkz: "20000003", nationalId: "C0002-3" }),
    ];

    await insertEntriesInBatches(id, first);
    await insertEntriesInBatches(id, second);

    const count = await db.ratingListEntry.count({ where: { ratingListId: id } });
    expect(count).toBe(3);
  });

  test("placeholder nationalId (-0 suffix) is allowed to repeat", async () => {
    const id = await freshList();
    // Two genuinely-distinct DWZ players sharing the placeholder VKZ-0
    // (real source-data pattern observed on prod for `70001-0` and `D3043-0`).
    const entries = [
      entry({ name: "Anon,One", pkz: "30000001", nationalId: "70001-0" }),
      entry({ name: "Anon,Two", pkz: "30000002", nationalId: "70001-0" }),
    ];

    await insertEntriesInBatches(id, entries);

    const rows = await db.ratingListEntry.findMany({
      where: { ratingListId: id, nationalId: "70001-0" },
      select: { name: true },
    });
    expect(rows).toHaveLength(2);
  });

  test("non-placeholder nationalId duplicates within one list ARE deduped", async () => {
    const id = await freshList();
    // Same nationalId, different pkz — partial unique on nationalId catches it.
    const entries = [
      entry({ name: "First,Try", pkz: "40000001", nationalId: "C0301-1234" }),
      entry({ name: "Second,Try", pkz: "40000002", nationalId: "C0301-1234" }),
    ];

    await insertEntriesInBatches(id, entries);

    const rows = await db.ratingListEntry.findMany({
      where: { ratingListId: id, nationalId: "C0301-1234" },
      select: { name: true },
    });
    expect(rows).toHaveLength(1);
  });

  test("multi-club DWZ player: same pkz+fideId, different club rows BOTH survive", async () => {
    // Regression for the dropped-active-membership bug: a Zweitmitglied shares
    // one pkz AND one fideId across clubs, differing only by nationalId. The
    // fideId index is now scoped to FIDE-only rows (nationalId IS NULL), so DWZ
    // membership rows fall through to the nationalId key and both persist.
    const id = await freshList();
    const entries = [
      entry({
        name: "Muster,Max",
        pkz: "NU0000001",
        nationalId: "C0359-9001",
        fideId: "99000001",
        membershipActive: false,
      }),
      entry({
        name: "Muster,Max",
        pkz: "NU0000001",
        nationalId: "C0327-9001",
        fideId: "99000001",
        membershipActive: true,
      }),
    ];

    await insertEntriesInBatches(id, entries);

    const rows = await db.ratingListEntry.findMany({
      where: { ratingListId: id, pkz: "NU0000001" },
      select: { nationalId: true },
    });
    expect(rows).toHaveLength(2);
  });

  test("pure FIDE rows (fideId set, no nationalId) ARE deduped by fideId", async () => {
    const id = await freshList();
    const entries = [
      entry({ name: "Foo,One", fideId: "12345" }),
      entry({ name: "Foo,Two", fideId: "12345" }),
    ];

    await insertEntriesInBatches(id, entries);

    const rows = await db.ratingListEntry.findMany({
      where: { ratingListId: id, fideId: "12345" },
      select: { name: true },
    });
    expect(rows).toHaveLength(1);
  });

  test("rows with all null IDs are not deduped (no key to compare)", async () => {
    const id = await freshList();
    // No partial index applies → both rows land. This matches FIDE entries
    // that lack a fideId (rare but possible) and CSV NATIONAL imports without
    // mapped IDs.
    const entries = [
      entry({ name: "Null,One" }),
      entry({ name: "Null,Two" }),
    ];

    await insertEntriesInBatches(id, entries);

    const count = await db.ratingListEntry.count({ where: { ratingListId: id } });
    expect(count).toBe(2);
  });

  test("two distinct rating lists do not interfere (constraint scoped per list)", async () => {
    const idA = await freshList();
    await insertEntriesInBatches(idA, [
      entry({ name: "A,One", pkz: "60000001" }),
    ]);

    const otherList = await db.ratingList.create({
      data: {
        type: "DWZ",
        validityPeriod: `test-${Date.now()}-${Math.random().toString(36).slice(2)}-b`,
        playerCount: 0,
      },
    });
    try {
      // Same pkz as in list A — must be allowed in list B.
      await insertEntriesInBatches(otherList.id, [
        entry({ name: "A,One", pkz: "60000001" }),
      ]);

      const countB = await db.ratingListEntry.count({
        where: { ratingListId: otherList.id, pkz: "60000001" },
      });
      expect(countB).toBe(1);
    } finally {
      await db.ratingList.delete({ where: { id: otherList.id } }).catch(() => {});
    }
  });
});
