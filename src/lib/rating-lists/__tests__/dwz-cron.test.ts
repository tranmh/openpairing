import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    ratingList: {
      findFirst: vi.fn(),
    },
  },
}));

vi.mock("../dwz-sync", () => ({
  syncDwzRatingList: vi.fn(),
}));

import { db } from "@/lib/db";
import { syncDwzRatingList } from "../dwz-sync";

const mockFindFirst = vi.mocked(db.ratingList.findFirst);
const mockSync = vi.mocked(syncDwzRatingList);

beforeEach(() => {
  vi.clearAllMocks();
  mockSync.mockResolvedValue({ playerCount: 100, validityPeriod: "202652", skipped: false });
});

describe("DWZ_SYNC_CRON_PATTERN", () => {
  test("runs DAILY at 03:00 — pinned so the FIDE day-2 04:00 window keeps its clear hour", async () => {
    const { DWZ_SYNC_CRON_PATTERN } = await import("../dwz-cron");
    expect(DWZ_SYNC_CRON_PATTERN).toBe("0 3 * * *");
  });
});

describe("shouldSyncOnStartup", () => {
  test("returns true when no DWZ list exists (empty DB)", async () => {
    mockFindFirst.mockResolvedValue(null);

    const { shouldSyncOnStartup } = await import("../dwz-cron");
    expect(await shouldSyncOnStartup()).toBe(true);
  });

  test("returns true when last import is older than 7 days", async () => {
    const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    mockFindFirst.mockResolvedValue({
      id: "list-1",
      importedAt: eightDaysAgo,
    } as never);

    const { shouldSyncOnStartup } = await import("../dwz-cron");
    expect(await shouldSyncOnStartup()).toBe(true);
  });

  test("returns true when last import is exactly 7 days old", async () => {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    mockFindFirst.mockResolvedValue({
      id: "list-1",
      importedAt: sevenDaysAgo,
    } as never);

    const { shouldSyncOnStartup } = await import("../dwz-cron");
    expect(await shouldSyncOnStartup()).toBe(true);
  });

  test("returns false when last import is 3 days old", async () => {
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    mockFindFirst.mockResolvedValue({
      id: "list-1",
      importedAt: threeDaysAgo,
    } as never);

    const { shouldSyncOnStartup } = await import("../dwz-cron");
    expect(await shouldSyncOnStartup()).toBe(false);
  });

  test("returns false when last import is 1 hour old", async () => {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    mockFindFirst.mockResolvedValue({
      id: "list-1",
      importedAt: oneHourAgo,
    } as never);

    const { shouldSyncOnStartup } = await import("../dwz-cron");
    expect(await shouldSyncOnStartup()).toBe(false);
  });
});
