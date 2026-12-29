// Direct coverage for dwz-zip-import.ts — the shared DWZ import pipeline.
//
// This is the pipeline's ONLY unit-test home: since the legacy CSV source was
// removed, dwz-sync.test.ts covers just the thin lock→REST→refreshes
// orchestrator, and the pipeline specs that used to live there (skip/resume/
// ordering/batching) moved into the "pipeline behavior" block below.

import { describe, test, expect, vi, beforeEach } from "vitest";
import type { DwzOnBatch, DwzParseStreamOptions } from "../dwz-parser";

vi.mock("@/lib/db", () => ({
  db: {
    ratingList: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

vi.mock("../dwz-parser", () => ({
  parseDwzZipStream: vi.fn(),
  sniffDwzListIdentity: vi.fn(),
}));

vi.mock("../bulk-insert", () => ({
  bulkInsertRatingEntries: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../capture-rating-history", () => ({
  captureRatingHistory: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../capture-percentile-snapshots", () => ({
  capturePercentileSnapshots: vi.fn().mockResolvedValue(undefined),
}));

import { db } from "@/lib/db";
import { parseDwzZipStream, sniffDwzListIdentity } from "../dwz-parser";
import { bulkInsertRatingEntries } from "../bulk-insert";
import { captureRatingHistory } from "../capture-rating-history";
import { capturePercentileSnapshots } from "../capture-percentile-snapshots";
import { importDwzZipBuffer } from "../dwz-zip-import";

/* eslint-disable @typescript-eslint/no-explicit-any */
const mockFindFirst = db.ratingList.findFirst as any;
const mockCreate = db.ratingList.create as any;
const mockUpdate = db.ratingList.update as any;
const mockDelete = db.ratingList.delete as any;
const mockDeleteMany = db.ratingList.deleteMany as any;
/* eslint-enable @typescript-eslint/no-explicit-any */
const mockBulkInsert = vi.mocked(bulkInsertRatingEntries);
const mockSniff = vi.mocked(sniffDwzListIdentity);
const mockStream = vi.mocked(parseDwzZipStream);

// Shorthand: the sniff's identity result. The hash is the sync's dedupe key.
const identity = (validityPeriod: string | null, contentHash = "hash-a") => ({
  validityPeriod,
  contentHash,
});
const mockHistory = vi.mocked(captureRatingHistory);
const mockPercentiles = vi.mocked(capturePercentileSnapshots);

const makeEntry = (i: number) => ({
  name: `Player,${i}`,
  rating: 1500,
  title: null,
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
});

function driveStream(
  entries: ReturnType<typeof makeEntry>[],
  validityPeriod: string | null,
) {
  return async (
    _buffer: Buffer,
    onBatch: DwzOnBatch,
    options: DwzParseStreamOptions = {},
  ) => {
    const batchSize = options.batchSize ?? 1000;
    for (let i = 0; i < entries.length; i += batchSize) {
      await onBatch(entries.slice(i, i + batchSize));
    }
    return { playerCount: entries.length, validityPeriod };
  };
}

const ctx = () => ({ source: "unit-test", log: vi.fn(), force: false });

beforeEach(() => {
  vi.clearAllMocks();
  mockHistory.mockResolvedValue({ inserted: 0, corrected: 0 });
  mockPercentiles.mockResolvedValue({ inserted: 0, skipped: false });
  mockBulkInsert.mockResolvedValue(undefined);
  mockUpdate.mockResolvedValue({});
  mockDeleteMany.mockResolvedValue({ count: 0 });
  mockDelete.mockResolvedValue({});
});

describe("importDwzZipBuffer — capture wiring", () => {
  test("captures history then percentiles for the new list, both BEFORE the old-list delete", async () => {
    const order: string[] = [];
    mockSniff.mockResolvedValue(identity("202518"));
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockResolvedValue({ id: "new-list" });
    mockStream.mockImplementation(driveStream([makeEntry(1)], "202518"));
    mockUpdate.mockImplementation(async () => {
      order.push("update");
      return {};
    });
    mockHistory.mockImplementation(async () => {
      order.push("history");
      return { inserted: 0, corrected: 0 };
    });
    mockPercentiles.mockImplementation(async () => {
      order.push("percentiles");
      return { inserted: 0, skipped: false };
    });
    mockDeleteMany.mockImplementation(async () => {
      order.push("deleteMany");
      return { count: 1 };
    });

    const result = await importDwzZipBuffer(Buffer.alloc(4), ctx());
    expect(result).toEqual({
      playerCount: 1,
      validityPeriod: "202518",
      skipped: false,
    });

    // Captures read the just-inserted entries → must run after the count
    // update and strictly before the old lists are deleted.
    expect(order).toEqual(["update", "history", "percentiles", "deleteMany"]);
    expect(mockHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        ratingListId: "new-list",
        type: "DWZ",
        validityPeriod: "202518",
      }),
    );
    expect(mockPercentiles).toHaveBeenCalledWith(
      expect.objectContaining({
        ratingListId: "new-list",
        type: "DWZ",
        validityPeriod: "202518",
      }),
    );
  });

  test("capture failures are non-fatal: import completes and old lists are still swapped", async () => {
    mockSniff.mockResolvedValue(identity("202518"));
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockResolvedValue({ id: "new-list" });
    mockStream.mockImplementation(driveStream([makeEntry(1)], "202518"));
    mockHistory.mockRejectedValue(new Error("history exploded"));
    mockPercentiles.mockRejectedValue(new Error("percentiles exploded"));

    const log = vi.fn();
    const result = await importDwzZipBuffer(Buffer.alloc(4), {
      source: "unit-test",
      log,
      force: false,
    });

    expect(result.skipped).toBe(false);
    expect(result.playerCount).toBe(1);
    expect(mockDeleteMany).toHaveBeenCalledWith({
      where: { type: "DWZ", id: { not: "new-list" } },
    });
    // Both failures are logged as non-fatal.
    const logged = log.mock.calls.map((c) => String(c[0])).join("\n");
    expect(logged).toMatch(/Rating-history capture failed \(non-fatal\)/);
    expect(logged).toMatch(/Percentile capture failed \(non-fatal\)/);
  });

  test("skip path (unchanged content hash) never parses, inserts or captures", async () => {
    mockSniff.mockResolvedValue(identity("202517", "hash-unchanged"));
    mockFindFirst.mockResolvedValue({ id: "existing", playerCount: 100 });

    const result = await importDwzZipBuffer(Buffer.alloc(4), ctx());
    expect(result).toEqual({
      playerCount: 100,
      validityPeriod: "202517",
      skipped: true,
    });
    // The dedupe lookup is keyed by CONTENT HASH, not the week key — the
    // Wertungsportal changes data within a week, so the week key alone would
    // make the daily sync a weekly one.
    expect(mockFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { type: "DWZ", contentHash: "hash-unchanged" },
      }),
    );
    expect(mockStream).not.toHaveBeenCalled();
    expect(mockHistory).not.toHaveBeenCalled();
    expect(mockPercentiles).not.toHaveBeenCalled();
    expect(mockDeleteMany).not.toHaveBeenCalled();
  });

  test("changed content within the same validity week imports as a fresh list", async () => {
    // findFirst misses because the HASH differs — even though a completed
    // list for week 202517 exists in the DB.
    mockSniff.mockResolvedValue(identity("202517", "hash-new"));
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockResolvedValue({ id: "fresh-list" });
    mockStream.mockImplementation(driveStream([makeEntry(1)], "202517"));

    const result = await importDwzZipBuffer(Buffer.alloc(4), ctx());

    expect(result.skipped).toBe(false);
    expect(mockCreate).toHaveBeenCalledWith({
      data: {
        type: "DWZ",
        validityPeriod: "202517",
        contentHash: "hash-new",
        playerCount: 0,
      },
    });
    // The stale same-week list is removed by the existing delete-old swap.
    expect(mockDeleteMany).toHaveBeenCalledWith({
      where: { type: "DWZ", id: { not: "fresh-list" } },
    });
  });
});

