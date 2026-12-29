import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * syncDwzRatingList is a thin orchestrator since the legacy CSV path was
 * removed (the Wertungsportal REST interface is the only DWZ source):
 * lock → syncDwzViaRest → post-import refreshes. The import pipeline itself
 * (skip/resume/force, batching, captures, old-list swap) is exercised in
 * dwz-zip-import.test.ts; the REST download in dwz-rest-sync.test.ts.
 */

vi.mock("../sync-lock", () => ({
  withRatingListSyncLock: vi.fn(),
}));

vi.mock("../dwz-rest-sync", () => ({
  syncDwzViaRest: vi.fn(),
}));

// The post-import club refresh is exercised in refresh-clubs.test.ts; here we
// only assert that a successful (non-skipped) import triggers it.
vi.mock("@/lib/clubs/refresh-clubs", () => ({
  refreshClubsForSync: vi.fn().mockResolvedValue(undefined),
}));

// Same for the ranking-directory refresh (the rebuild itself is exercised in
// refresh-rankings.integration.test.ts).
vi.mock("@/lib/rankings/refresh-rankings", () => ({
  refreshRankingsForSync: vi.fn().mockResolvedValue(undefined),
}));

import { withRatingListSyncLock } from "../sync-lock";
import { syncDwzViaRest } from "../dwz-rest-sync";
import { refreshClubsForSync } from "@/lib/clubs/refresh-clubs";
import { refreshRankingsForSync } from "@/lib/rankings/refresh-rankings";
import { syncDwzRatingList } from "../dwz-sync";

const mockLock = vi.mocked(withRatingListSyncLock);
const mockSyncViaRest = vi.mocked(syncDwzViaRest);
const mockRefreshClubs = vi.mocked(refreshClubsForSync);
const mockRefreshRankings = vi.mocked(refreshRankingsForSync);

beforeEach(() => {
  vi.clearAllMocks();
  // The lock helper must always grant the lock in these unit tests — lock
  // semantics are exercised in sync-lock.test.ts. The lock returns fn()'s
  // result directly (FIFO-queue semantics — never silently skips).
  mockLock.mockImplementation(async (_label, _log, fn) => fn() as never);
});

describe("syncDwzRatingList", () => {
  test("runs the REST sync under the rating-list sync lock", async () => {
    mockSyncViaRest.mockResolvedValue({
      playerCount: 42,
      validityPeriod: "202630",
      skipped: false,
    });

    const result = await syncDwzRatingList();

    expect(result).toEqual({
      playerCount: 42,
      validityPeriod: "202630",
      skipped: false,
    });
    expect(mockLock).toHaveBeenCalledTimes(1);
    expect(mockLock.mock.calls[0][0]).toBe("DWZ Sync");
    expect(mockSyncViaRest).toHaveBeenCalledTimes(1);
  });

  test("threads the force flag and the logger through to the REST source", async () => {
    mockSyncViaRest.mockResolvedValue({
      playerCount: 1,
      validityPeriod: null,
      skipped: false,
    });
    const log = vi.fn();

    await syncDwzRatingList(log, true);

    expect(mockSyncViaRest).toHaveBeenCalledWith(log, true);
  });

  test("a REST failure propagates and skips both refreshes", async () => {
    mockSyncViaRest.mockRejectedValue(new Error("portal down"));

    await expect(syncDwzRatingList()).rejects.toThrow("portal down");
    expect(mockRefreshClubs).not.toHaveBeenCalled();
    expect(mockRefreshRankings).not.toHaveBeenCalled();
  });

  test("rebuilds clubs then rankings after a successful import (in that order)", async () => {
    mockSyncViaRest.mockResolvedValue({
      playerCount: 42,
      validityPeriod: "202630",
      skipped: false,
    });

    await syncDwzRatingList();

    expect(mockRefreshClubs).toHaveBeenCalledTimes(1);
    expect(mockRefreshRankings).toHaveBeenCalledTimes(1);
    // Rankings join the fresh Club rows for region data → clubs run first.
    expect(mockRefreshClubs.mock.invocationCallOrder[0]).toBeLessThan(
      mockRefreshRankings.mock.invocationCallOrder[0],
    );
  });

  test("does NOT rebuild clubs or rankings when the import is skipped (unchanged data)", async () => {
    mockSyncViaRest.mockResolvedValue({
      playerCount: 100,
      validityPeriod: "202630",
      skipped: true,
    });

    const result = await syncDwzRatingList();

    expect(result.skipped).toBe(true);
    expect(mockRefreshClubs).not.toHaveBeenCalled();
    expect(mockRefreshRankings).not.toHaveBeenCalled();
  });

  test("refreshes run INSIDE the sync lock (refreshClubs' contract)", async () => {
    // Re-implement the lock to mark the window in which fn() runs, so we can
    // assert the refreshes happen within it.
    let inLock = false;
    let clubsRanInLock = false;
    mockLock.mockImplementation(async (_label, _log, fn) => {
      inLock = true;
      try {
        return (await fn()) as never;
      } finally {
        inLock = false;
      }
    });
    mockSyncViaRest.mockResolvedValue({
      playerCount: 1,
      validityPeriod: "202630",
      skipped: false,
    });
    mockRefreshClubs.mockImplementation(async () => {
      clubsRanInLock = inLock;
    });

    await syncDwzRatingList();

    expect(clubsRanInLock).toBe(true);
  });
});
