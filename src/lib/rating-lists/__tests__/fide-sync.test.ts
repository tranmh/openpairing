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
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    ratingListEntry: {
      createMany: vi.fn(),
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

// bulkInsertRatingEntries opens a real pg.Client; mock it so unit tests
// don't need a live database. The "createMany not called" assertions below
// continue to hold because the orchestrator no longer calls Prisma's
// createMany either.
vi.mock("../bulk-insert", () => ({
  bulkInsertRatingEntries: vi.fn().mockResolvedValue(undefined),
}));

// The post-import club refresh is exercised in refresh-clubs.test.ts; here we
// only assert it's triggered for FIDE Standard (and not Rapid/Blitz).
vi.mock("@/lib/clubs/refresh-clubs", () => ({
  refreshClubsForSync: vi.fn().mockResolvedValue(undefined),
}));

// The ranking directory carries per-type Rapid/Blitz columns, so unlike clubs
// it must refresh after EVERY non-skipped FIDE import (rebuild exercised in
// refresh-rankings.integration.test.ts).
vi.mock("@/lib/rankings/refresh-rankings", () => ({
  refreshRankingsForSync: vi.fn().mockResolvedValue(undefined),
}));

import { db } from "@/lib/db";
import {
  extractFideXmlToDisk,
  parseFideXmlStreamFromDisk,
  sniffFideValidityPeriod,
} from "../fide-parser";
import { withRatingListSyncLock } from "../sync-lock";
import { bulkInsertRatingEntries } from "../bulk-insert";
import { refreshClubsForSync } from "@/lib/clubs/refresh-clubs";
import { refreshRankingsForSync } from "@/lib/rankings/refresh-rankings";
const mockRefreshClubs = vi.mocked(refreshClubsForSync);
const mockRefreshRankings = vi.mocked(refreshRankingsForSync);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockFindFirst = db.ratingList.findFirst as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockCreate = db.ratingList.create as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockUpdate = db.ratingList.update as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockDelete = db.ratingList.delete as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockDeleteMany = db.ratingList.deleteMany as any;
const mockBulkInsert = vi.mocked(bulkInsertRatingEntries);
const mockSniff = vi.mocked(sniffFideValidityPeriod);
const mockExtract = vi.mocked(extractFideXmlToDisk);
const mockStream = vi.mocked(parseFideXmlStreamFromDisk);
const mockLock = vi.mocked(withRatingListSyncLock);

const makeEntry = (i: number, inactive = false): ParsedRatingEntry => ({
  name: `Player ${i}`,
  rating: 2000 + i,
  title: null,
  fideId: String(1000000 + i),
  nationalId: null,
  birthDate: "1990",
  federation: "GER",
  sex: "M",
  club: null,
  kFactor: 20,
  inactive,
});

function driveStream(entries: ParsedRatingEntry[], validityPeriod: string | null) {
  return async (
    _xmlPath: string,
    onBatch: FideOnBatch,
    options: FideParseStreamOptions = {},
  ) => {
    const batchSize = options.batchSize ?? 1000;
    for (let i = 0; i < entries.length; i += batchSize) {
      await onBatch(entries.slice(i, i + batchSize));
    }
    return { playerCount: entries.length, validityPeriod };
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  // The lock helper must always grant the lock in these unit tests — lock
  // semantics are exercised in sync-lock.test.ts. The lock now returns fn()'s
  // result directly (FIFO-queue semantics — never silently skips).
  mockLock.mockImplementation(async (_label, _log, fn) => fn() as never);
  // The disk-extraction step is a no-op for unit tests — the XML never
  // gets read because parseFideXmlStreamFromDisk is mocked too. Real
  // behaviour is covered in fide-parser-disk-stream.test.ts.
  mockExtract.mockResolvedValue(undefined as never);
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
    }),
  );
});

