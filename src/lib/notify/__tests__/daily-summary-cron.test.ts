import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    errorNotification: {
      findMany: vi.fn(),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    user: {
      findMany: vi.fn(),
    },
    appSetting: { findUnique: vi.fn() },
  },
}));

vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(async () => {}),
}));

import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { runDailySummary } from "../daily-summary-cron";
import { resetAppSettingsCache } from "@/lib/app-settings";

const mockFindMany = vi.mocked(db.errorNotification.findMany);
const mockUpdateMany = vi.mocked(db.errorNotification.updateMany);
const mockUserFindMany = vi.mocked(db.user.findMany);
const mockSendEmail = vi.mocked(sendEmail);

const mockSettingRead = vi.mocked(db.appSetting.findUnique);

beforeEach(() => {
  vi.clearAllMocks();
  resetAppSettingsCache();
  // The runtime setting is read from the (mocked) database here.
  vi.stubEnv("APP_SETTINGS_DATABASE_READS", "on");
  mockSettingRead.mockResolvedValue(null as never);
  delete process.env.ADMIN_NOTIFICATION_ENABLED;
  delete process.env.ADMIN_NOTIFICATION_EMAIL;
  // Default: pretend there is a SUPER_ADMIN row so the digest can flow.
  // Tests that explicitly cover the no-recipient warning unset this.
  mockUserFindMany.mockResolvedValue([{ email: "su@example.com" }] as never);
});
afterEach(() => vi.unstubAllEnvs());

describe("runDailySummary: the runtime setting notify.adminEnabled", () => {
  test("the setting OFF skips the digest although the environment leaves it on", async () => {
    mockSettingRead.mockResolvedValue({ value: "false" } as never);
    await runDailySummary();
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("the setting ON runs the digest although ADMIN_NOTIFICATION_ENABLED=false", async () => {
    process.env.ADMIN_NOTIFICATION_ENABLED = "false";
    mockSettingRead.mockResolvedValue({ value: "true" } as never);
    mockFindMany.mockResolvedValue([]);
    await runDailySummary();
    expect(mockFindMany).toHaveBeenCalledTimes(1);
  });
});

describe("runDailySummary", () => {
  test("is a no-op when ADMIN_NOTIFICATION_ENABLED=false", async () => {
    process.env.ADMIN_NOTIFICATION_ENABLED = "false";
    await runDailySummary();
    expect(mockFindMany).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  test("does not send when there are zero suppressed errors", async () => {
    mockFindMany.mockResolvedValue([]);
    await runDailySummary();
    expect(mockFindMany).toHaveBeenCalledTimes(1);
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  test("only counts rows with pendingCount > 0 and within the last 24h", async () => {
    mockFindMany.mockResolvedValue([]);
    await runDailySummary();
    const where = mockFindMany.mock.calls[0][0]?.where as Record<string, unknown>;
    expect(where.pendingCount).toEqual({ gt: 0 });
    expect(where.lastSeenAt).toMatchObject({ gte: expect.any(Date) });
    const since = (where.lastSeenAt as { gte: Date }).gte;
    const ageMs = Date.now() - since.getTime();
    // window is 24h; allow a little wiggle for test timing
    expect(ageMs).toBeGreaterThan(23.5 * 60 * 60 * 1000);
    expect(ageMs).toBeLessThan(24.5 * 60 * 60 * 1000);
  });

  test("sends a single digest email and resets pendingCount", async () => {
    const rows = [
      {
        category: "HTTP_5XX",
        subject: "Boom in /api/foo",
        pendingCount: 12,
        lastSeenAt: new Date("2026-04-25T03:00:00Z"),
      },
      {
        category: "IMPORT_FAILED",
        subject: "TRF parse error",
        pendingCount: 3,
        lastSeenAt: new Date("2026-04-25T02:00:00Z"),
      },
    ];
    mockFindMany.mockResolvedValue(rows as never);

    await runDailySummary();

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const sent = mockSendEmail.mock.calls[0][0];
    expect(sent.to).toBe("su@example.com");
    expect(sent.subject).toContain("Daily error digest");
    expect(sent.subject).toContain("(2 suppressed)");
    expect(sent.html).toContain("HTTP_5XX");
    expect(sent.html).toContain("Boom in /api/foo");
    expect(sent.html).toContain("12×");

    expect(mockUpdateMany).toHaveBeenCalledTimes(1);
    const update = mockUpdateMany.mock.calls[0][0];
    expect(update.data).toEqual({ pendingCount: 0 });
    expect((update.where as Record<string, unknown>).pendingCount).toEqual({ gt: 0 });
  });

  test("respects ADMIN_NOTIFICATION_EMAIL override for the digest recipient", async () => {
    process.env.ADMIN_NOTIFICATION_EMAIL = "ops@example.com";
    mockFindMany.mockResolvedValue([
      {
        category: "HTTP_5XX",
        subject: "x",
        pendingCount: 1,
        lastSeenAt: new Date(),
      },
    ] as never);
    await runDailySummary();
    expect(mockSendEmail.mock.calls[0][0].to).toBe("ops@example.com");
  });
});
