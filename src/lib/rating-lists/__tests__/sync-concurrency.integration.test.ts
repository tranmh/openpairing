import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Integration test: prove that DWZ and FIDE syncs serialize against each
 * other through the *real* withRatingListSyncLock — not a per-orchestrator
 * mock. A regression here would mean the OOM safeguard is bypassed (two
 * 80–300 MB imports could overlap on the 1 GB prod container).
 *
 * Strategy: mock parsers + db, but DO NOT mock ../sync-lock. Start DWZ
 * (its parser callback never resolves), then call FIDE concurrently. FIDE
 * must wait until DWZ releases the lock, THEN run its own import — it must
 * NOT silently skip. (Earlier "skip-on-lock" behavior caused FIDE_RAPID and
 * FIDE_BLITZ to never get imported on prod because the boot-time catch-up
 * always raced DWZ and always lost.)
 */

// The cross-process DB lease (sync-lease.ts, called inside the lock) has its
// own integration suite (sync-lease.integration.test.ts); pass-through here,
// like sync-lock.test.ts, so this suite proves the in-process FIFO with a
// mocked db.
vi.mock("../sync-lease", () => ({
  withSyncLease: (
    _label: string,
    _log: (line: string) => void,
    fn: () => Promise<unknown>,
  ) => fn(),
}));

// Everything after the import that reaches past the mocked db: the capture
// steps open their own pg connections and ANALYZE the shared tables of the
// real database (~1 s per sync alone; under the parallel integration run
// they waited behind other files' locks past the 5 s test timeout), and the
// post-sync refreshes (club directory, rankings) loaded their module graphs
// and failed against the mocked db. None of them is what this suite checks;
// they have their own suites. No-ops here, so the suite needs no database,
// as the bulk-insert mock below already intends.
vi.mock("../capture-rating-history", () => ({
  captureRatingHistory: vi.fn().mockResolvedValue(undefined),
  analyzeCaptureSources: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../capture-percentile-snapshots", () => ({
  capturePercentileSnapshots: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../capture-milestone-crossings", () => ({
  captureMilestoneCrossings: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/clubs/refresh-clubs", () => ({
  refreshClubsForSync: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/rankings/refresh-rankings", () => ({
  refreshRankingsForSync: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/db", () => ({
  db: {
    ratingList: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    ratingListEntry: {
      createMany: vi.fn(),
    },
  },
}));