describe("syncFideRatingList", () => {
  test("skips when same validity period already imported (no stream parse)", async () => {
    mockSniff.mockResolvedValue("2026-05");
    mockFindFirst.mockResolvedValue({
      id: "existing",
      type: "FIDE_STANDARD",
      validityPeriod: "2026-05",
      playerCount: 400000,
      importedAt: new Date(),
    } as never);

    const { syncFideRatingList } = await import("../fide-sync");
    const result = await syncFideRatingList("FIDE_STANDARD");

    expect(result.skipped).toBe(true);
    expect(result.validityPeriod).toBe("2026-05");
    expect(result.playerCount).toBe(400000);
    expect(mockStream).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockBulkInsert).not.toHaveBeenCalled();
    expect(mockDeleteMany).not.toHaveBeenCalled();
  });

  test("creates a new row, streams batches, finalizes count, deletes prior rows of SAME type", async () => {
    const callOrder: string[] = [];

    mockSniff.mockResolvedValue("2026-05");
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockImplementation(async (args: { data: { type: string; playerCount: number } }) => {
      callOrder.push(`create(type=${args.data.type},playerCount=${args.data.playerCount})`);
      return {
        id: "new-list",
        type: args.data.type,
        validityPeriod: "2026-05",
        playerCount: args.data.playerCount,
        importedAt: new Date(),
      } as never;
    });
    mockStream.mockImplementation(async (_xmlPath, onBatch) => {
      callOrder.push("insertBatch");
      await onBatch([makeEntry(1), makeEntry(2)]);
      return { playerCount: 2, validityPeriod: "2026-05" };
    });
    mockBulkInsert.mockResolvedValue(undefined);
    mockUpdate.mockImplementation(async (args: { data: { playerCount: number } }) => {
      callOrder.push(`update(playerCount=${args.data.playerCount})`);
      return {} as never;
    });
    mockDeleteMany.mockImplementation(async () => {
      callOrder.push("deleteMany");
      return { count: 0 } as never;
    });

    const { syncFideRatingList } = await import("../fide-sync");
    const result = await syncFideRatingList("FIDE_STANDARD");

    expect(result.skipped).toBe(false);
    expect(result.playerCount).toBe(2);
    expect(callOrder).toEqual([
      "create(type=FIDE_STANDARD,playerCount=0)",
      "insertBatch",
      "update(playerCount=2)",
      "deleteMany",
    ]);
  });

  test("maps parser inactive → membershipActive (false for inactive, true for active)", async () => {
    mockSniff.mockResolvedValue("2026-05");
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockResolvedValue({
      id: "new-list",
      type: "FIDE_STANDARD",
      validityPeriod: "2026-05",
      playerCount: 0,
      importedAt: new Date(),
    } as never);
    mockStream.mockImplementation(
      driveStream([makeEntry(1, false), makeEntry(2, true)], "2026-05"),
    );
    mockBulkInsert.mockResolvedValue(undefined);
    mockUpdate.mockResolvedValue({} as never);
    mockDeleteMany.mockResolvedValue({ count: 0 } as never);

    const { syncFideRatingList } = await import("../fide-sync");
    await syncFideRatingList("FIDE_STANDARD");

    expect(mockBulkInsert).toHaveBeenCalledTimes(1);
    const rows = mockBulkInsert.mock.calls[0][0];
    expect(rows.map((r) => r.membershipActive)).toEqual([true, false]);
  });

  test("resumes a partial prior import (playerCount=0) into the SAME row instead of creating a new one", async () => {
    mockSniff.mockResolvedValue("2026-05");
    mockFindFirst.mockResolvedValue({
      id: "stale",
      type: "FIDE_STANDARD",
      validityPeriod: "2026-05",
      playerCount: 0,
      importedAt: new Date(),
    } as never);
    mockStream.mockImplementation(driveStream([makeEntry(1)], "2026-05"));
    mockBulkInsert.mockResolvedValue(undefined);
    mockUpdate.mockResolvedValue({} as never);
    mockDeleteMany.mockResolvedValue({ count: 0 } as never);

    const { syncFideRatingList } = await import("../fide-sync");
    const result = await syncFideRatingList("FIDE_STANDARD");

    expect(result.skipped).toBe(false);
    expect(result.playerCount).toBe(1);
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "stale" },
      data: { playerCount: 1 },
    });
  });

  test("force=true re-imports same period instead of skipping", async () => {
    mockSniff.mockResolvedValue("2026-05");
    mockFindFirst.mockResolvedValue({
      id: "existing",
      type: "FIDE_STANDARD",
      validityPeriod: "2026-05",
      playerCount: 400000,
      importedAt: new Date(),
    } as never);
    mockStream.mockImplementation(driveStream([makeEntry(1)], "2026-05"));
    mockBulkInsert.mockResolvedValue(undefined);
    mockUpdate.mockResolvedValue({} as never);
    mockDeleteMany.mockResolvedValue({ count: 0 } as never);

    const { syncFideRatingList } = await import("../fide-sync");
    const result = await syncFideRatingList(
      "FIDE_STANDARD",
      undefined,
      true,
    );

    expect(result.skipped).toBe(false);
    expect(result.playerCount).toBe(1);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "existing" },
      data: { playerCount: 1 },
    });
  });

  test("throws and writes nothing when stream yields zero entries", async () => {
    mockSniff.mockResolvedValue("2026-05");
    mockFindFirst.mockResolvedValue(null);
    mockStream.mockImplementation(driveStream([], "2026-05"));
    mockCreate.mockResolvedValue({
      id: "new-list",
      type: "FIDE_STANDARD",
      validityPeriod: "2026-05",
      playerCount: 0,
      importedAt: new Date(),
    } as never);

    const { syncFideRatingList } = await import("../fide-sync");
    await expect(syncFideRatingList("FIDE_STANDARD")).rejects.toThrow(
      /0 entries|empty/i,
    );

    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockDeleteMany).not.toHaveBeenCalled();
  });

  test("per-type isolation: importing FIDE_RAPID does NOT delete FIDE_STANDARD rows", async () => {
    mockSniff.mockResolvedValue("2026-05");
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockResolvedValue({
      id: "rapid-row",
      type: "FIDE_RAPID",
      validityPeriod: "2026-05",
      playerCount: 0,
      importedAt: new Date(),
    } as never);
    mockStream.mockImplementation(driveStream([makeEntry(1)], "2026-05"));
    mockBulkInsert.mockResolvedValue(undefined);
    mockUpdate.mockResolvedValue({} as never);
    mockDeleteMany.mockResolvedValue({ count: 0 } as never);

    const { syncFideRatingList } = await import("../fide-sync");
    await syncFideRatingList("FIDE_RAPID");

    expect(mockDeleteMany).toHaveBeenCalledWith({
      where: { type: "FIDE_RAPID", id: { not: "rapid-row" } },
    });
    // The cleanup query is per-type; FIDE_STANDARD rows are untouched.
    const calls = mockDeleteMany.mock.calls;
    for (const [arg] of calls) {
      expect(arg.where.type).toBe("FIDE_RAPID");
    }
  });

  test("throws when download fails (no parse, no DB write)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 502,
        statusText: "Bad Gateway",
      }),
    );

    const { syncFideRatingList } = await import("../fide-sync");
    await expect(syncFideRatingList("FIDE_STANDARD")).rejects.toThrow(
      /502|Bad Gateway|Download failed/i,
    );
    expect(mockSniff).not.toHaveBeenCalled();
    expect(mockStream).not.toHaveBeenCalled();
  });

  test("sends an identifying User-Agent header to FIDE", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
    });
    vi.stubGlobal("fetch", fetchMock);
    mockSniff.mockResolvedValue("2026-05");
    mockFindFirst.mockResolvedValue({
      id: "existing",
      type: "FIDE_STANDARD",
      validityPeriod: "2026-05",
      playerCount: 42,
      importedAt: new Date(),
    } as never);

    const { syncFideRatingList } = await import("../fide-sync");
    await syncFideRatingList("FIDE_STANDARD");

    const [, init] = fetchMock.mock.calls[0];
    const headers = init.headers as Record<string, string>;
    expect(headers["User-Agent"]).toMatch(/openpairing\.org/);
  });

  test("names a likely IP block after exhausting retries on connection failures", async () => {
    vi.useFakeTimers();
    try {
      // undici's shape for a connect-level failure (the 2026-08 prod incident:
      // FIDE's firewall dropping our SYNs surfaces exactly like this).
      const fetchMock = vi.fn().mockRejectedValue(
        new TypeError("fetch failed", {
          cause: new Error("connect ETIMEDOUT 62.171.184.225:443"),
        }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const { syncFideRatingList } = await import("../fide-sync");
      const promise = syncFideRatingList("FIDE_STANDARD");
      const assertion = expect(promise).rejects.toThrow(
        /may be blocking our IP/,
      );
      await vi.runAllTimersAsync();
      await assertion;

      // Modest retry cap: exactly 3 attempts, then a clear failure.
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(mockSniff).not.toHaveBeenCalled();
      expect(mockStream).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  test("supports per-type FIDE_SYNC_URL_<TYPE> override", async () => {
    process.env.FIDE_SYNC_URL_FIDE_STANDARD = "https://example.test/standard.zip";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
    });
    vi.stubGlobal("fetch", fetchMock);
    mockSniff.mockResolvedValue("2026-05");
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockResolvedValue({
      id: "list",
      type: "FIDE_STANDARD",
      validityPeriod: "2026-05",
      playerCount: 0,
      importedAt: new Date(),
    } as never);
    mockStream.mockImplementation(driveStream([makeEntry(1)], "2026-05"));
    mockBulkInsert.mockResolvedValue(undefined);
    mockUpdate.mockResolvedValue({} as never);
    mockDeleteMany.mockResolvedValue({ count: 0 } as never);

    const { syncFideRatingList } = await import("../fide-sync");
    await syncFideRatingList("FIDE_STANDARD");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://example.test/standard.zip",
      expect.any(Object),
    );

    delete process.env.FIDE_SYNC_URL_FIDE_STANDARD;
  });
});

