import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * daily-summary-cron.ts and backup-watchdog-cron.ts each export a
 * `start*Cron()` that wraps a module-level singleton `Cron` from `croner` —
 * the exact pattern src/lib/__tests__/backup-purge-cron.test.ts already pins
 * for the sibling backup-purge cron (GAP-filled in Batch 15). That sibling
 * test covers: pattern + timezone, idempotent singleton start, and a runner
 * failure notifying the admin without throwing. Neither daily-summary-cron.ts
 * nor backup-watchdog-cron.ts had that same scheduling-wiring coverage before
 * this file — daily-summary-cron.test.ts and backup-watchdog-cron.test.ts
 * only exercise the underlying `runDailySummary` / `checkHeartbeat` functions
 * directly, never the `start*Cron()` entry points or the try/catch around
 * the scheduled callback.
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

vi.mock("@/lib/db", () => ({
  db: {
    errorNotification: { findMany: vi.fn(), updateMany: vi.fn(async () => ({ count: 0 })) },
    backupHeartbeat: { findUnique: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));

vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(async () => {}) }));
vi.mock("../notify-admin", () => ({ notifyAdmin: vi.fn(async () => {}) }));
// Only the push-prune cron goes through the job runner; the two crons above do not.
vi.mock("@/lib/jobs/runner", () => ({ runJob: vi.fn(async () => ({ id: "run-1" })) }));

import { db } from "@/lib/db";
import { notifyAdmin } from "../notify-admin";
import { runJob } from "@/lib/jobs/runner";

const mockErrorFindMany = vi.mocked(db.errorNotification.findMany);
const mockHeartbeatFind = vi.mocked(db.backupHeartbeat.findUnique);
const mockNotify = vi.mocked(notifyAdmin);
const mockRunJob = vi.mocked(runJob);

beforeEach(() => {
  // vitest.config.ts disables admin notifications suite-wide; this file
  // exercises the enabled path.
  delete process.env.ADMIN_NOTIFICATION_ENABLED;
  cronInstances.length = 0;
  vi.clearAllMocks();
  vi.resetModules();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("startDailySummaryCron", () => {
  async function start() {
    const { startDailySummaryCron } = await import("../daily-summary-cron");
    startDailySummaryCron();
    return startDailySummaryCron;
  }

  it("schedules daily at 06:30 Europe/Berlin", async () => {
    await start();
    expect(cronInstances).toHaveLength(1);
    expect(cronInstances[0].pattern).toBe("30 6 * * *");
    expect(cronInstances[0].options).toEqual({ timezone: "Europe/Berlin" });
  });

  it("is idempotent — calling start twice registers only one job", async () => {
    const startFn = await start();
    startFn();
    startFn();
    expect(cronInstances).toHaveLength(1);
  });

  it("the scheduled callback runs the digest without throwing on success", async () => {
    mockErrorFindMany.mockResolvedValue([]);
    await start();
    await expect(cronInstances[0].callback()).resolves.toBeUndefined();
  });

  it("a runDailySummary failure is caught, logged, and does NOT notify the admin", async () => {
    // Unlike backup-purge-cron and backup-watchdog-cron, this cron's callback
    // only console.errors on failure — it does not call notifyAdmin. Pinning
    // the current (asymmetric) behavior so a future refactor that adds/drops
    // the notifyAdmin call here is a deliberate, reviewed change.
    mockErrorFindMany.mockRejectedValue(new Error("db down"));
    await start();
    await expect(cronInstances[0].callback()).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });
});

describe("startBackupWatchdogCron", () => {
  async function start() {
    const { startBackupWatchdogCron } = await import("../backup-watchdog-cron");
    startBackupWatchdogCron();
    return startBackupWatchdogCron;
  }

  it("schedules daily at 06:00 Europe/Berlin", async () => {
    await start();
    expect(cronInstances).toHaveLength(1);
    expect(cronInstances[0].pattern).toBe("0 6 * * *");
    expect(cronInstances[0].options).toEqual({ timezone: "Europe/Berlin" });
  });

  it("is idempotent — calling start twice registers only one job", async () => {
    const startFn = await start();
    startFn();
    startFn();
    expect(cronInstances).toHaveLength(1);
  });

  it("the scheduled callback runs checkHeartbeat without throwing when fresh", async () => {
    mockHeartbeatFind.mockResolvedValue({ lastSuccessAt: new Date() } as never);
    await start();
    await expect(cronInstances[0].callback()).resolves.toBeUndefined();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("a checkHeartbeat failure is caught and reported via notifyAdmin(CRON_FAILED), not thrown", async () => {
    const boom = new Error("db down");
    mockHeartbeatFind.mockRejectedValue(boom);
    await start();
    await expect(cronInstances[0].callback()).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify.mock.calls[0][0]).toMatchObject({
      category: "CRON_FAILED",
      fingerprintKey: "backup-watchdog-cron",
      error: boom,
    });
  });
});

describe("startPushPruneCron", () => {
  async function start() {
    const { startPushPruneCron } = await import("@/lib/jobs/push-prune");
    startPushPruneCron();
    return startPushPruneCron;
  }

  it("schedules daily at 04:15 Europe/Berlin", async () => {
    await start();
    expect(cronInstances).toHaveLength(1);
    expect(cronInstances[0].pattern).toBe("15 4 * * *");
    expect(cronInstances[0].options).toEqual({ timezone: "Europe/Berlin" });
  });

  it("is idempotent — calling start twice registers only one job", async () => {
    const startFn = await start();
    startFn();
    startFn();
    expect(cronInstances).toHaveLength(1);
  });

  it("the scheduled callback runs the prune through the job runner as PUSH_PRUNE / CRON", async () => {
    await start();
    await expect(cronInstances[0].callback()).resolves.toBeUndefined();
    expect(mockRunJob).toHaveBeenCalledTimes(1);
    expect(mockRunJob.mock.calls[0][0]).toMatchObject({ kind: "PUSH_PRUNE", trigger: "CRON" });
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("a runner failure is caught and reported via notifyAdmin(CRON_FAILED), not thrown", async () => {
    const boom = new Error("db down");
    mockRunJob.mockRejectedValueOnce(boom);
    await start();
    await expect(cronInstances[0].callback()).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify.mock.calls[0][0]).toMatchObject({
      category: "CRON_FAILED",
      fingerprintKey: "push-prune-cron",
      error: boom,
    });
  });
});
