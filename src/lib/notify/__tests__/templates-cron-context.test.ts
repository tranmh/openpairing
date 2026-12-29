import { describe, test, expect, vi, beforeEach } from "vitest";
import { getTranslations } from "next-intl/server";

// Regression: the notify templates are invoked from cron / background jobs
// (daily-summary-cron, backup-purge-cron, fide-cron, dwz-cron, watchdog) and
// from `void notifyAdmin(...)` fire-and-forget. Outside a request scope, the
// positional form of getTranslations calls `headers()` under the hood and
// throws "headers() called outside request scope".
// The explicit `getTranslations({ locale, namespace })` form skips that.
//
// This test pins the call shape: every notify template must use the
// object form with an explicit locale. We spy on the (mocked) next-intl
// import and assert the arg the templates pass.

const mockedGetTranslations = vi.mocked(getTranslations);

beforeEach(() => {
  // vitest.config.ts disables admin notifications suite-wide; this file
  // exercises the enabled path.
  delete process.env.ADMIN_NOTIFICATION_ENABLED;
  mockedGetTranslations.mockClear();
});

describe("notify templates call getTranslations with explicit locale", () => {
  test("dailySummaryEmail passes { locale, namespace }", async () => {
    const { dailySummaryEmail } = await import("../templates");
    await dailySummaryEmail({ rows: [] });
    expect(mockedGetTranslations).toHaveBeenCalled();
    for (const call of mockedGetTranslations.mock.calls) {
      const arg = call[0];
      expect(
        typeof arg === "object" && arg !== null,
        "getTranslations called with positional namespace — would throw in cron context",
      ).toBe(true);
      expect(arg).toMatchObject({ locale: "de", namespace: "notifications" });
    }
  });

  test("adminAlertEmail passes { locale, namespace }", async () => {
    const { adminAlertEmail } = await import("../templates");
    await adminAlertEmail({ category: "HTTP_5XX", subject: "x" });
    for (const call of mockedGetTranslations.mock.calls) {
      expect(call[0]).toMatchObject({ locale: "de", namespace: "notifications" });
    }
  });

  test("categorySubject passes { locale, namespace }", async () => {
    const { categorySubject } = await import("../templates");
    await categorySubject("HTTP_5XX", {});
    for (const call of mockedGetTranslations.mock.calls) {
      expect(call[0]).toMatchObject({ locale: "de", namespace: "notifications" });
    }
  });

  test("newUserEmail passes { locale, namespace }", async () => {
    const { newUserEmail } = await import("../templates");
    await newUserEmail({
      name: "Alice",
      email: "alice@example.com",
      role: "ARBITER",
      totalUsers: 1,
      registeredAt: new Date("2026-04-25T00:00:00Z"),
    });
    for (const call of mockedGetTranslations.mock.calls) {
      expect(call[0]).toMatchObject({ locale: "de", namespace: "notifications" });
    }
  });

  test("notifyUserRegistered passes { locale, namespace }", async () => {
    // Inject a no-op admin recipient resolver so the template renders without
    // trying to send a real email. The exact recipient doesn't matter — we're
    // verifying the getTranslations call shape, not the SMTP path.
    vi.doMock("../admin-recipients", () => ({
      resolveAdminRecipients: async () => [],
    }));
    const { notifyUserRegistered } = await import("../notify-user-registered");
    await notifyUserRegistered({
      name: "Bob",
      email: "bob@example.com",
      role: "PLAYER",
      totalUsers: 2,
    });
    expect(mockedGetTranslations).toHaveBeenCalled();
    for (const call of mockedGetTranslations.mock.calls) {
      expect(call[0]).toMatchObject({ locale: "de", namespace: "notifications" });
    }
    vi.doUnmock("../admin-recipients");
  });
});
