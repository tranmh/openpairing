import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FideOnBatch, FideParseStreamOptions, ParsedRatingEntry } from "../fide-parser";

/**
 * Diagnostic heap logging of the FIDE sync pipeline. The production FIDE
 * Standard sync OOMed at ~210k of ~500k entries with a 1.5 GB V8 heap; without
 * a heap reading per 10k inserted entries the slope of the leak is invisible
 * (V8 aborts before any handler fires).
 *
 * The sync is driven off a file source with the parser stubbed to stream
 * 25,000 entries in batches of 1,000 and `process.memoryUsage` stubbed to a
 * known heap: exactly the 10k and 20k progress lines carry the heap in MB.
 */

vi.mock("@/lib/db", () => ({
  db: {
    ratingList: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async () => ({ id: "rl1", type: "FIDE_STANDARD", validityPeriod: "2026-05" })),
      update: vi.fn(async () => ({})),
      delete: vi.fn(),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    ratingListEntry: { createMany: vi.fn() },
  },
}));
vi.mock("../fide-parser", async () => ({
  ...(await vi.importActual<typeof import("../fide-parser")>("../fide-parser")),
  extractFideXmlToDisk: vi.fn(async () => undefined),
  parseFideXmlStreamFromDisk: vi.fn(),
  sniffFideValidityPeriod: vi.fn(async () => "2026-05"),
}));
vi.mock("../sync-lock", () => ({
  withRatingListSyncLock: vi.fn(async (_label: string, _log: unknown, fn: () => unknown) => fn()),
}));
vi.mock("../bulk-insert", () => ({ bulkInsertRatingEntries: vi.fn(async () => undefined) }));
vi.mock("../download-with-retry", () => ({
  downloadWithRetry: vi.fn(async () => {
    throw new Error("no download for a file source");
  }),
}));
vi.mock("@/lib/clubs/refresh-clubs", () => ({ refreshClubsForSync: vi.fn(async () => undefined) }));
vi.mock("@/lib/rankings/refresh-rankings", () => ({ refreshRankingsForSync: vi.fn(async () => undefined) }));

import { parseFideXmlStreamFromDisk } from "../fide-parser";
import { syncFideRatingList } from "../fide-sync";

const ENTRIES = 25_000;
const HEAP_BYTES = 321 * 1024 * 1024;

const entry = (i: number): ParsedRatingEntry => ({
  name: `Player ${i}`,
  rating: 2000,
  title: null,
  fideId: String(1_000_000 + i),
  nationalId: null,
  birthDate: "1990",
  federation: "GER",
  sex: "M",
  club: null,
  kFactor: 20,
  inactive: false,
});

let workDir: string;

beforeEach(() => {
  vi.clearAllMocks();
  workDir = mkdtempSync(join(tmpdir(), "fide-heap-log-"));
  vi.mocked(parseFideXmlStreamFromDisk).mockImplementation(
    async (_path: string, onBatch: FideOnBatch, options: FideParseStreamOptions = {}) => {
      const size = options.batchSize ?? 1000;
      for (let i = 0; i < ENTRIES; i += size) {
        await onBatch(Array.from({ length: Math.min(size, ENTRIES - i) }, (_, k) => entry(i + k)));
      }
      return { playerCount: ENTRIES, validityPeriod: "2026-05" };
    },
  );
  vi.spyOn(process, "memoryUsage").mockReturnValue({
    rss: 0,
    heapTotal: 0,
    heapUsed: HEAP_BYTES,
    external: 0,
    arrayBuffers: 0,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(workDir, { recursive: true, force: true });
});

describe("fide-sync.ts — heap diagnostic logging", () => {
  test("every 10k inserted entries the progress line carries the heap in MB", async () => {
    const path = join(workDir, "fide.zip");
    writeFileSync(path, "zip bytes");
    const lines: string[] = [];

    const result = await syncFideRatingList("FIDE_STANDARD", (l) => lines.push(l), false, {
      kind: "file",
      path,
    });

    expect(result.skipped).toBe(false);
    expect(lines.filter((l) => l.includes("entries inserted"))).toEqual([
      "[FIDE Sync FIDE_STANDARD] ...10000 entries inserted (heap 321 MB)",
      "[FIDE Sync FIDE_STANDARD] ...20000 entries inserted (heap 321 MB)",
    ]);
    expect(process.memoryUsage).toHaveBeenCalledTimes(2);
  });
});
