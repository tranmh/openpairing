import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import JSZip from "jszip";
import type {
  FideOnBatch,
  FideParseStreamOptions,
  ParsedRatingEntry,
} from "../fide-parser";

/**
 * Pre-fetched-file source for the FIDE sync (`{ kind: "file", path }`).
 *
 * Motivation: ratings.fide.com blocks the production server's IP since
 * 2026-07, so the zip is downloaded on an un-blocked machine and pushed into
 * prod. The import must then run the FULL pipeline (lock, validity sniff,
 * disk-streamed batches, captures, refreshes) off local bytes and must never
 * touch the network — and must never leave a ~45 MB zip behind in /tmp, on
 * ANY exit path (success, skip, lock failure, parse failure).
 *
 * Mock preamble mirrors fide-sync.test.ts; additionally download-with-retry is
 * mocked to THROW so any accidental fall-through to the download path fails
 * the test loudly instead of hitting the network.
 */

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

vi.mock("../bulk-insert", () => ({
  bulkInsertRatingEntries: vi.fn().mockResolvedValue(undefined),
}));

// A file source must NEVER download. Any call is a bug, so make it explode.
vi.mock("../download-with-retry", () => ({
  downloadWithRetry: vi.fn(async () => {
    throw new Error("downloadWithRetry must not be called for a file source");
  }),
}));

vi.mock("@/lib/clubs/refresh-clubs", () => ({
  refreshClubsForSync: vi.fn().mockResolvedValue(undefined),
}));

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
import { downloadWithRetry } from "../download-with-retry";
import { refreshClubsForSync } from "@/lib/clubs/refresh-clubs";
import { refreshRankingsForSync } from "@/lib/rankings/refresh-rankings";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockFindFirst = db.ratingList.findFirst as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockCreate = db.ratingList.create as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockUpdate = db.ratingList.update as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockDeleteMany = db.ratingList.deleteMany as any;
const mockBulkInsert = vi.mocked(bulkInsertRatingEntries);
const mockSniff = vi.mocked(sniffFideValidityPeriod);
const mockExtract = vi.mocked(extractFideXmlToDisk);
const mockStream = vi.mocked(parseFideXmlStreamFromDisk);
const mockLock = vi.mocked(withRatingListSyncLock);
const mockDownload = vi.mocked(downloadWithRetry);
const mockRefreshClubs = vi.mocked(refreshClubsForSync);
const mockRefreshRankings = vi.mocked(refreshRankingsForSync);

const CRAFTED_TINY = join(
  __dirname,
  "fixtures",
  "crafted",
  "fide-tiny-5-players.xml",
);

let workDir: string;

/** Real zip on disk, built from the crafted 5-player XML (no network). */
async function writeSourceZip(name = "fide-upload.zip"): Promise<string> {
  const zip = new JSZip();
  zip.file("standard_rating_list.xml", readFileSync(CRAFTED_TINY));
  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
  });
  const path = join(workDir, name);
  await writeFile(path, buffer);
  return path;
}

const makeEntry = (i: number): ParsedRatingEntry => ({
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
  inactive: false,
});

