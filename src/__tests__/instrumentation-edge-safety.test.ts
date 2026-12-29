import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Regression test: src/instrumentation.ts is loaded in BOTH the Node.js and
 * Edge runtimes. Anything reachable from its export bodies in the Edge bundle
 * must not transitively load Node-only modules (e.g. the Prisma client, which
 * uses `node:path` / `node:url`).
 *
 * Each guarded export must short-circuit when `process.env.NEXT_RUNTIME !==
 * "nodejs"`. We verify by mocking the Node-only modules with import-tracking
 * factories and asserting they are never invoked under the Edge runtime.
 */
describe("instrumentation Edge-runtime safety", () => {
  const originalRuntime = process.env.NEXT_RUNTIME;

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    if (originalRuntime === undefined) delete process.env.NEXT_RUNTIME;
    else process.env.NEXT_RUNTIME = originalRuntime;
    vi.resetModules();
    vi.doUnmock("@/lib/notify/notify-admin");
    vi.doUnmock("@/lib/bootstrap-admin");
    vi.doUnmock("@/lib/env-validation");
    vi.doUnmock("@/lib/backup-purge-cron");
    vi.doUnmock("@/lib/notify/backup-watchdog-cron");
    vi.doUnmock("@/lib/notify/daily-summary-cron");
    vi.doUnmock("@/lib/rating-lists/dwz-cron");
  });

  test("onRequestError does not load notify-admin under Edge runtime", async () => {
    process.env.NEXT_RUNTIME = "edge";

    const loaded = { notifyAdmin: false };
    vi.doMock("@/lib/notify/notify-admin", () => {
      loaded.notifyAdmin = true;
      return { notifyAdmin: vi.fn() };
    });

    const { onRequestError } = await import("@/instrumentation");
    await onRequestError(new Error("boom"), { path: "/x", method: "GET" });

    expect(loaded.notifyAdmin).toBe(false);
  });

  test("register does not load Node-only modules under Edge runtime", async () => {
    process.env.NEXT_RUNTIME = "edge";

    const loaded = {
      notifyAdmin: false,
      bootstrapAdmin: false,
      envValidation: false,
      backupPurge: false,
      backupWatchdog: false,
      dailySummary: false,
      dwzCron: false,
    };
    vi.doMock("@/lib/notify/notify-admin", () => {
      loaded.notifyAdmin = true;
      return { notifyAdmin: vi.fn() };
    });
    vi.doMock("@/lib/bootstrap-admin", () => {
      loaded.bootstrapAdmin = true;
      return { bootstrapAdmin: vi.fn() };
    });
    vi.doMock("@/lib/env-validation", () => {
      loaded.envValidation = true;
      return { validateEnv: vi.fn(() => []) };
    });
    vi.doMock("@/lib/backup-purge-cron", () => {
      loaded.backupPurge = true;
      return { startBackupPurgeCron: vi.fn() };
    });
    vi.doMock("@/lib/notify/backup-watchdog-cron", () => {
      loaded.backupWatchdog = true;
      return { startBackupWatchdogCron: vi.fn() };
    });
    vi.doMock("@/lib/notify/daily-summary-cron", () => {
      loaded.dailySummary = true;
      return { startDailySummaryCron: vi.fn() };
    });
    vi.doMock("@/lib/rating-lists/dwz-cron", () => {
      loaded.dwzCron = true;
      return { startDwzSyncCron: vi.fn() };
    });

    const { register } = await import("@/instrumentation");
    await register();

    expect(loaded).toEqual({
      notifyAdmin: false,
      bootstrapAdmin: false,
      envValidation: false,
      backupPurge: false,
      backupWatchdog: false,
      dailySummary: false,
      dwzCron: false,
    });
  });

  test("onRequestError calls notifyAdmin under Node.js runtime", async () => {
    process.env.NEXT_RUNTIME = "nodejs";

    const notifyAdmin = vi.fn();
    vi.doMock("@/lib/notify/notify-admin", () => ({ notifyAdmin }));

    const { onRequestError } = await import("@/instrumentation");
    await onRequestError(new Error("boom"), { path: "/x", method: "GET" });

    expect(notifyAdmin).toHaveBeenCalledOnce();
    expect(notifyAdmin).toHaveBeenCalledWith(
      expect.objectContaining({ category: "HTTP_5XX" }),
    );
  });
});
