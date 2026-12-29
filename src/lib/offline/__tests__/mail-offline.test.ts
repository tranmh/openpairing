/**
 * Mail in the offline profile (finding 11, docs/plans/offline-single-binary.md):
 * - `sendEmail` sends nothing, answers `{ ok: false }` and writes nothing of
 *   the mail to the log (no recipient, subject, body, link or token), even
 *   with an SMTP host and `EMAIL_DEV_LOG_LINKS=1` in the environment;
 * - a caller that records a mail as sent releases its record (the
 *   tournament-completed mail's `ReminderSent` claim);
 * - the admin password reset hands over the link instead of claiming a mail
 *   (`offline-mail-routes.test.ts`);
 * - the hosted profile's "no SMTP_HOST" branch is unchanged.
 */
const { sendMailMock, createTransportMock, dbMock } = vi.hoisted(() => {
  const sendMailMock = vi.fn(async () => ({ response: "250 OK" }));
  return {
    sendMailMock,
    createTransportMock: vi.fn(() => ({ sendMail: sendMailMock })),
    dbMock: {
      tournament: { findUnique: vi.fn() },
      player: { findMany: vi.fn() },
      emailPreference: { findMany: vi.fn(async () => []) },
      reminderSent: { findUnique: vi.fn(async () => null), create: vi.fn(async () => ({})), deleteMany: vi.fn(async () => ({ count: 1 })) },
    },
  };
});
vi.mock("nodemailer", () => ({ default: { createTransport: createTransportMock } }));
vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/magic-link", () => ({ createMagicLinkToken: vi.fn(async () => ({ token: "SECRET-TOKEN-123" })) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => {}),
  systemActor: (label: string) => ({ kind: "SYSTEM", label }),
  hashEmail: (e: string) => `h(${e})`,
}));
vi.mock("@/lib/email/locale", () => ({
  getEmailTranslations: vi.fn(async () => (key: string) => key),
  normalizeLocale: () => "de",
}));

import { sendEmail } from "@/lib/email";
import { notifyTournamentCompleted } from "@/lib/notify/tournament-completed";
import { offlineMailNotSent } from "../mail";

const MAIL = {
  to: "anna@example.test",
  subject: "Your sign-in link for Club Open",
  html: '<a href="https://laptop.local/api/auth/email-link/verify?token=SECRET-TOKEN-123">sign in</a>',
  attachments: [{ filename: "report.pdf", content: "x" }],
};

let logged: string[];
beforeEach(() => {
  logged = [];
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logged.push(args.map(String).join(" ")));
  }
  sendMailMock.mockClear();
  createTransportMock.mockClear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("offline profile", () => {
  beforeEach(() => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    vi.stubEnv("SMTP_HOST", "smtp.example.test");
    vi.stubEnv("EMAIL_DEV_LOG_LINKS", "1");
  });

  it("sends nothing, answers not sent, and logs nothing of the mail", async () => {
    await expect(sendEmail(MAIL)).resolves.toEqual({ ok: false });
    expect(createTransportMock).not.toHaveBeenCalled();
    expect(sendMailMock).not.toHaveBeenCalled();
    expect(logged).toEqual([]);
  });

  it("the seam answers not sent in the profile, nothing outside it", () => {
    expect(offlineMailNotSent()).toEqual({ ok: false });
    expect(offlineMailNotSent({})).toBeNull();
  });

  it("the tournament-completed mail releases its claim and counts the mail as failed, not sent", async () => {
    dbMock.tournament.findUnique.mockResolvedValue({
      id: "t1",
      name: "Club Open",
      publicSlug: "club-open",
      status: "COMPLETED",
      isTestCopy: false,
      visibility: "PUBLISHED",
    });
    dbMock.player.findMany.mockResolvedValue([{ id: "p1", name: "Anna", email: "anna@example.test", preferredLocale: "de" }]);
    const result = await notifyTournamentCompleted("t1");
    expect(result).toMatchObject({ sent: 0, failed: 1 });
    expect(dbMock.reminderSent.create).toHaveBeenCalledTimes(1);
    const claim = (dbMock.reminderSent.create.mock.calls as unknown as [{ data: unknown }][])[0][0];
    expect(dbMock.reminderSent.deleteMany).toHaveBeenCalledWith({ where: claim.data });
    expect(sendMailMock).not.toHaveBeenCalled();
    expect(logged.join("\n")).not.toContain("SECRET-TOKEN-123");
  });
});

describe("hosted profile (unchanged)", () => {
  it("without SMTP_HOST: logs recipient and subject, not the link, and answers ok", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    vi.stubEnv("SMTP_HOST", "");
    vi.stubEnv("EMAIL_DEV_LOG_LINKS", "");
    await expect(sendEmail(MAIL)).resolves.toEqual({ ok: true });
    expect(logged.join("\n")).toContain("To: anna@example.test");
    expect(logged.join("\n")).not.toContain("SECRET-TOKEN-123");
  });

  it("with SMTP_HOST: sends through the transport", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    vi.stubEnv("SMTP_HOST", "smtp.example.test");
    await expect(sendEmail(MAIL)).resolves.toEqual({ ok: true });
    expect(sendMailMock).toHaveBeenCalledTimes(1);
  });
});
