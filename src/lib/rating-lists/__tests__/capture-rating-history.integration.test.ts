import "dotenv/config";
import { describe, test, expect, afterEach } from "vitest";
import { bulkInsertRatingEntries, type BulkRatingEntry } from "../bulk-insert";
import { captureRatingHistory } from "../capture-rating-history";
import { db } from "@/lib/db";
import type { RatingListType } from "@/generated/prisma/client";

// Hits the local Postgres (docker compose service `db`). Verifies the
// change-log semantics of captureRatingHistory: one snapshot per subject only
// when rating/dwzIndex changed vs. the previous snapshot; multi-club DWZ
// collapse; FIDE keyed by fideId with null dwzIndex. Skipped without DATABASE_URL.

const haveDb = Boolean(process.env.DATABASE_URL);

// Unique-ish subject keys per run so parallel/repeat runs don't collide (the
// snapshot table is global, not scoped to a RatingList).
const RUN = `IT${Date.now()}${Math.floor(Math.random() * 1e6)}`;
const pkz = (s: string) => `${RUN}P${s}`;
const fide = (s: string) => `${RUN}F${s}`;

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

describe.runIf(haveDb)("captureRatingHistory — change-log semantics", () => {
  const listIds: string[] = [];

  afterEach(async () => {
    for (const id of listIds.splice(0)) {
      await db.ratingList.delete({ where: { id } }).catch(() => {});
    }
    // Snapshots are independent of RatingList (no FK/cascade) — clean by key.
    await db.ratingHistorySnapshot.deleteMany({
      where: { subjectKey: { startsWith: RUN } },
    });
  });

  async function importList(
    type: RatingListType,
    validityPeriod: string,
    rows: (id: string) => BulkRatingEntry[],
  ): Promise<{ inserted: number; corrected: number }> {
    const list = await db.ratingList.create({
      data: { type, validityPeriod, playerCount: 0 },
    });
    listIds.push(list.id);
    await bulkInsertRatingEntries(rows(list.id));
    return captureRatingHistory({ ratingListId: list.id, type, validityPeriod });
  }

  test("first import records one snapshot per changed subject", async () => {
    const key = pkz("A");
    const { inserted } = await importList("DWZ", "202601", (id) => [
      entry(id, { pkz: key, nationalId: "C1-1", rating: 1900, dwzIndex: 65 }),
    ]);
    expect(inserted).toBe(1);

    const rows = await db.ratingHistorySnapshot.findMany({
      where: { type: "DWZ", subjectKey: key },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ rating: 1900, dwzIndex: 65 });
  });

  test("re-import with unchanged values inserts nothing", async () => {
    const key = pkz("B");
    await importList("DWZ", "202601", (id) => [
      entry(id, { pkz: key, nationalId: "C1-1", rating: 1900, dwzIndex: 65 }),
    ]);
    const second = await importList("DWZ", "202602", (id) => [
      entry(id, { pkz: key, nationalId: "C1-1", rating: 1900, dwzIndex: 65 }),
    ]);
    expect(second.inserted).toBe(0);

    const count = await db.ratingHistorySnapshot.count({
      where: { type: "DWZ", subjectKey: key },
    });
    expect(count).toBe(1);
  });

  test("a rating change records exactly one new snapshot", async () => {
    const key = pkz("C");
    await importList("DWZ", "202601", (id) => [
      entry(id, { pkz: key, nationalId: "C1-1", rating: 1900, dwzIndex: 65 }),
    ]);
    const second = await importList("DWZ", "202602", (id) => [
      entry(id, { pkz: key, nationalId: "C1-1", rating: 1912, dwzIndex: 66 }),
    ]);
    expect(second.inserted).toBe(1);

    const rows = await db.ratingHistorySnapshot.findMany({
      where: { type: "DWZ", subjectKey: key },
      orderBy: { observedAt: "asc" },
    });
    expect(rows.map((r) => r.rating)).toEqual([1900, 1912]);
  });

  test("a rating change at an UNCHANGED index corrects the snapshot in place", async () => {
    // The DSB export is computed in real time — the same evaluation index can
    // reappear with a recomputed DWZ. That is a correction of the existing
    // evaluation, not a new one (a new evaluation always moves the index).
    const key = pkz("K");
    await importList("DWZ", "202601", (id) => [
      entry(id, { pkz: key, nationalId: "C1-1", rating: 1490, dwzIndex: 31 }),
    ]);
    const second = await importList("DWZ", "202603", (id) => [
      entry(id, { pkz: key, nationalId: "C1-1", rating: 1512, dwzIndex: 31 }),
    ]);
    expect(second.inserted).toBe(0);
    expect(second.corrected).toBe(1);

    const rows = await db.ratingHistorySnapshot.findMany({
      where: { type: "DWZ", subjectKey: key },
    });
    expect(rows).toHaveLength(1); // no phantom second evaluation …
    expect(rows[0]).toMatchObject({
      rating: 1512, // … the corrected value replaced the first sighting's
      dwzIndex: 31,
      validityPeriod: "202601", // first-sighting metadata is preserved
    });
    expect(rows[0].correctedAt).not.toBeNull();
    // observedAt stays at week 202601's Monday, correctedAt at week 202603's.
    expect(rows[0].observedAt.toISOString().slice(0, 10)).toBe("2025-12-29");
    expect(rows[0].correctedAt!.toISOString().slice(0, 10)).toBe("2026-01-12");
  });

  test("a new evaluation after a correction appends normally and keeps the stamp", async () => {
    const key = pkz("L");
    await importList("DWZ", "202601", (id) => [
      entry(id, { pkz: key, nationalId: "C1-1", rating: 1490, dwzIndex: 31 }),
    ]);
    await importList("DWZ", "202603", (id) => [
      entry(id, { pkz: key, nationalId: "C1-1", rating: 1512, dwzIndex: 31 }),
    ]);
    const third = await importList("DWZ", "202605", (id) => [
      entry(id, { pkz: key, nationalId: "C1-1", rating: 1540, dwzIndex: 32 }),
    ]);
    expect(third.inserted).toBe(1);
    expect(third.corrected).toBe(0);

    const rows = await db.ratingHistorySnapshot.findMany({
      where: { type: "DWZ", subjectKey: key },
      orderBy: { observedAt: "asc" },
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ rating: 1512, dwzIndex: 31 });
    expect(rows[0].correctedAt).not.toBeNull();
    expect(rows[1]).toMatchObject({ rating: 1540, dwzIndex: 32 });
    expect(rows[1].correctedAt).toBeNull();
  });

  test("a FIDE rating change (null index) is never treated as a correction", async () => {
    const key = fide("C");
    await importList("FIDE_STANDARD", "2026-01", (id) => [
      entry(id, { fideId: key, rating: 2450 }),
    ]);
    const second = await importList("FIDE_STANDARD", "2026-02", (id) => [
      entry(id, { fideId: key, rating: 2460 }),
    ]);
    expect(second.inserted).toBe(1);
    expect(second.corrected).toBe(0);

    const rows = await db.ratingHistorySnapshot.findMany({
      where: { type: "FIDE_STANDARD", subjectKey: key },
      orderBy: { observedAt: "asc" },
    });
    expect(rows.map((r) => r.rating)).toEqual([2450, 2460]);
    expect(rows.every((r) => r.correctedAt === null)).toBe(true);
  });

  test("an index-only change (same rating) still records a snapshot", async () => {
    const key = pkz("D");
    await importList("DWZ", "202601", (id) => [
      entry(id, { pkz: key, nationalId: "C1-1", rating: 1900, dwzIndex: 65 }),
    ]);
    const second = await importList("DWZ", "202602", (id) => [
      entry(id, { pkz: key, nationalId: "C1-1", rating: 1900, dwzIndex: 66 }),
    ]);
    expect(second.inserted).toBe(1);
    expect(
      await db.ratingHistorySnapshot.count({ where: { type: "DWZ", subjectKey: key } }),
    ).toBe(2);
  });

  test("same-week re-import updates the week's snapshot in place (daily sync)", async () => {
    // The daily content-hash sync can import several times within one
    // validity week. observedAt is week-keyed (ISO Monday), so the second
    // capture conflicts on (type, subjectKey, observedAt) — it must UPDATE
    // the week's snapshot to the latest value, not silently drop it.
    const key = pkz("W");
    await importList("DWZ", "202601", (id) => [
      entry(id, { pkz: key, nationalId: "C1-1", rating: 1900, dwzIndex: 65 }),
    ]);
    await importList("DWZ", "202601", (id) => [
      entry(id, { pkz: key, nationalId: "C1-1", rating: 1925, dwzIndex: 66 }),
    ]);

    const rows = await db.ratingHistorySnapshot.findMany({
      where: { type: "DWZ", subjectKey: key },
    });
    expect(rows).toHaveLength(1); // still one row for the week …
    expect(rows[0]).toMatchObject({ rating: 1925, dwzIndex: 66 }); // … at the latest value
  });

  test("multi-club DWZ player collapses to the ACTIVE membership row", async () => {
    const key = pkz("E");
    const { inserted } = await importList("DWZ", "202601", (id) => [
      entry(id, {
        pkz: key,
        nationalId: "C9-1",
        rating: 2000,
        dwzIndex: 40,
        membershipActive: false,
      }),
      entry(id, {
        pkz: key,
        nationalId: "C9-2",
        rating: 2000,
        dwzIndex: 40,
        membershipActive: true,
      }),
    ]);
    // Both entry rows share the same rating here, but DISTINCT ON must yield a
    // single snapshot for the person, not two.
    expect(inserted).toBe(1);
    expect(
      await db.ratingHistorySnapshot.count({ where: { type: "DWZ", subjectKey: key } }),
    ).toBe(1);
  });

  test("FIDE is keyed by fideId and stores null dwzIndex", async () => {
    const key = fide("A");
    const { inserted } = await importList("FIDE_STANDARD", "2026-01", (id) => [
      entry(id, { fideId: key, rating: 2450 }),
    ]);
    expect(inserted).toBe(1);

    const rows = await db.ratingHistorySnapshot.findMany({
      where: { type: "FIDE_STANDARD", subjectKey: key },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].rating).toBe(2450);
    expect(rows[0].dwzIndex).toBeNull();
  });

  test("DWZ and FIDE series for the same person are independent", async () => {
    const dwzKey = pkz("F");
    const fideKey = fide("B");
    await importList("DWZ", "202601", (id) => [
      entry(id, { pkz: dwzKey, nationalId: "C1-1", rating: 1900, dwzIndex: 65 }),
    ]);
    await importList("FIDE_STANDARD", "2026-01", (id) => [
      entry(id, { fideId: fideKey, rating: 2100 }),
    ]);

    expect(
      await db.ratingHistorySnapshot.count({ where: { subjectKey: dwzKey } }),
    ).toBe(1);
    expect(
      await db.ratingHistorySnapshot.count({ where: { subjectKey: fideKey } }),
    ).toBe(1);
  });

  test("NATIONAL type is a no-op", async () => {
    const { inserted } = await importList("NATIONAL", "2026-01", (id) => [
      entry(id, { nationalId: pkz("G"), rating: 1500 }),
    ]);
    expect(inserted).toBe(0);
  });
});
