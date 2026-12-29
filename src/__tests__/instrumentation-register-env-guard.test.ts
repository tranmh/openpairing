import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * `register()`'s startup env-var guard (src/instrumentation.ts lines ~4-7):
 *   const missing = validateEnv();
 *   if (missing.length > 0 && process.env.NODE_ENV === "production") {
 *     throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
 *   }
 * had ZERO coverage — `instrumentation-edge-safety.test.ts` only proves the
 * Edge-runtime short-circuit, and `instrumentation-request-error-filter.test.ts`
 * only covers `onRequestError`. This closes the gap: the guard must hard-crash
 * boot in production when required config is missing (fail loud, not silently
 * run half-configured), but must NOT crash dev/test boots with the same gap
 * (local dev commonly runs without every var set).
 *
 * Determinism note: register() past the guard fires ~15 fire-and-forget
 * startup imports and registers process.on handlers. An earlier version drove
 * this with per-test vi.doMock + vi.resetModules, which flaked under full-suite
 * CPU load (mock-registry/import ordering race → register() occasionally
 * skipped bootstrapAdmin). This version hoists every dependency mock via
 * vi.mock (applied before any import, immune to resetModules timing) and
 * varies only validateEnv's return + the env vars per test — fully
 * deterministic in the isolated per-file process.
 */
// @types/node types process.env.NODE_ENV as a read-only literal; these tests
// deliberately mutate it, so write through a widened view (same pattern as
// secret-fallback.test.ts).
const env = process.env as Record<string, string | undefined>;

const { bootstrapAdmin, validateEnv } = vi.hoisted(() => ({
  bootstrapAdmin: vi.fn(async () => {}),
  validateEnv: vi.fn<() => string[]>(() => []),
}));

vi.mock("@/lib/env-validation", () => ({ validateEnv }));
vi.mock("@/lib/bootstrap-admin", () => ({ bootstrapAdmin }));
vi.mock("@/lib/jobs/reap-stale-runs", () => ({
  reapStaleRunningJobs: vi.fn(async () => 0),
}));
// Sync-cron config: force both off so register() never imports the real cron
// modules (which would touch a DB client).
vi.mock("@/lib/rating-lists/dwz-cron-config", () => ({
  isDwzSyncEnabled: () => false,
}));
vi.mock("@/lib/rating-lists/fide-cron-config", () => ({
  isFideSyncEnabled: () => false,
}));
// No-op every startup module register() reaches past the guard.
vi.mock("@/lib/clubs/club-refresh-startup", () => ({
  clubRefreshCatchupIfNeeded: vi.fn(async () => {}),
}));
vi.mock("@/lib/rankings/ranking-refresh-startup", () => ({
  rankingRefreshCatchupIfNeeded: vi.fn(async () => {}),
}));
vi.mock("@/lib/rankings/percentile-startup", () => ({
  percentileBackfillCatchupIfNeeded: vi.fn(async () => {}),
}));
vi.mock("@/lib/backup-purge-cron", () => ({ startBackupPurgeCron: vi.fn() }));
vi.mock("@/lib/notify/backup-watchdog-cron", () => ({
  startBackupWatchdogCron: vi.fn(),
}));
vi.mock("@/lib/notify/daily-summary-cron", () => ({
  startDailySummaryCron: vi.fn(),
}));
vi.mock("@/lib/jobs/tournament-reminders", () => ({
  startTournamentRemindersCron: vi.fn(),
}));
vi.mock("@/lib/jobs/profile-erasure-cron", () => ({
  startProfileErasureCron: vi.fn(),
}));
vi.mock("@/lib/broadcast/poller", () => ({ startBroadcastPoller: vi.fn() }));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn() }));
vi.mock("@/lib/notify/response-stream-errors", () => ({
  isBenignResponseStreamError: vi.fn(() => false),
}));

// Static import is safe: all deps above are hoisted mocks, so register() binds
// to them regardless of scheduling.
import { register } from "@/instrumentation";

describe("instrumentation register() env-var guard", () => {
  const originalRuntime = process.env.NEXT_RUNTIME;
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    bootstrapAdmin.mockClear();
    validateEnv.mockReset();
    process.env.NEXT_RUNTIME = "nodejs";
  });

  afterEach(() => {
    if (originalRuntime === undefined) delete process.env.NEXT_RUNTIME;
    else process.env.NEXT_RUNTIME = originalRuntime;
    if (originalNodeEnv === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = originalNodeEnv;
  });

  test("throws (crashes boot) when required vars are missing in production", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    env.NODE_ENV = "production";
    validateEnv.mockReturnValue(["DATABASE_URL", "AUTH_SECRET"]);

    await expect(register()).rejects.toThrow(
      "Missing required environment variables: DATABASE_URL, AUTH_SECRET",
    );
    // The throw must happen BEFORE any further startup work runs.
    expect(bootstrapAdmin).not.toHaveBeenCalled();
  });

  test("does NOT throw when required vars are missing outside production (e.g. test/dev)", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    env.NODE_ENV = "test";
    validateEnv.mockReturnValue(["DATABASE_URL"]);

    await expect(register()).resolves.toBeUndefined();
    // Boot proceeds past the guard.
    expect(bootstrapAdmin).toHaveBeenCalledOnce();
  });

  test("does NOT throw in production when no required vars are missing", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    env.NODE_ENV = "production";
    validateEnv.mockReturnValue([]);

    await expect(register()).resolves.toBeUndefined();
    expect(bootstrapAdmin).toHaveBeenCalledOnce();
  });

  test("short-circuits entirely outside the Node.js runtime", async () => {
    process.env.NEXT_RUNTIME = "edge";
    env.NODE_ENV = "production";
    validateEnv.mockReturnValue(["DATABASE_URL"]);

    // Neither throws nor runs startup work when not on the Node runtime.
    await expect(register()).resolves.toBeUndefined();
    expect(bootstrapAdmin).not.toHaveBeenCalled();
    expect(validateEnv).not.toHaveBeenCalled();
  });
});