describe("importDwzZipBuffer — failure cleanup", () => {
  test("zero-entry parse throws and KEEPS the sentinel row for resume", async () => {
    mockSniff.mockResolvedValue(identity("202518"));
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockResolvedValue({ id: "new-list" });
    mockStream.mockImplementation(driveStream([], "202518"));

    await expect(importDwzZipBuffer(Buffer.alloc(4), ctx())).rejects.toThrow(
      /0 entries/,
    );
    // The playerCount=0 row is the documented resume sentinel — not deleted.
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockDeleteMany).not.toHaveBeenCalled();
  });

  test("failure WITHOUT a validity period also keeps the sentinel — the hash is the resume key", async () => {
    // Pre-hash, a period-less row was a permanent orphan and got deleted.
    // Now the contentHash identifies it, so the next run of identical
    // content resumes into it, and a changed-content run's delete-old swap
    // removes it.
    mockSniff.mockResolvedValue(identity(null));
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockResolvedValue({ id: "sentinel-list" });
    mockStream.mockRejectedValue(new Error("parse blew up"));

    await expect(importDwzZipBuffer(Buffer.alloc(4), ctx())).rejects.toThrow(
      "parse blew up",
    );
    expect(mockDelete).not.toHaveBeenCalled();
  });

  test("failure on an existing (resumed) row never deletes it, even without entries inserted", async () => {
    mockSniff.mockResolvedValue(identity("202518"));
    mockFindFirst.mockResolvedValue({ id: "stale-list", playerCount: 0 });
    mockStream.mockRejectedValue(new Error("network reset"));

    await expect(importDwzZipBuffer(Buffer.alloc(4), ctx())).rejects.toThrow(
      "network reset",
    );
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockDelete).not.toHaveBeenCalled();
  });
});

