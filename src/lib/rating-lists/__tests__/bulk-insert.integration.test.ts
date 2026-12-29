import "dotenv/config";
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import { bulkInsertRatingEntries, type BulkRatingEntry } from "../bulk-insert";
import { db } from "@/lib/db";

// Hits the local Postgres (docker compose service `db`). Verifies that the
// pg-COPY-based bulk insert preserves the same dedup semantics that the old
// createMany({ skipDuplicates: true }) path provided via the partial unique
// indexes from migration 20260425151452.
//
// Skipped if DATABASE_URL is missing (e.g. on a build box without docker).

const haveDb = Boolean(process.env.DATABASE_URL);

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

describe.runIf(haveDb)("bulkInsertRatingEntries — semantics", () => {
  let listId: string;

  beforeAll(async () => {
    const idx = await db.$queryRawUnsafe<Array<{ indexname: string }>>(
      `SELECT indexname FROM pg_indexes
        WHERE tablename = 'RatingListEntry'
          AND indexname IN (
            'RatingListEntry_ratingListId_nationalId_key',
            'RatingListEntry_ratingListId_pkz_key'
          );`,
    );
    const names = new Set(idx.map((r) => r.indexname));
    // Migration 20260628200937 makes nationalId the DWZ membership dedup key and
    // DROPS the pkz uniqueness so a player keeps one row per club. Guard that the
    // test DB is on that migration, else the multi-club assertions are meaningless.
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
      await db.ratingList.delete({ where: { id: listId } }).catch(() => {});
    }
  });

  async function freshList(): Promise<string> {
    const created = await db.ratingList.create({
      data: {
        type: "DWZ",
        validityPeriod: `bulk-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        playerCount: 0,
      },
    });
    listId = created.id;
    return created.id;
  }

  test("inserts all rows, count matches input, FK is set correctly", async () => {
    const id = await freshList();
    const rows: BulkRatingEntry[] = Array.from({ length: 5000 }, (_, i) =>
      entry(id, {
        name: `Player,${i}`,
        pkz: `BULK${i.toString().padStart(7, "0")}`,
        rating: 1000 + i,
      }),
    );

    await bulkInsertRatingEntries(rows);

    const count = await db.ratingListEntry.count({
      where: { ratingListId: id },
    });
    expect(count).toBe(5000);
  });

  test("re-running the same batch is idempotent (nationalId membership key)", async () => {
    const id = await freshList();
    const rows = [
      entry(id, { name: "A,One", pkz: "10000001", nationalId: "C0001-1" }),
      entry(id, { name: "B,Two", pkz: "10000002", nationalId: "C0001-2" }),
      entry(id, { name: "C,Three", pkz: "10000003", nationalId: "C0001-3" }),
    ];

    await bulkInsertRatingEntries(rows);
    await bulkInsertRatingEntries(rows);

    const count = await db.ratingListEntry.count({
      where: { ratingListId: id },
    });
    expect(count).toBe(3);
  });

  test("pkz alone no longer dedupes — a person keeps one row per club", async () => {
    const id = await freshList();
    // Same person (pkz), two clubs (different nationalId): both rows survive.
    const rows = [
      entry(id, { name: "Multi,Club", pkz: "11000001", nationalId: "C0100-7" }),
      entry(id, { name: "Multi,Club", pkz: "11000001", nationalId: "C0200-9" }),
    ];

    await bulkInsertRatingEntries(rows);

    const count = await db.ratingListEntry.count({
      where: { ratingListId: id, pkz: "11000001" },
    });
    expect(count).toBe(2);
  });

  test("overlapping batches: union not sum", async () => {
    const id = await freshList();
    const first = [
      entry(id, { name: "A,One", pkz: "20000001", nationalId: "C0002-1" }),
      entry(id, { name: "B,Two", pkz: "20000002", nationalId: "C0002-2" }),
    ];
    const second = [
      entry(id, { name: "B,Two", pkz: "20000002", nationalId: "C0002-2" }),
      entry(id, { name: "C,Three", pkz: "20000003", nationalId: "C0002-3" }),
    ];

    await bulkInsertRatingEntries(first);
    await bulkInsertRatingEntries(second);

    const count = await db.ratingListEntry.count({
      where: { ratingListId: id },
    });
    expect(count).toBe(3);
  });

  test("placeholder nationalId (-0 suffix) is allowed to repeat", async () => {
    const id = await freshList();
    const rows = [
      entry(id, { name: "Anon,One", pkz: "30000001", nationalId: "70001-0" }),
      entry(id, { name: "Anon,Two", pkz: "30000002", nationalId: "70001-0" }),
    ];

    await bulkInsertRatingEntries(rows);

    const found = await db.ratingListEntry.findMany({
      where: { ratingListId: id, nationalId: "70001-0" },
      select: { name: true },
    });
    expect(found).toHaveLength(2);
  });

  test("non-placeholder nationalId duplicates ARE deduped", async () => {
    const id = await freshList();
    const rows = [
      entry(id, {
        name: "First,Try",
        pkz: "40000001",
        nationalId: "C0301-1234",
      }),
      entry(id, {
        name: "Second,Try",
        pkz: "40000002",
        nationalId: "C0301-1234",
      }),
    ];

    await bulkInsertRatingEntries(rows);

    const found = await db.ratingListEntry.findMany({
      where: { ratingListId: id, nationalId: "C0301-1234" },
      select: { name: true },
    });
    expect(found).toHaveLength(1);
  });

  test("multi-club DWZ player: same pkz+fideId, different club rows BOTH survive", async () => {
    // Regression for the dropped-active-membership bug. Mirrors the real DSB
    // shape (e.g. Max Muster NU0000001): a Zweitmitglied is listed once per
    // club — same lifetime pkz AND same fideId, different nationalId (VKZ-Mgl),
    // different membershipActive (passive at one club, active at another). The
    // old (ratingListId, pkz) + (ratingListId, fideId) unique indexes dropped
    // the active row; now nationalId is the membership key so both persist.
    const id = await freshList();
    const rows = [
      entry(id, {
        name: "Muster,Max",
        pkz: "NU0000001",
        nationalId: "C0359-9001",
        fideId: "99000001",
        club: "Ssg Fils-Lauter e.V.",
        membershipActive: false,
        rating: 2093,
      }),
      entry(id, {
        name: "Muster,Max",
        pkz: "NU0000001",
        nationalId: "C0327-9001",
        fideId: "99000001",
        club: "SF 1876 Göppingen",
        membershipActive: true,
        rating: 2093,
      }),
    ];

    await bulkInsertRatingEntries(rows);

    const found = await db.ratingListEntry.findMany({
      where: { ratingListId: id, pkz: "NU0000001" },
      orderBy: { nationalId: "asc" },
      select: { nationalId: true, club: true, membershipActive: true },
    });
    expect(found).toHaveLength(2);
    expect(found.map((r) => r.nationalId)).toEqual(["C0327-9001", "C0359-9001"]);
    // The active (authoritative playing) club survives — it was the dropped one.
    expect(
      found.find((r) => r.nationalId === "C0327-9001")?.membershipActive,
    ).toBe(true);
  });

  test("pure FIDE rows (fideId set, no nationalId) ARE deduped by fideId", async () => {
    const id = await freshList();
    const rows = [
      entry(id, { name: "Foo,One", fideId: "12345" }),
      entry(id, { name: "Foo,Two", fideId: "12345" }),
    ];

    await bulkInsertRatingEntries(rows);

    const found = await db.ratingListEntry.findMany({
      where: { ratingListId: id, fideId: "12345" },
      select: { name: true },
    });
    expect(found).toHaveLength(1);
  });

  test("rows with all null IDs are not deduped", async () => {
    const id = await freshList();
    const rows = [entry(id, { name: "Null,One" }), entry(id, { name: "Null,Two" })];

    await bulkInsertRatingEntries(rows);

    const count = await db.ratingListEntry.count({
      where: { ratingListId: id },
    });
    expect(count).toBe(2);
  });

  test("two distinct rating lists do not interfere", async () => {
    const idA = await freshList();
    await bulkInsertRatingEntries([
      entry(idA, { name: "A,One", pkz: "60000001" }),
    ]);

    const otherList = await db.ratingList.create({
      data: {
        type: "DWZ",
        validityPeriod: `bulk-${Date.now()}-${Math.random().toString(36).slice(2)}-b`,
        playerCount: 0,
      },
    });
    try {
      await bulkInsertRatingEntries([
        entry(otherList.id, { name: "A,One", pkz: "60000001" }),
      ]);

      const countB = await db.ratingListEntry.count({
        where: { ratingListId: otherList.id, pkz: "60000001" },
      });
      expect(countB).toBe(1);
    } finally {
      await db.ratingList.delete({ where: { id: otherList.id } }).catch(() => {});
    }
  });

  test("preserves CSV-edge characters (commas, quotes, newlines, backslashes) in name/club", async () => {
    const id = await freshList();
    const rows = [
      entry(id, {
        name: 'Comma,Player "the Quote"',
        pkz: "70000001",
        club: "Club, with comma",
      }),
      entry(id, {
        name: "Newline\nPlayer",
        pkz: "70000002",
        club: 'Club"with"quote',
      }),
      entry(id, {
        name: "Backslash\\Player",
        pkz: "70000003",
        club: "Club\\with\\backslash",
      }),
      entry(id, {
        name: "Tab\tPlayer",
        pkz: "70000004",
        club: "Carriage\rReturn",
      }),
    ];

    await bulkInsertRatingEntries(rows);

    const found = await db.ratingListEntry.findMany({
      where: { ratingListId: id },
      orderBy: { pkz: "asc" },
      select: { name: true, club: true, pkz: true },
    });
    expect(found).toHaveLength(4);
    expect(found[0].name).toBe('Comma,Player "the Quote"');
    expect(found[0].club).toBe("Club, with comma");
    expect(found[1].name).toBe("Newline\nPlayer");
    expect(found[1].club).toBe('Club"with"quote');
    expect(found[2].name).toBe("Backslash\\Player");
    expect(found[2].club).toBe("Club\\with\\backslash");
    expect(found[3].name).toBe("Tab\tPlayer");
    expect(found[3].club).toBe("Carriage\rReturn");
  });

  test("handles empty input without error", async () => {
    await expect(bulkInsertRatingEntries([])).resolves.toBeUndefined();
  });

  test("preserves all column values: title, rating, fideId, nationalId, birthDate, federation, sex, club, kFactor, dwzIndex", async () => {
    const id = await freshList();
    await bulkInsertRatingEntries([
      entry(id, {
        name: "Full,Row",
        title: "GM",
        rating: 2750,
        fideId: "1503014",
        nationalId: "C0301-9999",
        birthDate: "1990",
        federation: "NOR",
        sex: "M",
        club: "Some Club",
        kFactor: 10,
        pkz: "80000001",
        dwzIndex: 42,
      }),
    ]);

    const row = await db.ratingListEntry.findFirst({
      where: { ratingListId: id, pkz: "80000001" },
    });
    expect(row).not.toBeNull();
    expect(row).toMatchObject({
      name: "Full,Row",
      title: "GM",
      rating: 2750,
      fideId: "1503014",
      nationalId: "C0301-9999",
      birthDate: "1990",
      federation: "NOR",
      sex: "M",
      club: "Some Club",
      kFactor: 10,
      pkz: "80000001",
      dwzIndex: 42,
    });
  });
});
