import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    ratingListEntry: {
      createMany: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { insertEntriesInBatches } from "../batch-insert";
import type { ParsedRatingEntry } from "../fide-parser";

const mockCreateMany = vi.mocked(db.ratingListEntry.createMany);

beforeEach(() => {
  vi.clearAllMocks();
  mockCreateMany.mockResolvedValue({ count: 0 } as never);
});

function entry(overrides: Partial<ParsedRatingEntry> = {}): ParsedRatingEntry {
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
    ...overrides,
  } as ParsedRatingEntry;
}

describe("insertEntriesInBatches", () => {
  test("passes skipDuplicates: true so retries are idempotent", async () => {
    await insertEntriesInBatches("list-1", [entry()]);

    expect(mockCreateMany).toHaveBeenCalledWith(
      expect.objectContaining({ skipDuplicates: true }),
    );
  });

  test("sets skipDuplicates on every batch when entries span multiple batches", async () => {
    // BATCH_SIZE in batch-insert.ts is 1000; create a small input that still
    // produces 2 batches by relying on the slice() boundary at 1000.
    const entries = Array.from({ length: 1500 }, (_, i) =>
      entry({ name: `Player,${i}` }),
    );

    await insertEntriesInBatches("list-1", entries);

    expect(mockCreateMany).toHaveBeenCalledTimes(2);
    for (const call of mockCreateMany.mock.calls) {
      expect(call[0]).toEqual(
        expect.objectContaining({ skipDuplicates: true }),
      );
    }
  });

  // H4 boundary pins: BATCH_SIZE is 1000. A mutation to `<` / `<=` or an
  // off-by-one in the slice window would survive the existing 1500-entry
  // test, so pin the exact boundary.
  test("exactly 1000 entries → a single createMany call with all 1000 rows", async () => {
    const entries = Array.from({ length: 1000 }, (_, i) =>
      entry({ name: `Player,${i}` }),
    );

    await insertEntriesInBatches("list-1", entries);

    expect(mockCreateMany).toHaveBeenCalledTimes(1);
    const data = (mockCreateMany.mock.calls[0][0] as { data: unknown[] }).data;
    expect(data).toHaveLength(1000);
  });

  test("1001 entries → two calls sized [1000, 1]", async () => {
    const entries = Array.from({ length: 1001 }, (_, i) =>
      entry({ name: `Player,${i}` }),
    );

    await insertEntriesInBatches("list-1", entries);

    const sizes = mockCreateMany.mock.calls.map(
      (call) => (call[0] as { data: unknown[] }).data.length,
    );
    expect(sizes).toEqual([1000, 1]);
  });

  test("empty input performs no DB call at all", async () => {
    await insertEntriesInBatches("list-1", []);
    expect(mockCreateMany).not.toHaveBeenCalled();
  });

  // BUG-003: RatingListEntry has NO `inactive` column, but the FIDE parser
  // always sets `inactive` on ParsedRatingEntry (buildEntry/buildStreamEntry).
  // Spreading `...entry` forwarded that key into createMany data, which the
  // real Prisma client rejects with PrismaClientValidationError ("Unknown
  // argument `inactive`") — the manual FIDE upload route (fetchAndParseFideList
  // / parseFideZip → upsertRatingList) has crashed since the flag landed.
  // The db mock here can't validate columns, so we pin the row shape instead.
  describe("FIDE `inactive` parser metadata (BUG-003)", () => {
    function rowsOfCall(callIndex = 0): Record<string, unknown>[] {
      return (
        mockCreateMany.mock.calls[callIndex][0] as {
          data: Record<string, unknown>[];
        }
      ).data;
    }

    test("never forwards the non-column `inactive` key to createMany", async () => {
      await insertEntriesInBatches("list-1", [
        entry({ name: "Active,Anna", inactive: false }),
        entry({ name: "Idle,Ivan", inactive: true }),
      ]);

      for (const row of rowsOfCall()) {
        expect(row).not.toHaveProperty("inactive");
      }
    });

    test("maps FIDE inactive → membershipActive like the sync pipeline (fide-sync.ts)", async () => {
      await insertEntriesInBatches("list-1", [
        entry({ name: "Active,Anna", inactive: false }),
        entry({ name: "Idle,Ivan", inactive: true }),
      ]);

      const rows = rowsOfCall();
      expect(rows[0].membershipActive).toBe(true);
      expect(rows[1].membershipActive).toBe(false);
    });

    test("entries without the flag (NATIONAL parser) leave membershipActive unset", async () => {
      await insertEntriesInBatches("list-1", [entry({ name: "Csv,Carl" })]);

      const [row] = rowsOfCall();
      expect(row).not.toHaveProperty("inactive");
      expect(row.membershipActive).toBeUndefined();
    });

    test("DWZ entries keep their explicit membershipActive (A/P/null passthrough)", async () => {
      const dwz = (membershipActive: boolean | null) =>
        ({
          ...entry({ name: "Dwz,Doris" }),
          pkz: "12345",
          dwzIndex: 42,
          membershipActive,
        }) as never;

      await insertEntriesInBatches("list-1", [dwz(true), dwz(false), dwz(null)]);

      const rows = rowsOfCall();
      expect(rows.map((r) => r.membershipActive)).toEqual([true, false, null]);
      expect(rows.map((r) => r.pkz)).toEqual(["12345", "12345", "12345"]);
      expect(rows.map((r) => r.dwzIndex)).toEqual([42, 42, 42]);
    });
  });

  test("attaches ratingListId to every row", async () => {
    await insertEntriesInBatches("list-42", [
      entry({ name: "A,A" }),
      entry({ name: "B,B" }),
    ]);

    const data = (mockCreateMany.mock.calls[0][0] as { data: { ratingListId: string }[] }).data;
    expect(data).toHaveLength(2);
    expect(data.every((row) => row.ratingListId === "list-42")).toBe(true);
  });
});
