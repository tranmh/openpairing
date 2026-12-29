import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Pins the nodemailer transport wiring in sendEmail — previously untested:
 * secure flag derivation (implicit TLS only on 465), port parsing/default,
 * auth omitted unless BOTH user and pass are set, EMAIL_FROM default and
 * override, attachments passed through, and the documented never-throws
 * contract on SMTP failure.
 */

const sentMail = vi.fn();
const createTransport = vi.fn((..._args: unknown[]) => ({
  sendMail: (...args: unknown[]) => sentMail(...args),
}));

vi.mock("nodemailer", () => ({
  default: { createTransport: (...args: unknown[]) => createTransport(...args) },
}));

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  process.env = { ...ORIGINAL_ENV, SMTP_HOST: "smtp.example.com" };
  delete process.env.SMTP_PORT;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
  delete process.env.EMAIL_FROM;
  vi.clearAllMocks();
  vi.resetModules();
  sentMail.mockResolvedValue({ response: "250 ok" });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
  vi.restoreAllMocks();
});

async function send(overrides: Partial<Parameters<typeof sentMail>[0]> = {}) {
  const { sendEmail } = await import("../email");
  await sendEmail({ to: "u@e.com", subject: "s", html: "<p>h</p>", ...overrides });
}

describe("transport construction", () => {
  it("defaults to port 587 with secure=false (STARTTLS, not implicit TLS)", async () => {
    await send();
    expect(createTransport).toHaveBeenCalledWith({
      host: "smtp.example.com",
      port: 587,
      secure: false,
      auth: undefined,
    });
  });

  it("uses secure=true exactly for port 465 (implicit TLS)", async () => {
    process.env.SMTP_PORT = "465";
    await send();
    expect(createTransport.mock.calls[0][0]).toMatchObject({ port: 465, secure: true });
  });

  it("any other explicit port stays secure=false", async () => {
    process.env.SMTP_PORT = "2525";
    await send();
    expect(createTransport.mock.calls[0][0]).toMatchObject({ port: 2525, secure: false });
  });

  it("passes auth only when BOTH user and pass are set", async () => {
    process.env.SMTP_USER = "mailer";
    process.env.SMTP_PASS = "hunter2";
    await send();
    expect(createTransport.mock.calls[0][0]).toMatchObject({
      auth: { user: "mailer", pass: "hunter2" },
    });
  });

  it("omits auth when only the user is set (no half-credentials)", async () => {
    process.env.SMTP_USER = "mailer";
    await send();
    expect(createTransport.mock.calls[0][0]).toMatchObject({ auth: undefined });
  });
});

describe("message envelope", () => {
  it("uses the default from address when EMAIL_FROM is unset", async () => {
    await send();
    expect(sentMail.mock.calls[0][0]).toMatchObject({
      from: "noreply@openpairing2.local",
    });
  });

  it("honors EMAIL_FROM when set", async () => {
    process.env.EMAIL_FROM = "Turnier <mail@openpairing.org>";
    await send();
    expect(sentMail.mock.calls[0][0]).toMatchObject({
      from: "Turnier <mail@openpairing.org>",
    });
  });

  it("passes attachments through to sendMail", async () => {
    const attachments = [
      { filename: "standings.xlsx", content: Buffer.from("x"), contentType: "application/vnd.ms-excel" },
    ];
    await send({ attachments });
    expect(sentMail.mock.calls[0][0]).toMatchObject({ attachments });
  });

  it("passes html body through unmodified (sanitiser only touches headers)", async () => {
    const html = "<p>Zeile 1\r\nZeile 2 \x07</p>";
    await send({ html });
    expect(sentMail.mock.calls[0][0]).toMatchObject({ html });
  });
});

describe("failure contract", () => {
  it("never throws when the SMTP send fails, and says so ({ ok: false })", async () => {
    sentMail.mockRejectedValue(new Error("connection refused"));
    const { sendEmail } = await import("../email");
    await expect(
      sendEmail({ to: "u@e.com", subject: "s", html: "<p>h</p>" }),
    ).resolves.toEqual({ ok: false });
    expect(console.error).toHaveBeenCalled();
  });
});
