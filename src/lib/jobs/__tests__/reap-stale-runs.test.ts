import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const updateMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: { jobRun: { updateMany: (...args: unknown[]) => updateMany(...args) } },
}));

import {
  reapStaleRunningJobs,
  STALE_RUNNING_THRESHOLD_MS,
} from "../reap-stale-runs";

beforeEach(() => {
  updateMany.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("reapStaleRunningJobs", () => {
  it("marks RUNNING rows older than the threshold as FAILED with an explanation", async () => {
    updateMany.mockResolvedValue({ count: 1 });
    const now = new Date("2026-08-02T12:00:00Z");

    const count = await reapStaleRunningJobs(now);

    expect(count).toBe(1);
    expect(updateMany).toHaveBeenCalledTimes(1);
    const arg = updateMany.mock.calls[0][0] as {
      where: { status: string; startedAt: { lt: Date } };
      data: { status: string; finishedAt: Date; error: string };
    };
    expect(arg.where.status).toBe("RUNNING");
    expect(arg.where.startedAt.lt.getTime()).toBe(
      now.getTime() - STALE_RUNNING_THRESHOLD_MS,
    );
    expect(arg.data.status).toBe("FAILED");
    expect(arg.data.finishedAt).toBe(now);
    expect(arg.data.error).toMatch(/still RUNNING|restart|crash/i);
  });

  it("uses a 6-hour threshold so genuinely in-flight runs are never reaped", () => {
    expect(STALE_RUNNING_THRESHOLD_MS).toBe(6 * 60 * 60 * 1000);
  });

  it("returns 0 and stays quiet when nothing is stale", async () => {
    updateMany.mockResolvedValue({ count: 0 });
    const count = await reapStaleRunningJobs(new Date("2026-08-02T12:00:00Z"));
    expect(count).toBe(0);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("warns with the reaped count when rows were flipped", async () => {
    updateMany.mockResolvedValue({ count: 3 });
    await reapStaleRunningJobs(new Date("2026-08-02T12:00:00Z"));
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("3"),
    );
  });
});