describe("importDwzZipBuffer — force and resume rows", () => {
  test("force=true re-imports into the existing completed row (no create)", async () => {
    mockSniff.mockResolvedValue(identity("202517"));
    mockFindFirst.mockResolvedValue({ id: "existing", playerCount: 100 });
    mockStream.mockImplementation(driveStream([makeEntry(1), makeEntry(2)], "202517"));

    const result = await importDwzZipBuffer(Buffer.alloc(4), {
      source: "unit-test",
      log: vi.fn(),
      force: true,
    });

    expect(result.skipped).toBe(false);
    expect(result.playerCount).toBe(2);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "existing" },
      data: { playerCount: 2 },
    });
    expect(mockDeleteMany).toHaveBeenCalledWith({
      where: { type: "DWZ", id: { not: "existing" } },
    });
  });

  test("every inserted batch is keyed to the target list id", async () => {
    mockSniff.mockResolvedValue(identity("202518"));
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockResolvedValue({ id: "new-list" });
    mockStream.mockImplementation(
      driveStream(Array.from({ length: 3 }, (_, i) => makeEntry(i)), "202518"),
    );

    await importDwzZipBuffer(Buffer.alloc(4), ctx());
    expect(mockBulkInsert).toHaveBeenCalledTimes(1);
    const rows = mockBulkInsert.mock.calls[0][0] as { ratingListId: string; name: string }[];
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.ratingListId === "new-list")).toBe(true);
  });
});

// Pipeline specs that used to run through syncDwzRatingList's CSV path — the
// contract is unchanged, only the entry point moved to the pipeline itself.
describe("importDwzZipBuffer — pipeline behavior", () => {
  test("creates row first, streams batches, updates count, deletes old (in that order)", async () => {
    const callOrder: string[] = [];

    mockSniff.mockResolvedValue(identity("202518"));
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockImplementation(async (args: { data: { playerCount: number } }) => {
      callOrder.push(`create(playerCount=${args.data.playerCount})`);
      return { id: "new-list" };
    });
    mockStream.mockImplementation(async (_buf, onBatch) => {
      callOrder.push("insertBatch");
      await onBatch([makeEntry(1), makeEntry(2), makeEntry(3)]);
      return { playerCount: 3, validityPeriod: "202518" };
    });
    mockUpdate.mockImplementation(async (args: { data: { playerCount: number } }) => {
      callOrder.push(`update(playerCount=${args.data.playerCount})`);
      return {};
    });
    mockDeleteMany.mockImplementation(async () => {
      callOrder.push("deleteMany");
      return { count: 1 };
    });

    const result = await importDwzZipBuffer(Buffer.alloc(4), ctx());

    expect(result.skipped).toBe(false);
    expect(result.playerCount).toBe(3);
    // Row created with playerCount=0 (in-progress sentinel) BEFORE any insert,
    // batches inserted via stream, THEN count bumped, THEN old lists deleted.
    expect(callOrder).toEqual([
      "create(playerCount=0)",
      "insertBatch",
      "update(playerCount=3)",
      "deleteMany",
    ]);
  });

  test("passes each streamed batch through separately, never accumulating", async () => {
    mockSniff.mockResolvedValue(identity("202518"));
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockResolvedValue({ id: "new-list" });
    mockStream.mockImplementation(async (_buf, onBatch) => {
      await onBatch([makeEntry(1), makeEntry(2)]);
      await onBatch([makeEntry(3), makeEntry(4), makeEntry(5)]);
      await onBatch([makeEntry(6)]);
      return { playerCount: 6, validityPeriod: "202518" };
    });

    await importDwzZipBuffer(Buffer.alloc(4), ctx());

    expect(mockBulkInsert).toHaveBeenCalledTimes(3);
    const sizes = mockBulkInsert.mock.calls.map((c) => (c[0] as unknown[]).length);
    expect(sizes).toEqual([2, 3, 1]);
  });

  test("if a batch insert fails mid-stream, playerCount stays 0 so future runs resume", async () => {
    mockSniff.mockResolvedValue(identity("202518"));
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockResolvedValue({ id: "new-list" });
    mockStream.mockImplementation(async (_buf, onBatch) => {
      await onBatch([makeEntry(1)]); // first batch ok
      await onBatch([makeEntry(2)]); // this one rejects
      return { playerCount: 2, validityPeriod: "202518" };
    });
    let calls = 0;
    mockBulkInsert.mockImplementation(async () => {
      calls++;
      if (calls === 2) throw new Error("DB write error");
    });

    await expect(importDwzZipBuffer(Buffer.alloc(4), ctx())).rejects.toThrow(
      "DB write error",
    );

    // The sentinel row survives for resume; no count bump, no old-list swap.
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockDeleteMany).not.toHaveBeenCalled();
  });

  test("null validity period still dedupes and skips by content hash", async () => {
    // Pre-hash, a period-less archive re-imported on every run. The hash
    // gives it an identity, so unchanged content skips like any other.
    mockSniff.mockResolvedValue(identity(null, "hash-periodless"));
    mockFindFirst.mockResolvedValue({ id: "existing", playerCount: 42 });

    const result = await importDwzZipBuffer(Buffer.alloc(4), ctx());

    expect(result).toEqual({
      playerCount: 42,
      validityPeriod: null,
      skipped: true,
    });
    expect(mockFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { type: "DWZ", contentHash: "hash-periodless" },
      }),
    );
    expect(mockStream).not.toHaveBeenCalled();
  });
});
