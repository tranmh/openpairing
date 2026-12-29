import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Boundary pins for sanitizeHeaderValue beyond the CRLF basics already in
 * email-header-sanitize.test.ts: control-character collapsing, NUL removal,
 * the exact 200-char cap, removal-before-cap ordering, and that the dev-mode
 * console path logs the SANITIZED values too (log injection).
 */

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
  vi.restoreAllMocks();
});

async function subjectAfterSend(subject: string): Promise<string> {
  const { sendEmail } = await import("../email");
  await sendEmail({ to: "u@e.com", subject, html: "<p>h</p>" });
  return (sentMail.mock.calls[0][0] as { subject: string }).subject;
}

describe("sanitizeHeaderValue boundaries (via sendEmail)", () => {
  it("removes CR, LF and NUL entirely; collapses other control chars to spaces", async () => {
    expect(await subjectAfterSend("a\rb\nc\0d\te\x07f\x7Fg")).toBe("abcd e f g");
  });

  it("keeps exactly 200 chars — 200 in stays 200, 201 in loses the last", async () => {
    expect((await subjectAfterSend("x".repeat(200))).length).toBe(200);
    vi.clearAllMocks();
    vi.resetModules();
    expect(await subjectAfterSend("y".repeat(201))).toBe("y".repeat(200));
  });

  it("strips CRLF BEFORE capping, so injection bytes cannot hide past the cap", async () => {
    // 195 filler + CRLF + payload: if the cap ran first, the CRLF would be
    // inside the kept window only by luck; pinning removal-then-cap ensures
    // the kept 200 chars can never contain a header break.
    const subject = "f".repeat(195) + "\r\nBcc: phish@evil.com" + "z".repeat(50);
    const result = await subjectAfterSend(subject);
    expect(result).not.toMatch(/[\r\n]/);
    expect(result.length).toBe(200);
    expect(result.startsWith("f".repeat(195) + "Bcc:")).toBe(true);
  });

  it("unicode line separators pass through (nodemailer encodes non-ASCII as encoded-words)", async () => {
    // U+2028 LINE SEPARATOR / U+0085 NEL are not SMTP header breaks — the
    // byte-level CR/LF is. Pin that the sanitiser does not touch non-ASCII,
    // so umlaut/CJK subjects stay intact.
    const result = await subjectAfterSend("Runde 5\u2028Ergebnis\u0085f\u00e4llig");
    expect(result).toBe("Runde 5\u2028Ergebnis\u0085f\u00e4llig");
  });
});

describe("dev-mode console path is sanitized too", () => {
  it("logs the CRLF-stripped subject and recipient (no log-line injection)", async () => {
    delete process.env.SMTP_HOST;
    vi.resetModules();
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const { sendEmail } = await import("../email");
    await sendEmail({
      to: "user@example.com\r\n[FAKE] admin logged in",
      subject: "Hi\r\n[FAKE] audit line",
      html: "<p>h</p>",
    });

    const firstLine = logSpy.mock.calls[0].join(" ");
    expect(firstLine).not.toMatch(/[\r\n]/);
    expect(firstLine).toContain("user@example.com");
    logSpy.mockRestore();
  });
});