describe("syncFideRatingList — club directory refresh", () => {
  function driveSuccessfulImport(type: string) {
    mockSniff.mockResolvedValue("2026-05");
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockResolvedValue({
      id: `${type}-row`,
      type,
      validityPeriod: "2026-05",
      playerCount: 0,
      importedAt: new Date(),
    } as never);
    mockStream.mockImplementation(driveStream([makeEntry(1)], "2026-05"));
    mockBulkInsert.mockResolvedValue(undefined);
    mockUpdate.mockResolvedValue({} as never);
    mockDeleteMany.mockResolvedValue({ count: 0 } as never);
  }

  test("rebuilds the club directory after a successful FIDE_STANDARD import", async () => {
    driveSuccessfulImport("FIDE_STANDARD");

    const { syncFideRatingList } = await import("../fide-sync");
    await syncFideRatingList("FIDE_STANDARD");

    expect(mockRefreshClubs).toHaveBeenCalledTimes(1);
    expect(mockRefreshRankings).toHaveBeenCalledTimes(1);
    // Rankings join the fresh Club rows for region data → clubs run first.
    expect(mockRefreshClubs.mock.invocationCallOrder[0]).toBeLessThan(
      mockRefreshRankings.mock.invocationCallOrder[0],
    );
  });

  test("does NOT rebuild clubs after FIDE_RAPID (no contribution to aggregates) — but DOES rebuild rankings", async () => {
    driveSuccessfulImport("FIDE_RAPID");

    const { syncFideRatingList } = await import("../fide-sync");
    await syncFideRatingList("FIDE_RAPID");

    expect(mockRefreshClubs).not.toHaveBeenCalled();
    expect(mockRefreshRankings).toHaveBeenCalledTimes(1);
  });

  test("does NOT rebuild clubs after FIDE_BLITZ — but DOES rebuild rankings", async () => {
    driveSuccessfulImport("FIDE_BLITZ");

    const { syncFideRatingList } = await import("../fide-sync");
    await syncFideRatingList("FIDE_BLITZ");

    expect(mockRefreshClubs).not.toHaveBeenCalled();
    expect(mockRefreshRankings).toHaveBeenCalledTimes(1);
  });

  test("does NOT rebuild clubs when a FIDE_STANDARD import is skipped", async () => {
    mockSniff.mockResolvedValue("2026-05");
    mockFindFirst.mockResolvedValue({
      id: "existing",
      type: "FIDE_STANDARD",
      validityPeriod: "2026-05",
      playerCount: 400000,
      importedAt: new Date(),
    } as never);

    const { syncFideRatingList } = await import("../fide-sync");
    const result = await syncFideRatingList("FIDE_STANDARD");

    expect(result.skipped).toBe(true);
    expect(mockRefreshClubs).not.toHaveBeenCalled();
    expect(mockRefreshRankings).not.toHaveBeenCalled();
  });
});