function driveStream(
  entries: ParsedRatingEntry[],
  validityPeriod: string | null,
) {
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

/** Wire up mocks for a clean create-and-import run. */
function driveSuccessfulImport(type: string, id = `${type}-row`) {
  mockSniff.mockResolvedValue("2026-05");
  mockFindFirst.mockResolvedValue(null);
  mockCreate.mockResolvedValue({
    id,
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

beforeEach(() => {
  vi.clearAllMocks();
  workDir = mkdtempSync(join(tmpdir(), "fide-file-source-"));
  mockLock.mockImplementation(async (_label, _log, fn) => fn() as never);
  mockExtract.mockResolvedValue(undefined as never);
  mockDownload.mockImplementation(async () => {
    throw new Error("downloadWithRetry must not be called for a file source");
  });
  // A stubbed fetch too: a file source must not reach the network by any route.
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("fetch must not be called for a file source");
    }),
  );
});

afterEach(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe("syncFideRatingList — file source", () => {
  test("never downloads and feeds the file's exact bytes to sniff + extract", async () => {
    driveSuccessfulImport("FIDE_BLITZ");
    const path = await writeSourceZip();
    const expected = readFileSync(path);
    const lines: string[] = [];

    const { syncFideRatingList } = await import("../fide-sync");
    const result = await syncFideRatingList(
      "FIDE_BLITZ",
      (line) => lines.push(line),
      false,
      { kind: "file", path },
    );

    expect(result.skipped).toBe(false);
    expect(result.playerCount).toBe(1);
    expect(mockDownload).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();

    // Byte-exact: the pipeline must see the uploaded zip, nothing re-encoded.
    const sniffed = mockSniff.mock.calls[0][0] as Buffer;
    expect(Buffer.from(sniffed).equals(expected)).toBe(true);
    const extracted = mockExtract.mock.calls[0][0] as Buffer;
    expect(Buffer.from(extracted).equals(expected)).toBe(true);

    // The log must make it obvious no FIDE download happened.
    expect(lines.join("\n")).toMatch(/pre-fetched/i);
  });

  test("removes the source file after a successful import", async () => {
    driveSuccessfulImport("FIDE_BLITZ");
    const path = await writeSourceZip();

    const { syncFideRatingList } = await import("../fide-sync");
    await syncFideRatingList("FIDE_BLITZ", undefined, false, {
      kind: "file",
      path,
    });

    expect(existsSync(path)).toBe(false);
  });

  test("removes the source file when the period is already imported (skip path)", async () => {
    mockSniff.mockResolvedValue("2026-05");
    mockFindFirst.mockResolvedValue({
      id: "existing",
      type: "FIDE_BLITZ",
      validityPeriod: "2026-05",
      playerCount: 400000,
      importedAt: new Date(),
    } as never);
    const path = await writeSourceZip();

    const { syncFideRatingList } = await import("../fide-sync");
    const result = await syncFideRatingList("FIDE_BLITZ", undefined, false, {
      kind: "file",
      path,
    });

    expect(result.skipped).toBe(true);
    expect(mockStream).not.toHaveBeenCalled();
    expect(existsSync(path)).toBe(false);
  });

  test("removes the source file when the parse throws, and still propagates the error", async () => {
    mockSniff.mockResolvedValue("2026-05");
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockResolvedValue({
      id: "new-row",
      type: "FIDE_BLITZ",
      validityPeriod: "2026-05",
      playerCount: 0,
      importedAt: new Date(),
    } as never);
    mockStream.mockRejectedValue(new Error("corrupt XML at line 12"));
    const path = await writeSourceZip();

    const { syncFideRatingList } = await import("../fide-sync");
    await expect(
      syncFideRatingList("FIDE_BLITZ", undefined, false, {
        kind: "file",
        path,
      }),
    ).rejects.toThrow(/corrupt XML/);

    expect(existsSync(path)).toBe(false);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("removes the source file when the sync lock itself fails", async () => {
    mockLock.mockRejectedValue(new Error("lock acquisition timed out"));
    const path = await writeSourceZip();

    const { syncFideRatingList } = await import("../fide-sync");
    await expect(
      syncFideRatingList("FIDE_BLITZ", undefined, false, {
        kind: "file",
        path,
      }),
    ).rejects.toThrow(/lock acquisition/);

    expect(existsSync(path)).toBe(false);
  });

  test("cleanup:false keeps the source file (caller owns it)", async () => {
    driveSuccessfulImport("FIDE_BLITZ");
    const path = await writeSourceZip();

    const { syncFideRatingList } = await import("../fide-sync");
    await syncFideRatingList("FIDE_BLITZ", undefined, false, {
      kind: "file",
      path,
      cleanup: false,
    });

    expect(existsSync(path)).toBe(true);
  });

  test("names the path when the file is missing, without invoking any parser", async () => {
    const path = join(workDir, "not-there.zip");

    const { syncFideRatingList } = await import("../fide-sync");
    await expect(
      syncFideRatingList("FIDE_BLITZ", undefined, false, {
        kind: "file",
        path,
      }),
    ).rejects.toThrow(new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));

    expect(mockSniff).not.toHaveBeenCalled();
    expect(mockExtract).not.toHaveBeenCalled();
    expect(mockStream).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("names the path when the file is empty", async () => {
    const path = join(workDir, "empty.zip");
    await writeFile(path, Buffer.alloc(0));

    const { syncFideRatingList } = await import("../fide-sync");
    await expect(
      syncFideRatingList("FIDE_BLITZ", undefined, false, {
        kind: "file",
        path,
      }),
    ).rejects.toThrow(new RegExp(basename(path)));

    expect(mockSniff).not.toHaveBeenCalled();
  });

  test("force=true re-imports the existing row from a file source", async () => {
    mockSniff.mockResolvedValue("2026-05");
    mockFindFirst.mockResolvedValue({
      id: "existing",
      type: "FIDE_BLITZ",
      validityPeriod: "2026-05",
      playerCount: 400000,
      importedAt: new Date(),
    } as never);
    mockStream.mockImplementation(driveStream([makeEntry(1)], "2026-05"));
    mockBulkInsert.mockResolvedValue(undefined);
    mockUpdate.mockResolvedValue({} as never);
    mockDeleteMany.mockResolvedValue({ count: 0 } as never);
    const path = await writeSourceZip();

    const { syncFideRatingList } = await import("../fide-sync");
    const result = await syncFideRatingList("FIDE_BLITZ", undefined, true, {
      kind: "file",
      path,
    });

    expect(result.skipped).toBe(false);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "existing" },
      data: { playerCount: 1 },
    });
    expect(mockDownload).not.toHaveBeenCalled();
    expect(existsSync(path)).toBe(false);
  });

  test("FIDE_STANDARD from a file still refreshes clubs before rankings", async () => {
    driveSuccessfulImport("FIDE_STANDARD");
    const path = await writeSourceZip();

    const { syncFideRatingList } = await import("../fide-sync");
    await syncFideRatingList("FIDE_STANDARD", undefined, false, {
      kind: "file",
      path,
    });

    expect(mockRefreshClubs).toHaveBeenCalledTimes(1);
    expect(mockRefreshRankings).toHaveBeenCalledTimes(1);
    expect(mockRefreshClubs.mock.invocationCallOrder[0]).toBeLessThan(
      mockRefreshRankings.mock.invocationCallOrder[0],
    );
  });

  test("FIDE_RAPID from a file refreshes rankings only", async () => {
    driveSuccessfulImport("FIDE_RAPID");
    const path = await writeSourceZip();

    const { syncFideRatingList } = await import("../fide-sync");
    await syncFideRatingList("FIDE_RAPID", undefined, false, {
      kind: "file",
      path,
    });

    expect(mockRefreshClubs).not.toHaveBeenCalled();
    expect(mockRefreshRankings).toHaveBeenCalledTimes(1);
  });

  test("the 0-entry refusal names the upload origin, not a FIDE URL", async () => {
    mockSniff.mockResolvedValue("2026-05");
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockResolvedValue({
      id: "new-row",
      type: "FIDE_BLITZ",
      validityPeriod: "2026-05",
      playerCount: 0,
      importedAt: new Date(),
    } as never);
    mockStream.mockImplementation(driveStream([], "2026-05"));
    const path = await writeSourceZip("uploaded-blitz.zip");

    const { syncFideRatingList } = await import("../fide-sync");
    let error: Error | undefined;
    try {
      await syncFideRatingList("FIDE_BLITZ", undefined, false, {
        kind: "file",
        path,
      });
    } catch (err) {
      error = err as Error;
    }

    expect(error?.message).toContain("upload:uploaded-blitz.zip");
    expect(error?.message).not.toMatch(/ratings\.fide\.com/);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(existsSync(path)).toBe(false);
  });

  test("the default source is still a download (existing call sites unchanged)", async () => {
    mockDownload.mockResolvedValue(Buffer.from("PKstub"));
    mockSniff.mockResolvedValue("2026-05");
    mockFindFirst.mockResolvedValue({
      id: "existing",
      type: "FIDE_BLITZ",
      validityPeriod: "2026-05",
      playerCount: 42,
      importedAt: new Date(),
    } as never);

    const { syncFideRatingList } = await import("../fide-sync");
    const result = await syncFideRatingList("FIDE_BLITZ");

    expect(result.skipped).toBe(true);
    expect(mockDownload).toHaveBeenCalledTimes(1);
    expect(mockDownload.mock.calls[0][0]).toContain("blitz_rating_list_xml.zip");
  });
});