vi.mock("../dwz-parser", () => ({
  parseDwzZipStream: vi.fn(),
  sniffDwzListIdentity: vi.fn(),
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

// bulkInsertRatingEntries opens a real pg.Client; mock it so the lock-
// concurrency test doesn't need a live database.
vi.mock("../bulk-insert", () => ({
  bulkInsertRatingEntries: vi.fn().mockResolvedValue(undefined),
}));

import { db } from "@/lib/db";
import { parseDwzZipStream, sniffDwzListIdentity } from "../dwz-parser";
import {
  extractFideXmlToDisk,
  parseFideXmlStreamFromDisk,
  sniffFideValidityPeriod,
} from "../fide-parser";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockFindFirst = db.ratingList.findFirst as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockCreate = db.ratingList.create as any;
const mockDwzSniff = vi.mocked(sniffDwzListIdentity);
const mockDwzStream = vi.mocked(parseDwzZipStream);
const mockFideSniff = vi.mocked(sniffFideValidityPeriod);
const mockFideExtract = vi.mocked(extractFideXmlToDisk);
const mockFideStream = vi.mocked(parseFideXmlStreamFromDisk);

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  // Re-import sync-lock fresh per test so module-level state can't leak.
  // The disk-extraction step is a no-op for unit tests — the XML never
  // gets read because parseFideXmlStreamFromDisk is mocked too.
  mockFideExtract.mockResolvedValue(undefined as never);
});

describe("DWZ + FIDE syncs serialize via FIFO queue (real lock helper)", () => {
  test("FIDE waits for DWZ to release the lock, then runs its own import", async () => {
    // DWZ pretends to be downloading + streaming. We hold its inner stream
    // pending so the lock stays held while FIDE queues up behind it.
    let releaseDwz!: () => void;
    const dwzBlocker = new Promise<void>((resolve) => {
      releaseDwz = resolve;
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
    });
    vi.stubGlobal("fetch", fetchMock);

    // DWZ mocks: this validity period, this row.
    mockDwzSniff.mockResolvedValue({ validityPeriod: "202517", contentHash: "hash-202517" });
    // FIDE mocks: a different validity period and row. findFirst/create are
    // shared across both syncs, so the implementations branch on type.
    mockFideSniff.mockResolvedValue("2026-05");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockFindFirst.mockImplementation(async (args: any) => {
      // Both syncs query for "is this validity period already imported";
      // for this test, neither is — return null so each creates a fresh row.
      void args;
      return null;
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockCreate.mockImplementation(async (args: any) => ({
      id: `${String(args.data.type).toLowerCase()}-list`,
      type: args.data.type,
      validityPeriod: args.data.validityPeriod,
      playerCount: 0,
      importedAt: new Date(),
    }));
    mockDwzStream.mockImplementation(async (_buf, onBatch) => {
      // Pretend to start streaming, then block until the test releases us.
      // Critically, DWZ is mid-flight while FIDE is queued.
      await dwzBlocker;
      await onBatch([
        {
          name: "Player",
          rating: 1500,
          title: null,
          fideId: null,
          nationalId: "10614-1",
          birthDate: null,
          federation: null,
          sex: null,
          club: null,
          kFactor: null,
          pkz: "1",
          dwzIndex: 1,
          membershipActive: null,
        },
      ]);
      return { playerCount: 1, validityPeriod: "202517" };
    });
    mockFideStream.mockImplementation(async (_xmlPath, onBatch) => {
      await onBatch([
        {
          name: "P",
          rating: 2000,
          title: null,
          fideId: "1",
          nationalId: null,
          birthDate: null,
          federation: null,
          sex: null,
          club: null,
          kFactor: null,
        },
      ]);
      return { playerCount: 1, validityPeriod: "2026-05" };
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db.ratingListEntry.createMany as any).mockResolvedValue({ count: 1 });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db.ratingList.update as any).mockResolvedValue({});
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db.ratingList.deleteMany as any).mockResolvedValue({ count: 0 });

    const { syncDwzRatingList } = await import("../dwz-sync");
    const { syncFideRatingList } = await import("../fide-sync");

    const dwzPromise = syncDwzRatingList(() => {});
    // Yield enough microtasks for syncDwzRatingList to acquire the lock and
    // enter the parser stub. The stream callback is suspended on dwzBlocker.
    await Promise.resolve();
    await Promise.resolve();

    // Kick off FIDE while DWZ is mid-stream. It MUST queue (not skip) and
    // must NOT have hit fetch/sniff/stream yet — those happen after the lock
    // is granted, which is after DWZ releases.
    const fidePromise = syncFideRatingList("FIDE_STANDARD", () => {});
    await Promise.resolve();
    await Promise.resolve();
    expect(mockFideSniff).not.toHaveBeenCalled();
    expect(mockFideStream).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1); // only DWZ called fetch so far

    // Release DWZ; both syncs must now complete with real results.
    releaseDwz();
    const dwzResult = await dwzPromise;
    expect(dwzResult.skipped).toBe(false);
    expect(dwzResult.playerCount).toBe(1);

    const fideResult = await fidePromise;
    expect(fideResult.skipped).toBe(false);
    expect(fideResult.playerCount).toBe(1);
    expect(mockFideSniff).toHaveBeenCalledTimes(1);
    expect(mockFideStream).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2); // DWZ + FIDE both fetched
  });

  test("DWZ waits for FIDE to release the lock, then runs (symmetric case)", async () => {
    let releaseFide!: () => void;
    const fideBlocker = new Promise<void>((resolve) => {
      releaseFide = resolve;
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
    });
    vi.stubGlobal("fetch", fetchMock);

    mockDwzSniff.mockResolvedValue({ validityPeriod: "202517", contentHash: "hash-202517" });
    mockFideSniff.mockResolvedValue("2026-05");
    mockFindFirst.mockResolvedValue(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockCreate.mockImplementation(async (args: any) => ({
      id: `${String(args.data.type).toLowerCase()}-list`,
      type: args.data.type,
      validityPeriod: args.data.validityPeriod,
      playerCount: 0,
      importedAt: new Date(),
    }));
    mockFideStream.mockImplementation(async (_xmlPath, onBatch) => {
      await fideBlocker;
      await onBatch([
        {
          name: "P",
          rating: 2000,
          title: null,
          fideId: "1",
          nationalId: null,
          birthDate: null,
          federation: null,
          sex: null,
          club: null,
          kFactor: null,
        },
      ]);
      return { playerCount: 1, validityPeriod: "2026-05" };
    });
    mockDwzStream.mockImplementation(async (_buf, onBatch) => {
      await onBatch([
        {
          name: "Player",
          rating: 1500,
          title: null,
          fideId: null,
          nationalId: "10614-1",
          birthDate: null,
          federation: null,
          sex: null,
          club: null,
          kFactor: null,
          pkz: "1",
          dwzIndex: 1,
          membershipActive: null,
        },
      ]);
      return { playerCount: 1, validityPeriod: "202517" };
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db.ratingListEntry.createMany as any).mockResolvedValue({ count: 1 });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db.ratingList.update as any).mockResolvedValue({});
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db.ratingList.deleteMany as any).mockResolvedValue({ count: 0 });

    const { syncDwzRatingList } = await import("../dwz-sync");
    const { syncFideRatingList } = await import("../fide-sync");

    const fidePromise = syncFideRatingList("FIDE_STANDARD", () => {});
    await Promise.resolve();
    await Promise.resolve();

    const dwzPromise = syncDwzRatingList(() => {});
    await Promise.resolve();
    await Promise.resolve();

    // DWZ must NOT have started yet — it's queued behind FIDE.
    expect(mockDwzSniff).not.toHaveBeenCalled();
    expect(mockDwzStream).not.toHaveBeenCalled();

    releaseFide();

    const fideResult = await fidePromise;
    expect(fideResult.skipped).toBe(false);
    expect(fideResult.playerCount).toBe(1);

    const dwzResult = await dwzPromise;
    expect(dwzResult.skipped).toBe(false);
    expect(dwzResult.playerCount).toBe(1);
    expect(mockDwzSniff).toHaveBeenCalledTimes(1);
    expect(mockDwzStream).toHaveBeenCalledTimes(1);
  });
});
