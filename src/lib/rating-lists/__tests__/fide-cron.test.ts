import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    ratingList: {
      findFirst: vi.fn(),
    },
  },
}));

vi.mock("../fide-sync", () => ({
  syncFideRatingList: vi.fn(),
}));

import { db } from "@/lib/db";
import { syncFideRatingList } from "../fide-sync";

const mockFindFirst = vi.mocked(db.ratingList.findFirst);
const mockSync = vi.mocked(syncFideRatingList);

beforeEach(() => {
  vi.clearAllMocks();
  mockSync.mockResolvedValue({
    playerCount: 100000,
    validityPeriod: "2026-05",
    skipped: false,
  });
});

describe("shouldFideSyncOnStartup", () => {
  test("returns true when no FIDE_STANDARD list exists (empty DB)", async () => {
    mockFindFirst.mockResolvedValue(null);

    const { shouldFideSyncOnStartup } = await import("../fide-cron");
    expect(await shouldFideSyncOnStartup("FIDE_STANDARD")).toBe(true);
  });

  test("returns true when last import is older than 35 days", async () => {
    const fortyDaysAgo = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    mockFindFirst.mockResolvedValue({
      id: "list-1",
      importedAt: fortyDaysAgo,
    } as never);

    const { shouldFideSyncOnStartup } = await import("../fide-cron");
    expect(await shouldFideSyncOnStartup("FIDE_STANDARD")).toBe(true);
  });

  test("returns true when last import is exactly 35 days old (boundary)", async () => {
    const thirtyFiveDaysAgo = new Date(Date.now() - 35 * 24 * 60 * 60 * 1000);
    mockFindFirst.mockResolvedValue({
      id: "list-1",
      importedAt: thirtyFiveDaysAgo,
    } as never);

    const { shouldFideSyncOnStartup } = await import("../fide-cron");
    expect(await shouldFideSyncOnStartup("FIDE_STANDARD")).toBe(true);
  });

  test("returns false when last import is 10 days old", async () => {
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    mockFindFirst.mockResolvedValue({
      id: "list-1",
      importedAt: tenDaysAgo,
    } as never);

    const { shouldFideSyncOnStartup } = await import("../fide-cron");
    expect(await shouldFideSyncOnStartup("FIDE_STANDARD")).toBe(false);
  });

  test("filters by the specific list type, not just FIDE in general", async () => {
    mockFindFirst.mockResolvedValue(null);

    const { shouldFideSyncOnStartup } = await import("../fide-cron");
    await shouldFideSyncOnStartup("FIDE_RAPID");

    expect(mockFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { type: "FIDE_RAPID" },
      }),
    );
  });
});

describe("parseFideSyncTypes", () => {
  test("defaults to all three FIDE lists when env is unset", async () => {
    const { parseFideSyncTypes } = await import("../fide-cron");
    expect(parseFideSyncTypes(undefined)).toEqual([
      "FIDE_STANDARD",
      "FIDE_RAPID",
      "FIDE_BLITZ",
    ]);
  });

  test("defaults to all three when env is empty string", async () => {
    const { parseFideSyncTypes } = await import("../fide-cron");
    expect(parseFideSyncTypes("")).toEqual([
      "FIDE_STANDARD",
      "FIDE_RAPID",
      "FIDE_BLITZ",
    ]);
  });

  test("defaults to all three when env is whitespace only", async () => {
    const { parseFideSyncTypes } = await import("../fide-cron");
    expect(parseFideSyncTypes("   ")).toEqual([
      "FIDE_STANDARD",
      "FIDE_RAPID",
      "FIDE_BLITZ",
    ]);
  });

  test("explicit STANDARD-only subset still works", async () => {
    const { parseFideSyncTypes } = await import("../fide-cron");
    expect(parseFideSyncTypes("STANDARD")).toEqual(["FIDE_STANDARD"]);
  });

  test("parses comma-separated list", async () => {
    const { parseFideSyncTypes } = await import("../fide-cron");
    expect(parseFideSyncTypes("STANDARD,RAPID")).toEqual([
      "FIDE_STANDARD",
      "FIDE_RAPID",
    ]);
  });

  test("ignores whitespace around tokens", async () => {
    const { parseFideSyncTypes } = await import("../fide-cron");
    expect(parseFideSyncTypes(" STANDARD , RAPID ,BLITZ")).toEqual([
      "FIDE_STANDARD",
      "FIDE_RAPID",
      "FIDE_BLITZ",
    ]);
  });

  test("accepts the full FIDE_<TYPE> form too", async () => {
    const { parseFideSyncTypes } = await import("../fide-cron");
    expect(parseFideSyncTypes("FIDE_STANDARD,FIDE_BLITZ")).toEqual([
      "FIDE_STANDARD",
      "FIDE_BLITZ",
    ]);
  });

  test("throws on unknown values", async () => {
    const { parseFideSyncTypes } = await import("../fide-cron");
    expect(() => parseFideSyncTypes("STANDARD,BOGUS")).toThrow(/BOGUS/);
  });

  test("dedupes repeated entries", async () => {
    const { parseFideSyncTypes } = await import("../fide-cron");
    expect(parseFideSyncTypes("STANDARD,STANDARD,RAPID")).toEqual([
      "FIDE_STANDARD",
      "FIDE_RAPID",
    ]);
  });
});
