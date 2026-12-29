import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * backup-purge-cron.ts had ZERO tests (GAP file). Pins: cron pattern +
 * timezone, idempotent start (module-level singleton), the scheduled
 * callback runs the purge through the job runner with kind/trigger, and a
 * runner failure notifies the admin with the stable fingerprint instead of
 * crashing the process.
 *
 * The deep purge logic itself (purgeOldTournamentBackups) lives in
 * src/lib/jobs/ — Tier 4 jobs batch scope; mocked here.
 */

const cronInstances: Array<{
  pattern: string;
  options: Record<string, unknown>;
  callback: () => Promise<void>;
}> = [];

vi.mock("croner", () => ({
  // NB: must be a constructible function (the source does `new Cron(...)`).
  Cron: vi.fn(function (
    pattern: string,
    options: Record<string, unknown>,
    callback: () => Promise<void>,
  ) {
    const instance = { pattern, options, callback };
    cronInstances.push(instance);
    return instance;
  }),
}));

vi.mock("@/lib/jobs/runner", () => ({ runJob: vi.fn() }));
vi.mock("@/lib/jobs/backup-purge", () => ({ purgeOldTournamentBackups: vi.fn() }));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => {}) }));

import { runJob } from "@/lib/jobs/runner";
import { purgeOldTournamentBackups } from "@/lib/jobs/backup-purge";
import { notifyAdmin } from "@/lib/notify/notify-admin";

const mockRunJob = vi.mocked(runJob);
const mockPurge = vi.mocked(purgeOldTournamentBackups);
const mockNotify = vi.mocked(notifyAdmin);

beforeEach(() => {
  cronInstances.length = 0;
  vi.clearAllMocks();
  vi.resetModules();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

async function start() {
  const { startBackupPurgeCron } = await import("../backup-purge-cron");
  startBackupPurgeCron();
  return startBackupPurgeCron;
}

describe("startBackupPurgeCron", () => {
  it("schedules daily at 04:00 Europe/Berlin", async () => {
    await start();
    expect(cronInstances).toHaveLength(1);
    expect(cronInstances[0].pattern).toBe("0 4 * * *");
    expect(cronInstances[0].options).toEqual({ timezone: "Europe/Berlin" });
  });

  it("is idempotent — calling start twice registers only one job", async () => {
    const startFn = await start();
    startFn();
    startFn();
    expect(cronInstances).toHaveLength(1);
  });

  it("the scheduled callback runs the purge through the job runner as CRON-triggered BACKUP_PURGE", async () => {
    mockRunJob.mockImplementation(async (opts) => {
      // Execute the work function the way the real runner would.
      const log = vi.fn();
      await opts.work(log as never);
      return { id: "job-1" };
    });
    mockPurge.mockResolvedValue({ deletedCount: 7 } as never);

    await start();
    await cronInstances[0].callback();

    expect(mockRunJob).toHaveBeenCalledTimes(1);
    expect(mockRunJob.mock.calls[0][0]).toMatchObject({
      kind: "BACKUP_PURGE",
      trigger: "CRON",
    });
    expect(mockPurge).toHaveBeenCalledTimes(1);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("the work function reports deletedCount as job metadata", async () => {
    let workResult: unknown;
    mockRunJob.mockImplementation(async (opts) => {
      workResult = await opts.work(vi.fn() as never);
      return { id: "job-1" };
    });
    mockPurge.mockResolvedValue({ deletedCount: 42 } as never);

    await start();
    await cronInstances[0].callback();

    expect(workResult).toEqual({ metadata: { deletedCount: 42 } });
  });

  it("a runner failure notifies the admin with the stable fingerprint and does not throw", async () => {
    const boom = new Error("db down");
    mockRunJob.mockRejectedValue(boom);

    await start();
    await expect(cronInstances[0].callback()).resolves.toBeUndefined();

    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify.mock.calls[0][0]).toMatchObject({
      category: "CRON_FAILED",
      fingerprintKey: "backup-purge-cron",
      error: boom,
    });
    expect(console.error).toHaveBeenCalled();
  });
});
