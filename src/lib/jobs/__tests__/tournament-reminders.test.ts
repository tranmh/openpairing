import { describe, it, expect, beforeEach, vi } from "vitest";

const { auditMock } = vi.hoisted(() => ({ auditMock: vi.fn(async () => {}) }));
const { dbMock, sendEmailMock } = vi.hoisted(() => ({
  dbMock: {
    tournament: { findMany: vi.fn() },
    player: { findMany: vi.fn() },
    reminderSent: { findUnique: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
    emailPreference: { findMany: vi.fn() },
  },
  /** The SMTP transport's sendMail (called with { from, to, subject, html }). */
  sendEmailMock: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ db: dbMock }));
// The REAL sendEmail runs; only the SMTP transport is a double, so a failed
// send looks exactly as in production (sendEmail resolves { ok: false }).
vi.mock("nodemailer", () => ({
  default: { createTransport: () => ({ sendMail: sendEmailMock }) },
}));
process.env.SMTP_HOST = "smtp.test";
vi.mock("@/lib/audit", () => ({
  logAudit: auditMock,
  systemActor: (label: string) => ({ kind: "SYSTEM", label }),
  hashEmail: (e: string) => `h(${e})`,
}));
vi.mock("@/lib/email/locale", () => ({
  getEmailTranslations: vi.fn(async () => (key: string, vars?: Record<string, unknown>) => `${key}:${JSON.stringify(vars ?? {})}`),
  normalizeLocale: (s: string) => (s === "en" ? "en" : "de"),
}));

import { runTournamentReminders } from "../tournament-reminders";

beforeEach(() => {
  for (const fn of [dbMock.tournament.findMany, dbMock.player.findMany, dbMock.reminderSent.findUnique, dbMock.reminderSent.create, dbMock.reminderSent.deleteMany, dbMock.emailPreference.findMany, sendEmailMock]) {
    fn.mockReset();
  }
  dbMock.emailPreference.findMany.mockResolvedValue([]);
  dbMock.reminderSent.findUnique.mockResolvedValue(null);
  sendEmailMock.mockResolvedValue({ response: "250 OK" });
  auditMock.mockClear();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("runTournamentReminders — windowing", () => {
  it("queries tournaments at +7d and +1d windows", async () => {
    const now = new Date("2026-04-01T06:00:00Z");
    dbMock.tournament.findMany.mockResolvedValue([]);
    await runTournamentReminders(now);
    expect(dbMock.tournament.findMany).toHaveBeenCalledTimes(2);
  });

  // docs/plans/arbiter-flexibility.md, Phase 6: a test copy never mails.
  it("never selects a test copy", async () => {
    dbMock.tournament.findMany.mockResolvedValue([]);
    await runTournamentReminders(new Date("2026-04-01T06:00:00Z"));
    for (const call of dbMock.tournament.findMany.mock.calls) {
      expect(call[0].where).toMatchObject({ isTestCopy: false });
    }
  });

  it("does nothing when no tournaments match", async () => {
    dbMock.tournament.findMany.mockResolvedValue([]);
    await runTournamentReminders(new Date());
    expect(sendEmailMock).not.toHaveBeenCalled();
  });
});

describe("runTournamentReminders — bundling", () => {
  it("sends one email per (registrant, locale)", async () => {
    dbMock.tournament.findMany.mockResolvedValueOnce([
      {
        id: "t1",
        name: "Cup",
        publicSlug: "cup",
        dateFrom: new Date("2026-04-08"),
        location: "Hall",
        roundSchedules: [],
      },
    ]);
    dbMock.tournament.findMany.mockResolvedValueOnce([]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", name: "Anna", email: "parent@x.com", preferredLocale: "de" },
      { id: "p2", name: "Charlie", email: "parent@x.com", preferredLocale: "de" },
      { id: "p3", name: "Solo", email: "solo@x.com", preferredLocale: "en" },
    ]);
    dbMock.reminderSent.create.mockResolvedValue({});
    await runTournamentReminders(new Date("2026-04-01T06:00:00Z"));
    expect(sendEmailMock).toHaveBeenCalledTimes(2);
    const recipients = sendEmailMock.mock.calls.map((c) => c[0].to);
    expect(new Set(recipients)).toEqual(new Set(["parent@x.com", "solo@x.com"]));
    const parentHtml = sendEmailMock.mock.calls.find((c) => c[0].to === "parent@x.com")![0].html;
    expect(parentHtml).toContain("Anna");
    expect(parentHtml).toContain("Charlie");
  });

  // One reminder per normalized email (trim + lowercase), in the group's most
  // frequent locale: before, a parent whose children had different casings or
  // locales got one mail per variant (the second one's row then collided).
  it("one email per normalized address, listing all its players, in its most frequent locale", async () => {
    dbMock.tournament.findMany.mockResolvedValueOnce([
      { id: "t1", name: "Cup", publicSlug: "cup", dateFrom: new Date(), location: null, roundSchedules: [] },
    ]);
    dbMock.tournament.findMany.mockResolvedValueOnce([]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", name: "Anna", email: "Parent@X.com", preferredLocale: "en" },
      { id: "p2", name: "Charlie", email: "parent@x.com ", preferredLocale: "de" },
      { id: "p3", name: "Dora", email: "parent@x.com", preferredLocale: "en" },
    ]);
    dbMock.reminderSent.create.mockResolvedValue({});
    const { getEmailTranslations } = await import("@/lib/email/locale");
    vi.mocked(getEmailTranslations).mockClear();
    await runTournamentReminders(new Date());
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    expect(sendEmailMock.mock.calls[0][0].to).toBe("parent@x.com");
    expect((sendEmailMock.mock.calls[0][0].html.match(/<li>/g) ?? []).length).toBe(3);
    expect(vi.mocked(getEmailTranslations).mock.calls.every(([locale]) => locale === "en")).toBe(true);
    expect(dbMock.reminderSent.create).toHaveBeenCalledTimes(1);
    expect(dbMock.reminderSent.create.mock.calls[0][0].data.email).toBe("parent@x.com");
  });
});

describe("runTournamentReminders — idempotency: claim, then send", () => {
  const tournament = { id: "t1", name: "Cup", publicSlug: "cup", dateFrom: new Date(), location: null, roundSchedules: [] };

  it("claims the address (ReminderSent row) before the mail is sent", async () => {
    dbMock.tournament.findMany.mockResolvedValueOnce([tournament]);
    dbMock.tournament.findMany.mockResolvedValueOnce([]);
    dbMock.player.findMany.mockResolvedValue([{ id: "p1", name: "Anna", email: "anna@x.com", preferredLocale: "de" }]);
    dbMock.reminderSent.create.mockResolvedValue({});
    await runTournamentReminders(new Date());
    expect(dbMock.reminderSent.create.mock.invocationCallOrder[0]).toBeLessThan(
      sendEmailMock.mock.invocationCallOrder[0],
    );
  });

  it("an address already claimed (unique violation) is not mailed", async () => {
    dbMock.tournament.findMany.mockResolvedValueOnce([tournament]);
    dbMock.tournament.findMany.mockResolvedValueOnce([]);
    dbMock.player.findMany.mockResolvedValue([{ id: "p1", name: "Anna", email: "anna@x.com", preferredLocale: "de" }]);
    dbMock.reminderSent.create.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
    await runTournamentReminders(new Date());
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it("a failed send releases the claim", async () => {
    dbMock.tournament.findMany.mockResolvedValueOnce([tournament]);
    dbMock.tournament.findMany.mockResolvedValueOnce([]);
    dbMock.player.findMany.mockResolvedValue([{ id: "p1", name: "Anna", email: "anna@x.com", preferredLocale: "de" }]);
    dbMock.reminderSent.create.mockResolvedValue({});
    sendEmailMock.mockRejectedValueOnce(new Error("smtp down"));
    await runTournamentReminders(new Date());
    expect(dbMock.reminderSent.deleteMany).toHaveBeenCalledWith({
      where: { tournamentId: "t1", email: "anna@x.com", kind: "SEVEN_DAYS" },
    });
    expect(auditMock).not.toHaveBeenCalled();
  });
});

describe("runTournamentReminders — preferences", () => {
  it("skips a recipient who opted out of REMINDER", async () => {
    dbMock.tournament.findMany.mockResolvedValueOnce([
      { id: "t1", name: "Cup", publicSlug: "cup", dateFrom: new Date(), location: null, roundSchedules: [] },
    ]);
    dbMock.tournament.findMany.mockResolvedValueOnce([]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", name: "Anna", email: "anna@x.com", preferredLocale: "de" },
    ]);
    dbMock.emailPreference.findMany.mockResolvedValue([
      { email: "anna@x.com", kind: "REMINDER", optedOut: true },
    ]);
    await runTournamentReminders(new Date());
    expect(sendEmailMock).not.toHaveBeenCalled();
  });
});

describe("runTournamentReminders — HTML escaping (stored XSS)", () => {
  it("escapes a malicious player name in the player list", async () => {
    dbMock.tournament.findMany.mockResolvedValueOnce([
      { id: "t1", name: "Cup", publicSlug: "cup", dateFrom: new Date("2026-04-08"), location: "Hall", roundSchedules: [] },
    ]);
    dbMock.tournament.findMany.mockResolvedValueOnce([]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", name: `<img src=x onerror=alert(1)>`, email: "victim@x.com", preferredLocale: "de" },
    ]);
    dbMock.reminderSent.create.mockResolvedValue({});

    await runTournamentReminders(new Date("2026-04-01T06:00:00Z"));

    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const html = sendEmailMock.mock.calls[0][0].html as string;
    expect(html).not.toContain("<img src=x onerror=alert(1)>");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it("escapes a malicious tournament name reaching the HTML intro text", async () => {
    dbMock.tournament.findMany.mockResolvedValueOnce([
      {
        id: "t1",
        name: `<script>alert(document.cookie)</script>`,
        publicSlug: "cup",
        dateFrom: new Date("2026-04-08"),
        location: "Hall",
        roundSchedules: [],
      },
    ]);
    dbMock.tournament.findMany.mockResolvedValueOnce([]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", name: "Anna", email: "anna@x.com", preferredLocale: "de" },
    ]);
    dbMock.reminderSent.create.mockResolvedValue({});

    await runTournamentReminders(new Date("2026-04-01T06:00:00Z"));

    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const html = sendEmailMock.mock.calls[0][0].html as string;
    expect(html).not.toContain("<script>alert(document.cookie)</script>");
    expect(html).toContain("&lt;script&gt;alert(document.cookie)&lt;/script&gt;");
  });

  it("escapes a malicious tournament.location in the HTML body", async () => {
    dbMock.tournament.findMany.mockResolvedValueOnce([
      {
        id: "t1",
        name: "Cup",
        publicSlug: "cup",
        dateFrom: new Date("2026-04-08"),
        location: `<img src=x onerror=alert(2)>`,
        roundSchedules: [],
      },
    ]);
    dbMock.tournament.findMany.mockResolvedValueOnce([]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", name: "Anna", email: "anna@x.com", preferredLocale: "de" },
    ]);
    dbMock.reminderSent.create.mockResolvedValue({});

    await runTournamentReminders(new Date("2026-04-01T06:00:00Z"));

    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const html = sendEmailMock.mock.calls[0][0].html as string;
    expect(html).not.toContain("<img src=x onerror=alert(2)>");
    expect(html).toContain("&lt;img src=x onerror=alert(2)&gt;");
  });

  it("does not escape the tournament name in the plaintext SUBJECT (mail header, not HTML)", async () => {
    dbMock.tournament.findMany.mockResolvedValueOnce([
      {
        id: "t1",
        name: `<script>alert(1)</script>`,
        publicSlug: "cup",
        dateFrom: new Date("2026-04-08"),
        location: null,
        roundSchedules: [],
      },
    ]);
    dbMock.tournament.findMany.mockResolvedValueOnce([]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", name: "Anna", email: "anna@x.com", preferredLocale: "de" },
    ]);
    dbMock.reminderSent.create.mockResolvedValue({});

    await runTournamentReminders(new Date("2026-04-01T06:00:00Z"));

    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const subject = sendEmailMock.mock.calls[0][0].subject as string;
    expect(subject).toContain(`<script>alert(1)</script>`);
  });

  it("renders normal player and tournament names/location unchanged (no double-escaping)", async () => {
    dbMock.tournament.findMany.mockResolvedValueOnce([
      {
        id: "t1",
        name: "Spring Open 2026",
        publicSlug: "cup",
        dateFrom: new Date("2026-04-08"),
        location: "Björk-Halle O'Connor",
        roundSchedules: [],
      },
    ]);
    dbMock.tournament.findMany.mockResolvedValueOnce([]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", name: "Björk O'Connor-Müller", email: "bjork@x.com", preferredLocale: "de" },
    ]);
    dbMock.reminderSent.create.mockResolvedValue({});

    await runTournamentReminders(new Date("2026-04-01T06:00:00Z"));

    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const html = sendEmailMock.mock.calls[0][0].html as string;
    expect(html).toContain("Björk O&#39;Connor-Müller");
    expect(html).toContain("Spring Open 2026");
    expect(html).toContain("Björk-Halle O&#39;Connor");
    expect(html).not.toContain("&amp;#39;");
  });
});

describe("runTournamentReminders — a failed send", () => {
  it("is not recorded as sent and not audited", async () => {
    dbMock.tournament.findMany.mockResolvedValueOnce([
      { id: "t1", name: "Cup", publicSlug: "cup", dateFrom: new Date("2026-04-08"), location: null, roundSchedules: [] },
    ]);
    dbMock.tournament.findMany.mockResolvedValueOnce([]);
    dbMock.player.findMany.mockResolvedValue([{ id: "p1", name: "Anna", email: "anna@x.com", preferredLocale: "de" }]);
    dbMock.reminderSent.create.mockResolvedValue({});
    sendEmailMock.mockRejectedValue(new Error("smtp down"));
    await runTournamentReminders(new Date("2026-04-01T06:00:00Z"));
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    // Claimed before the send, released after it failed.
    expect(dbMock.reminderSent.create).toHaveBeenCalledTimes(1);
    expect(dbMock.reminderSent.deleteMany).toHaveBeenCalledTimes(1);
    expect(auditMock).not.toHaveBeenCalled();
  });
});
