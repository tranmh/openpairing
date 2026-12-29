import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

describe("email", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    vi.resetModules();
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("logs to console when no SMTP_HOST is configured", { timeout: 15000 }, async () => {
    delete process.env.SMTP_HOST;
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const { sendEmail } = await import("../email");
    await sendEmail({
      to: "test@example.com",
      subject: "Test",
      html: "<p>Hello</p>",
    });

    expect(consoleSpy).toHaveBeenCalled();
    const loggedText = consoleSpy.mock.calls.map((c) => c.join(" ")).join(" ");
    expect(loggedText).toContain("test@example.com");
    expect(loggedText).toContain("Test");
    consoleSpy.mockRestore();
  });

  it("does not throw when SMTP is not configured", async () => {
    delete process.env.SMTP_HOST;
    vi.spyOn(console, "log").mockImplementation(() => {});

    const { sendEmail } = await import("../email");
    await expect(
      sendEmail({
        to: "test@example.com",
        subject: "Test",
        html: "<p>Hello</p>",
      })
    ).resolves.not.toThrow();
  });

  it("uses default FROM address when EMAIL_FROM is not set", async () => {
    delete process.env.SMTP_HOST;
    delete process.env.EMAIL_FROM;

    const { sendEmail } = await import("../email");
    // Just verifying it doesn't crash
    await sendEmail({
      to: "test@example.com",
      subject: "Test",
      html: "<p>Hello</p>",
    });
  });

  describe("dev mode link extraction", () => {
    it("extracts and logs links ONLY when EMAIL_DEV_LOG_LINKS=1 (security: bearer-token in href)", async () => {
      delete process.env.SMTP_HOST;
      process.env.EMAIL_DEV_LOG_LINKS = "1";
      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      const { sendEmail } = await import("../email");
      const html = `
        <div>
          <a href="http://localhost:3000/api/public/tournaments/abc/portal/verify?token=secret123">Verify</a>
        </div>
      `;

      await sendEmail({ to: "player@example.com", subject: "Magic Link", html });

      const linkLog = consoleSpy.mock.calls.find(
        (call) => typeof call[0] === "string" && call[0].includes("[Email] Links:")
      );
      expect(linkLog).toBeDefined();
      expect(linkLog![0]).toContain(
        "http://localhost:3000/api/public/tournaments/abc/portal/verify?token=secret123"
      );
      consoleSpy.mockRestore();
      delete process.env.EMAIL_DEV_LOG_LINKS;
    });

    it("does NOT log links by default (the env opt-in must be set)", async () => {
      delete process.env.SMTP_HOST;
      delete process.env.EMAIL_DEV_LOG_LINKS;
      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      const { sendEmail } = await import("../email");
      await sendEmail({
        to: "u@e.com",
        subject: "Sign in",
        html: '<a href="http://app.example/verify?token=BEARER">Sign in</a>',
      });

      const all = consoleSpy.mock.calls.map((c) => c.join(" ")).join("\n");
      expect(all).not.toContain("BEARER");
      expect(all).not.toContain("[Email] Links:");
      consoleSpy.mockRestore();
    });

    it("logs multiple links when EMAIL_DEV_LOG_LINKS=1", async () => {
      delete process.env.SMTP_HOST;
      process.env.EMAIL_DEV_LOG_LINKS = "1";
      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      const { sendEmail } = await import("../email");
      const html = '<a href="http://link1.com">One</a><a href="http://link2.com">Two</a>';

      await sendEmail({ to: "a@b.com", subject: "Multi", html });

      const linkLog = consoleSpy.mock.calls.find(
        (call) => typeof call[0] === "string" && call[0].includes("[Email] Links:")
      );
      expect(linkLog![0]).toContain("http://link1.com");
      expect(linkLog![0]).toContain("http://link2.com");
      consoleSpy.mockRestore();
      delete process.env.EMAIL_DEV_LOG_LINKS;
    });

    it("does not log links line when HTML has no href attributes", async () => {
      delete process.env.SMTP_HOST;
      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      const { sendEmail } = await import("../email");
      await sendEmail({
        to: "a@b.com",
        subject: "No links",
        html: "<p>plain text only</p>",
      });

      const linkLog = consoleSpy.mock.calls.find(
        (call) => typeof call[0] === "string" && call[0].includes("[Email] Links:")
      );
      expect(linkLog).toBeUndefined();
      consoleSpy.mockRestore();
    });
  });

  // The caller must know whether the mail left: a mail that is recorded as
  // sent (ReminderSent) must have been accepted by the transport.
  describe("the outcome", () => {
    it("ok: true when the transport accepts the mail", async () => {
      process.env.SMTP_HOST = "smtp.test";
      vi.doMock("nodemailer", () => ({
        default: { createTransport: () => ({ sendMail: vi.fn(async () => ({ response: "250 OK" })) }) },
      }));
      vi.spyOn(console, "log").mockImplementation(() => {});
      const { sendEmail } = await import("../email");
      expect(await sendEmail({ to: "a@x.de", subject: "S", html: "<p/>" })).toEqual({ ok: true });
      vi.doUnmock("nodemailer");
    });

    it("ok: false when the transport fails (still no throw)", async () => {
      process.env.SMTP_HOST = "smtp.test";
      vi.doMock("nodemailer", () => ({
        default: { createTransport: () => ({ sendMail: vi.fn(async () => { throw new Error("smtp down"); }) }) },
      }));
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { sendEmail } = await import("../email");
      expect(await sendEmail({ to: "a@x.de", subject: "S", html: "<p/>" })).toEqual({ ok: false });
      vi.doUnmock("nodemailer");
    });

    it("ok: true in console mode (no SMTP configured)", async () => {
      delete process.env.SMTP_HOST;
      vi.spyOn(console, "log").mockImplementation(() => {});
      const { sendEmail } = await import("../email");
      expect(await sendEmail({ to: "a@x.de", subject: "S", html: "<p/>" })).toEqual({ ok: true });
    });
  });
});
