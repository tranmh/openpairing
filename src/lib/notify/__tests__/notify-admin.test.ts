import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(),
}));

vi.mock("../dedup", () => ({
  computeFingerprint: vi.fn((cat: string, key: string) => `fp:${cat}:${key}`),
  shouldSend: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: { user: { findMany: vi.fn() }, appSetting: { findUnique: vi.fn() } },
}));

import { sendEmail } from "@/lib/email";
import { shouldSend } from "../dedup";
import { db } from "@/lib/db";
import { notifyAdmin } from "../notify-admin";
import { resetAppSettingsCache } from "@/lib/app-settings";

const mockSendEmail = vi.mocked(sendEmail);
const mockShouldSend = vi.mocked(shouldSend);
const mockFindMany = vi.mocked(db.user.findMany);

const mockSettingRead = vi.mocked(db.appSetting.findUnique);

beforeEach(() => {
  vi.clearAllMocks();
  resetAppSettingsCache();
  // The runtime setting is read from the (mocked) database here.
  vi.stubEnv("APP_SETTINGS_DATABASE_READS", "on");
  mockSettingRead.mockResolvedValue(null as never);
  delete process.env.ADMIN_NOTIFICATION_ENABLED;
  delete process.env.ADMIN_NOTIFICATION_EMAIL;
  mockShouldSend.mockResolvedValue({ send: true, count: 1 });
  // Default: no SUPER_ADMIN row, no env override → recipient is none.
  // Individual tests override as needed.
  mockFindMany.mockResolvedValue([] as never);
});
afterEach(() => vi.unstubAllEnvs());

describe("notifyAdmin: the runtime setting notify.adminEnabled", () => {
  test("the setting OFF silences alerts although the environment leaves them on", async () => {
    mockSettingRead.mockResolvedValue({ value: "false" } as never);
    await notifyAdmin({ category: "HTTP_5XX", fingerprintKey: "x" });
    expect(mockShouldSend).not.toHaveBeenCalled();
  });

  test("the setting ON alerts although ADMIN_NOTIFICATION_ENABLED=false", async () => {
    process.env.ADMIN_NOTIFICATION_ENABLED = "false";
    mockSettingRead.mockResolvedValue({ value: "true" } as never);
    await notifyAdmin({ category: "HTTP_5XX", fingerprintKey: "x" });
    expect(mockShouldSend).toHaveBeenCalled();
  });

  test("a failing settings read neither throws nor silences: the environment decides", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mockSettingRead.mockRejectedValue(new Error("db down"));
    await expect(
      notifyAdmin({ category: "HTTP_5XX", fingerprintKey: "x", error: new Error("boom") }),
    ).resolves.toBeUndefined();
    expect(mockShouldSend).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("notifyAdmin", () => {
  test("is a no-op when ADMIN_NOTIFICATION_ENABLED=false", async () => {
    process.env.ADMIN_NOTIFICATION_ENABLED = "false";
    await notifyAdmin({
      category: "HTTP_5XX",
      fingerprintKey: "x",
      error: new Error("nope"),
    });
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockShouldSend).not.toHaveBeenCalled();
  });

  test("sends to SUPER_ADMIN emails when ADMIN_NOTIFICATION_EMAIL is unset", async () => {
    mockFindMany.mockResolvedValue([
      { email: "su1@example.com" },
      { email: "su2@example.com" },
    ] as never);
    await notifyAdmin({
      category: "HTTP_5XX",
      fingerprintKey: "fp-key",
      error: new Error("kaboom"),
    });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail.mock.calls[0][0].to).toBe(
      "su1@example.com,su2@example.com",
    );
  });

  test("skips with a console warning when no recipient resolves", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    await notifyAdmin({
      category: "HTTP_5XX",
      fingerprintKey: "fp-key",
      error: new Error("kaboom"),
    });
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledOnce();
    warnSpy.mockRestore();
  });

  test("sends to ADMIN_NOTIFICATION_EMAIL when set (env wins over DB)", async () => {
    process.env.ADMIN_NOTIFICATION_EMAIL = "ops@example.com";
    // DB has SUPER_ADMIN rows but env override should take precedence.
    mockFindMany.mockResolvedValue([{ email: "su@example.com" }] as never);
    await notifyAdmin({
      category: "HTTP_5XX",
      fingerprintKey: "fp-key",
    });
    expect(mockSendEmail.mock.calls[0][0].to).toBe("ops@example.com");
  });

  test("respects shouldSend suppression", async () => {
    mockShouldSend.mockResolvedValue({ send: false, count: 7 });
    await notifyAdmin({
      category: "HTTP_5XX",
      fingerprintKey: "fp-key",
    });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  test("never throws even when sendEmail throws", async () => {
    mockSendEmail.mockRejectedValue(new Error("smtp explosion"));
    await expect(
      notifyAdmin({ category: "HTTP_5XX", fingerprintKey: "x" }),
    ).resolves.toBeUndefined();
  });

  test("never throws when shouldSend throws", async () => {
    mockShouldSend.mockRejectedValue(new Error("db down"));
    await expect(
      notifyAdmin({ category: "HTTP_5XX", fingerprintKey: "x" }),
    ).resolves.toBeUndefined();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  test("uses provided subject override", async () => {
    process.env.ADMIN_NOTIFICATION_EMAIL = "ops@example.com";
    await notifyAdmin({
      category: "HTTP_5XX",
      fingerprintKey: "fp",
      subject: "[OpenPairing] custom subject",
    });
    expect(mockSendEmail.mock.calls[0][0].subject).toBe("[OpenPairing] custom subject");
  });

  test("includes error details in HTML body", async () => {
    process.env.ADMIN_NOTIFICATION_EMAIL = "ops@example.com";
    await notifyAdmin({
      category: "HTTP_5XX",
      fingerprintKey: "fp",
      error: new Error("kaboom-marker"),
    });
    expect(mockSendEmail.mock.calls[0][0].html).toContain("kaboom-marker");
  });
});
