import { describe, test, expect } from "vitest";
import { adminAlertEmail, categorySubject, dailySummaryEmail } from "../templates";

describe("adminAlertEmail", () => {
  test("renders category badge, subject, and timestamp", async () => {
    const html = await adminAlertEmail({
      category: "HTTP_5XX",
      subject: "Boom in /api/foo",
    });
    expect(html).toContain("HTTP_5XX");
    expect(html).toContain("Boom in /api/foo");
    expect(html).toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });

  test("escapes HTML in subject and error message", async () => {
    const html = await adminAlertEmail({
      category: "HTTP_5XX",
      subject: '<script>alert("xss")</script>',
      errorMessage: '<img src=x onerror="boom()">',
    });
    expect(html).not.toContain("<script>alert(");
    expect(html).not.toContain('<img src=x onerror=');
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;img src=x onerror=");
  });

  test("escapes HTML inside JSON-stringified context", async () => {
    const html = await adminAlertEmail({
      category: "HTTP_4XX",
      subject: "x",
      context: { route: "<b>evil</b>" },
    });
    expect(html).not.toContain("<b>evil</b>");
    expect(html).toContain("&lt;b&gt;evil&lt;/b&gt;");
  });

  test("includes occurrence count line when count > 1", async () => {
    const html = await adminAlertEmail({
      category: "HTTP_5XX",
      subject: "x",
      occurrenceCount: 7,
    });
    expect(html).toContain("notifications.occurrenceCount");
  });

  test("omits occurrence line when count is 1 or absent", async () => {
    const html1 = await adminAlertEmail({ category: "HTTP_5XX", subject: "x", occurrenceCount: 1 });
    const html2 = await adminAlertEmail({ category: "HTTP_5XX", subject: "x" });
    expect(html1).not.toContain("notifications.occurrenceCount");
    expect(html2).not.toContain("notifications.occurrenceCount");
  });
});

describe("categorySubject", () => {
  test("returns a subject for every category", async () => {
    const cats = [
      "BACKUP_FAILED",
      "BACKUP_MISSING",
      "HTTP_5XX",
      "HTTP_4XX",
      "IMPORT_FAILED",
      "CRON_FAILED",
      "STARTUP_FAILED",
      "UNCAUGHT_EXCEPTION",
    ] as const;
    for (const c of cats) {
      const s = await categorySubject(c);
      expect(s).toMatch(/^\[OpenPairing\] /);
      expect(s.length).toBeGreaterThan(15);
    }
  });

  test("appends a context hint when route is present", async () => {
    const s = await categorySubject("HTTP_5XX", { route: "POST /api/foo" });
    expect(s).toContain("POST /api/foo");
  });
});

describe("dailySummaryEmail", () => {
  test("returns the empty-state markup when no rows", async () => {
    const html = await dailySummaryEmail({ rows: [] });
    expect(html).toContain("notifications.dailySummaryEmptyTitle");
  });

  test("lists each row with category, subject, count, and date", async () => {
    const html = await dailySummaryEmail({
      rows: [
        {
          category: "HTTP_5XX",
          subject: "Boom",
          pendingCount: 12,
          lastSeenAt: new Date("2026-04-25T03:00:00Z"),
        },
      ],
    });
    expect(html).toContain("HTTP_5XX");
    expect(html).toContain("Boom");
    expect(html).toContain("12×");
    expect(html).toContain("2026-04-25T03:00:00.000Z");
  });
});
