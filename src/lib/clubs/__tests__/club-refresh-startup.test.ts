import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    club: { count: vi.fn() },
    ratingListEntry: { findFirst: vi.fn() },
  },
}));

vi.mock("@/lib/jobs/runner", () => ({
  runJob: vi.fn().mockResolvedValue({ id: "job-1" }),
}));

vi.mock("../refresh-clubs", () => ({
  refreshClubs: vi.fn().mockResolvedValue({
    clubCount: 2170,
    emptiedCount: 0,
    totalMembers: 99181,
    geocodedCount: 0,
  }),
}));

// The lock helper just grants the lock in unit tests (semantics covered in
// sync-lock.test.ts). Return fn()'s result directly.
vi.mock("@/lib/rating-lists/sync-lock", () => ({
  withRatingListSyncLock: vi.fn(
    async (_label: string, _log: unknown, fn: () => unknown) => fn(),
  ),
}));

import { db } from "@/lib/db";
import { runJob } from "@/lib/jobs/runner";
import { refreshClubs } from "../refresh-clubs";
import { clubRefreshCatchupIfNeeded } from "../club-refresh-startup";

const clubCount = vi.mocked(db.club.count);
const entryFindFirst = vi.mocked(db.ratingListEntry.findFirst);
const mockRunJob = vi.mocked(runJob);
const mockRefreshClubs = vi.mocked(refreshClubs);

beforeEach(() => {
  vi.clearAllMocks();
  clubCount.mockResolvedValue(0);
  entryFindFirst.mockResolvedValue({ id: "entry-1" } as never);
  mockRunJob.mockResolvedValue({ id: "job-1" });
});

describe("clubRefreshCatchupIfNeeded", () => {
  it("rebuilds clubs when the directory is empty but rating data exists", async () => {
    await clubRefreshCatchupIfNeeded();

    expect(mockRunJob).toHaveBeenCalledTimes(1);
    const opts = mockRunJob.mock.calls[0][0];
    expect(opts.kind).toBe("CLUB_REFRESH");
    expect(opts.trigger).toBe("CRON");

    // The job body actually rebuilds the directory.
    await opts.work(() => {});
    expect(mockRefreshClubs).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the club directory is already populated", async () => {
    clubCount.mockResolvedValue(2170);

    await clubRefreshCatchupIfNeeded();

    expect(mockRunJob).not.toHaveBeenCalled();
  });

  it("does nothing when there is no imported rating-list data yet", async () => {
    entryFindFirst.mockResolvedValue(null);

    await clubRefreshCatchupIfNeeded();

    expect(mockRunJob).not.toHaveBeenCalled();
  });

  it("only counts rating data from fully-imported lists (playerCount > 0)", async () => {
    await clubRefreshCatchupIfNeeded();

    // Guards against treating an in-progress import (playerCount=0 sentinel)
    // as real data and rebuilding against a half-loaded list.
    expect(entryFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { ratingList: { playerCount: { gt: 0 } } },
      }),
    );
  });

  it("never throws if the readiness probe fails", async () => {
    clubCount.mockRejectedValue(new Error("db down"));

    await expect(clubRefreshCatchupIfNeeded()).resolves.toBeUndefined();
    expect(mockRunJob).not.toHaveBeenCalled();
  });
});
