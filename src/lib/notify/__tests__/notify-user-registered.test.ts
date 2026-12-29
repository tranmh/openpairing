import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(async () => {}),
}));

vi.mock("@/lib/db", () => ({
  db: { user: { findMany: vi.fn() }, appSetting: { findUnique: vi.fn() } },
}));

import { sendEmail } from "@/lib/email";
import { db } from "@/lib/db";
import { notifyUserRegistered } from "../notify-user-registered";
import { resetAppSettingsCache } from "@/lib/app-settings";

const mockSendEmail = vi.mocked(sendEmail);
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
  // Default: env override pinned so tests don't crash when they exercise
  // unrelated behavior (escape, subject, etc.). Recipient-resolution tests
  // unset this manually.
  process.env.ADMIN_NOTIFICATION_EMAIL = "ops@example.com";
  mockFindMany.mockResolvedValue([] as never);
});
afterEach(() => vi.unstubAllEnvs());

describe("notifyUserRegistered: the runtime setting notify.adminEnabled", () => {
  const input = { name: "N", email: "n@example.com", role: "ARBITER" as const, totalUsers: 3 };

  test("the setting OFF silences the mail although the environment leaves it on", async () => {
    mockSettingRead.mockResolvedValue({ value: "false" } as never);
    await notifyUserRegistered(input);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  test("the setting ON sends although ADMIN_NOTIFICATION_ENABLED=false", async () => {
    process.env.ADMIN_NOTIFICATION_ENABLED = "false";
    mockSettingRead.mockResolvedValue({ value: "true" } as never);
    await notifyUserRegistered(input);
    expect(mockSendEmail).toHaveBeenCalled();
  });
});

describe("notifyUserRegistered", () => {
  test("sends to SUPER_ADMIN emails when ADMIN_NOTIFICATION_EMAIL is unset", async () => {
    delete process.env.ADMIN_NOTIFICATION_EMAIL;
    mockFindMany.mockResolvedValue([{ email: "su@example.com" }] as never);
    await notifyUserRegistered({
      name: "Alice Arbiter",
      email: "alice@example.com",
      role: "ARBITER",
      totalUsers: 12,
    });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail.mock.calls[0][0].to).toBe("su@example.com");
  });

  test("skips with warning when no recipient resolves", async () => {
    delete process.env.ADMIN_NOTIFICATION_EMAIL;
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    await notifyUserRegistered({
      name: "Alice",
      email: "alice@example.com",
      role: "ARBITER",
      totalUsers: 1,
    });
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledOnce();
    warnSpy.mockRestore();
  });

  test("sends to ADMIN_NOTIFICATION_EMAIL when set", async () => {
    process.env.ADMIN_NOTIFICATION_EMAIL = "ops@example.com";
    await notifyUserRegistered({
      name: "Alice",
      email: "alice@example.com",
      role: "ARBITER",
      totalUsers: 1,
    });
    expect(mockSendEmail.mock.calls[0][0].to).toBe("ops@example.com");
  });

  test("is a no-op when ADMIN_NOTIFICATION_ENABLED=false", async () => {
    process.env.ADMIN_NOTIFICATION_ENABLED = "false";
    await notifyUserRegistered({
      name: "Alice",
      email: "alice@example.com",
      role: "PLAYER",
      totalUsers: 1,
    });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  test("ARBITER subject references the newArbiterSubject i18n key", async () => {
    await notifyUserRegistered({
      name: "Anna",
      email: "anna@example.com",
      role: "ARBITER",
      totalUsers: 1,
    });
    const subject = mockSendEmail.mock.calls[0][0].subject;
    expect(subject).toContain("[OpenPairing]");
    expect(subject).toContain("notifications.newArbiterSubject");
  });

  test("PLAYER subject references the newPlayerSubject i18n key (no longer mislabels as arbiter)", async () => {
    await notifyUserRegistered({
      name: "Phil",
      email: "phil@example.com",
      role: "PLAYER",
      totalUsers: 1,
    });
    const subject = mockSendEmail.mock.calls[0][0].subject;
    expect(subject).toContain("[OpenPairing]");
    expect(subject).toContain("notifications.newPlayerSubject");
    expect(subject).not.toContain("newArbiterSubject");
  });

  test("ARBITER body uses ARBITER badge and greeting", async () => {
    await notifyUserRegistered({
      name: "Anna",
      email: "anna@example.com",
      role: "ARBITER",
      totalUsers: 42,
    });
    const html = mockSendEmail.mock.calls[0][0].html;
    expect(html).toContain("NEW ARBITER");
    expect(html).toContain("newArbiterGreeting");
    expect(html).not.toContain("NEW PLAYER");
  });

  test("PLAYER body uses PLAYER badge and greeting", async () => {
    await notifyUserRegistered({
      name: "Phil",
      email: "phil@example.com",
      role: "PLAYER",
      totalUsers: 42,
    });
    const html = mockSendEmail.mock.calls[0][0].html;
    expect(html).toContain("NEW PLAYER");
    expect(html).toContain("newPlayerGreeting");
    expect(html).not.toContain("NEW ARBITER");
  });

  test("HTML body contains the user's name, email, role, and total user count", async () => {
    await notifyUserRegistered({
      name: "Alice",
      email: "alice@example.com",
      role: "ARBITER",
      totalUsers: 42,
    });
    const html = mockSendEmail.mock.calls[0][0].html;
    expect(html).toContain("Alice");
    expect(html).toContain("alice@example.com");
    expect(html).toContain("ARBITER");
    expect(html).toContain("42");
  });

  test("HTML-escapes a name containing a script tag (XSS-safe)", async () => {
    await notifyUserRegistered({
      name: "<script>alert(1)</script>",
      email: "evil@example.com",
      role: "PLAYER",
      totalUsers: 1,
    });
    const html = mockSendEmail.mock.calls[0][0].html;
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });

  test("never throws when sendEmail rejects", async () => {
    mockSendEmail.mockRejectedValueOnce(new Error("smtp explosion"));
    await expect(
      notifyUserRegistered({
        name: "Alice",
        email: "alice@example.com",
        role: "PLAYER",
        totalUsers: 1,
      }),
    ).resolves.toBeUndefined();
  });

  test("uses provided registeredAt date in body when supplied", async () => {
    const when = new Date("2026-05-01T10:00:00.000Z");
    await notifyUserRegistered({
      name: "Alice",
      email: "alice@example.com",
      role: "ARBITER",
      totalUsers: 1,
      registeredAt: when,
    });
    const html = mockSendEmail.mock.calls[0][0].html;
    expect(html).toContain("2026-05-01T10:00:00.000Z");
  });
});
