import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const sentMail = vi.fn();
vi.mock("nodemailer", () => ({
  default: {
    createTransport: vi.fn(() => ({
      sendMail: (...args: unknown[]) => sentMail(...args),
    })),
  },
}));

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  process.env = { ...ORIGINAL_ENV, SMTP_HOST: "smtp.example.com" };
  vi.clearAllMocks();
  vi.resetModules();
  sentMail.mockResolvedValue({ response: "ok" });
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
});

describe("sendEmail strips CRLF from header values", () => {
  it("strips \\r\\n from subject (header-injection guard)", async () => {
    const { sendEmail } = await import("../email");
    await sendEmail({
      to: "user@example.com",
      subject: "Win $1000\r\nBcc: phish@evil.com",
      html: "<p>Hello</p>",
    });
    const args = sentMail.mock.calls[0]?.[0] as { subject: string };
    // CRLF removed → MTA sees a single Subject: header, not multiple.
    // The literal text "Bcc:" surviving in the subject body is harmless.
    expect(args.subject).not.toMatch(/[\r\n]/);
  });

  it("strips \\r\\n from `to` recipient", async () => {
    const { sendEmail } = await import("../email");
    await sendEmail({
      to: "user@example.com\r\nBcc: phish@evil.com",
      subject: "ok",
      html: "<p>Hello</p>",
    });
    const args = sentMail.mock.calls[0]?.[0] as { to: string };
    expect(args.to).not.toMatch(/[\r\n]/);
  });

  it("caps subject at 200 chars to bound header bloat", async () => {
    const { sendEmail } = await import("../email");
    const long = "x".repeat(2000);
    await sendEmail({ to: "u@e.com", subject: long, html: "<p>h</p>" });
    const args = sentMail.mock.calls[0]?.[0] as { subject: string };
    expect(args.subject.length).toBeLessThanOrEqual(200);
  });
});
