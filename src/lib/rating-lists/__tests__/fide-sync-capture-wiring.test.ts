// Capture wiring of the FIDE sync pipeline — the invocation CONTRACT between
// fide-sync.ts and the two capture modules, mirroring the pins that
// dwz-zip-import.test.ts holds for the DWZ side:
//
//   update(playerCount) → captureRatingHistory → capturePercentileSnapshots
//   → deleteMany(old lists)
//
// The order matters: both captures read the just-imported list's entries, so
// they must run BEFORE the per-type cleanup deletes anything, and both are
// best-effort (a capture failure must never abort the import or skip the
// cleanup). fide-sync.test.ts deliberately does NOT mock the capture modules
// (they no-op there via the missing DATABASE_URL), so the wiring lives here
// with both modules properly mocked.

import { describe, test, expect, vi, beforeEach } from "vitest";
import type {
  FideOnBatch,
  FideParseStreamOptions,
  ParsedRatingEntry,
} from "../fide-parser";

vi.mock("@/lib/db", () => ({
  db: {
    ratingList: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

vi.mock("../fide-parser", async () => {
  const actual = await vi.importActual<typeof import("../fide-parser")>(
    "../fide-parser",
  );
  return {
    ...actual,
    extractFideXmlToDisk: vi.fn(),
    parseFideXmlStreamFromDisk: vi.fn(),
    sniffFideValidityPeriod: vi.fn(),
  };
});

vi.mock("../sync-lock", () => ({
  withRatingListSyncLock: vi.fn(),
}));

vi.mock("../bulk-insert", () => ({
  bulkInsertRatingEntries: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../capture-rating-history", () => ({
  captureRatingHistory: vi.fn().mockResolvedValue({ inserted: 0, corrected: 0 }),
}));

vi.mock("../capture-percentile-snapshots", () => ({
  capturePercentileSnapshots: vi
    .fn()
    .mockResolvedValue({ inserted: 0, skipped: false }),
}));

vi.mock("@/lib/clubs/refresh-clubs", () => ({
  refreshClubsForSync: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/rankings/refresh-rankings", () => ({
  refreshRankingsForSync: vi.fn().mockResolvedValue(undefined),
}));

import { db } from "@/lib/db";
import {
  parseFideXmlStreamFromDisk,
  sniffFideValidityPeriod,
} from "../fide-parser";
import { withRatingListSyncLock } from "../sync-lock";
import { captureRatingHistory } from "../capture-rating-history";
import { capturePercentileSnapshots } from "../capture-percentile-snapshots";
import { syncFideRatingList } from "../fide-sync";

/* eslint-disable @typescript-eslint/no-explicit-any */
const mockFindFirst = db.ratingList.findFirst as any;
const mockCreate = db.ratingList.create as any;
const mockUpdate = db.ratingList.update as any;
const mockDeleteMany = db.ratingList.deleteMany as any;
/* eslint-enable @typescript-eslint/no-explicit-any */
const mockSniff = vi.mocked(sniffFideValidityPeriod);
const mockStream = vi.mocked(parseFideXmlStreamFromDisk);
const mockLock = vi.mocked(withRatingListSyncLock);
const mockHistory = vi.mocked(captureRatingHistory);
const mockPercentiles = vi.mocked(capturePercentileSnapshots);

const entry: ParsedRatingEntry = {
  name: "Test,Player",
  title: null,
  rating: 2000,
  fideId: "1000001",
  nationalId: null,
  birthDate: "1990",
  federation: "GER",
  sex: "M",
  club: null,
  kFactor: 20,
  inactive: false,
};

function driveStream(entries: ParsedRatingEntry[], validityPeriod: string | null) {
  return async (
    _xmlPath: string,
    onBatch: FideOnBatch,
    _options: FideParseStreamOptions = {},
  ) => {
    await onBatch(entries);
    return { playerCount: entries.length, validityPeriod };
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockLock.mockImplementation(async (_label, _log, fn) => fn() as never);
  mockHistory.mockResolvedValue({ inserted: 0, corrected: 0 });
  mockPercentiles.mockResolvedValue({ inserted: 0, skipped: false });
  mockSniff.mockResolvedValue("2026-06");
  mockFindFirst.mockResolvedValue(null);
  mockCreate.mockResolvedValue({ id: "list-new", playerCount: 0 });
  mockUpdate.mockResolvedValue({ id: "list-new", playerCount: 1 });
  mockDeleteMany.mockResolvedValue({ count: 0 });
  mockStream.mockImplementation(driveStream([entry], "2026-06"));
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
    }),
  );
});

const noLog = () => {};

describe("fide-sync capture wiring", () => {
  test("calls both captures once with the imported list's identity", async () => {
    await syncFideRatingList("FIDE_STANDARD", noLog);

    expect(mockHistory).toHaveBeenCalledTimes(1);
    expect(mockHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        ratingListId: "list-new",
        type: "FIDE_STANDARD",
        validityPeriod: "2026-06",
      }),
    );
    expect(mockPercentiles).toHaveBeenCalledTimes(1);
    expect(mockPercentiles).toHaveBeenCalledWith(
      expect.objectContaining({
        ratingListId: "list-new",
        type: "FIDE_STANDARD",
        validityPeriod: "2026-06",
      }),
    );
  });

  test("order: playerCount update → history → percentiles → per-type deleteMany", async () => {
    await syncFideRatingList("FIDE_RAPID", noLog);

    const orderOf = (m: { mock: { invocationCallOrder: number[] } }) =>
      m.mock.invocationCallOrder[0];
    expect(orderOf(mockUpdate)).toBeLessThan(orderOf(mockHistory));
    expect(orderOf(mockHistory)).toBeLessThan(orderOf(mockPercentiles));
    expect(orderOf(mockPercentiles)).toBeLessThan(orderOf(mockDeleteMany));
  });

  test("a history-capture failure is non-fatal: percentiles + cleanup still run, sync succeeds", async () => {
    mockHistory.mockRejectedValue(new Error("pg down"));

    const result = await syncFideRatingList("FIDE_STANDARD", noLog);

    expect(result).toEqual({
      playerCount: 1,
      validityPeriod: "2026-06",
      skipped: false,
    });
    expect(mockPercentiles).toHaveBeenCalledTimes(1);
    expect(mockDeleteMany).toHaveBeenCalledWith({
      where: { type: "FIDE_STANDARD", id: { not: "list-new" } },
    });
  });

  test("a percentile-capture failure is equally non-fatal", async () => {
    mockPercentiles.mockRejectedValue(new Error("pg down"));

    const result = await syncFideRatingList("FIDE_BLITZ", noLog);

    expect(result.skipped).toBe(false);
    expect(mockDeleteMany).toHaveBeenCalledTimes(1);
  });

  test("a skipped import (period already complete) runs NO capture and NO cleanup", async () => {
    mockFindFirst.mockResolvedValue({
      id: "list-old",
      playerCount: 500,
    });

    const result = await syncFideRatingList("FIDE_STANDARD", noLog);

    expect(result.skipped).toBe(true);
    expect(mockHistory).not.toHaveBeenCalled();
    expect(mockPercentiles).not.toHaveBeenCalled();
    expect(mockDeleteMany).not.toHaveBeenCalled();
  });
});
