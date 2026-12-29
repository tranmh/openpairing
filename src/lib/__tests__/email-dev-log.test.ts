import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  process.env = { ...ORIGINAL_ENV };
  delete process.env.SMTP_HOST;
  delete process.env.EMAIL_DEV_LOG_LINKS;
  vi.resetModules();
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
});

describe("dev-mode email handler does not leak magic-link URLs by default", () => {
  it("does NOT log href links from email HTML when EMAIL_DEV_LOG_LINKS is unset", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { sendEmail } = await import("../email");

    await sendEmail({
      to: "user@example.com",
      subject: "Sign in",
      html: '<a href="https://app.example.com/api/auth/email-link/verify?token=BEARER-TOKEN-VALUE">Sign in</a>',
    });

    const all = consoleSpy.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(all).toContain("user@example.com"); // basic dev breadcrumb is fine
    expect(all).not.toContain("BEARER-TOKEN-VALUE");
    expect(all).not.toContain("verify?token=");
    consoleSpy.mockRestore();
  });

  it("logs links when EMAIL_DEV_LOG_LINKS=1 (explicit opt-in)", async () => {
    process.env.EMAIL_DEV_LOG_LINKS = "1";
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { sendEmail } = await import("../email");

    await sendEmail({
      to: "user@example.com",
      subject: "Sign in",
      html: '<a href="https://app.example.com/login?token=ABC">Sign in</a>',
    });

    const all = consoleSpy.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(all).toContain("token=ABC");
    consoleSpy.mockRestore();
  });
});
