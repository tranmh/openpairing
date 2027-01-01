import { describe, it, expect, beforeEach, vi } from "vitest";

/**
 * The tournament-completed mail run of the daily reminder cron
 * (docs/plans/player-journey-bundle.md, C1): which finished tournaments it
 * picks, and that the mail goes out once per (tournament, email) across runs
 * — the real notifier over a mocked database whose ReminderSent table keeps
 * its rows between runs.
 */

const { dbMock, sendEmailMock, sentRows, cronCallbacks } = vi.hoisted(() => {
  const sentRows = new Set<string>();
  return {
    sentRows,
    cronCallbacks: [] as Array<() => Promise<void>>,
    dbMock: {
      tournament: { findMany: vi.fn(), findUnique: vi.fn() },
      player: { findMany: vi.fn() },
      reminderSent: {
        findUnique: vi.fn(async ({ where }: { where: { tournamentId_email_kind: Record<string, string> } }) => {
          const k = where.tournamentId_email_kind;
          return sentRows.has(`${k.tournamentId}|${k.email}|${k.kind}`) ? { id: "row" } : null;
        }),
        // The unique key (tournamentId, email, kind): a second create is a P2002.
        create: vi.fn(async ({ data }: { data: Record<string, string> }) => {
          const k = `${data.tournamentId}|${data.email}|${data.kind}`;
          if (sentRows.has(k)) throw Object.assign(new Error("unique"), { code: "P2002" });
          sentRows.add(k);
          return { id: "row" };
        }),
        deleteMany: vi.fn(async ({ where }: { where: Record<string, string> }) => {
          const removed = sentRows.delete(`${where.tournamentId}|${where.email}|${where.kind}`);
          return { count: removed ? 1 : 0 };
        }),
      },
      emailPreference: { findMany: vi.fn(async () => []) },
    },
    sendEmailMock: vi.fn(),
  };
});

vi.mock("@/lib/db", () => ({ db: dbMock }));
// The REAL sendEmail runs; only the SMTP transport is a double (sendMail),
// so a failed send looks as in production: sendEmail resolves { ok: false }.
// The survey has its own test (src/lib/survey).
vi.mock("@/lib/survey/mail", () => ({ sendSurveyMails: async () => ({ sent: 0, skipped: 0, failed: 0 }) }));
vi.mock("nodemailer", () => ({
  default: { createTransport: () => ({ sendMail: sendEmailMock }) },
}));
process.env.SMTP_HOST = "smtp.test";
vi.mock("@/lib/email/locale", () => ({
  getEmailTranslations: vi.fn(async () => (key: string) => key),
  normalizeLocale: (s: string) => s,
}));
vi.mock("@/lib/notify/notify-admin", async () =>
  (await import("@/test/mocks/notify-admin")).notifyAdminMock(),
);
vi.mock("croner", () => ({
  Cron: class {
    constructor(_pattern: string, _opts: unknown, fn: () => Promise<void>) {
      cronCallbacks.push(fn);
    }
  },
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import {
  runTournamentCompletedMails,
  runTournamentReminders,
  startTournamentRemindersCron,
  COMPLETED_MAIL_GRACE_MS,
  COMPLETED_MAIL_WINDOW_MS,
} from "../tournament-reminders";

const NOW = new Date("2026-12-13T05:00:00Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const cup = { id: "t1", name: "Cup", publicSlug: "cup", isTestCopy: false, status: "COMPLETED", visibility: "PUBLISHED" };

beforeEach(() => {
  vi.clearAllMocks();
  sentRows.clear();
  dbMock.tournament.findMany.mockResolvedValue([{ id: "t1" }]);
  dbMock.tournament.findUnique.mockResolvedValue(cup);
  dbMock.player.findMany.mockResolvedValue([
    { id: "p1", name: "Anna", email: "anna@x.com", preferredLocale: "de" },
  ]);
  sendEmailMock.mockResolvedValue({ response: "250 OK" });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("runTournamentCompletedMails — which tournaments", () => {
  it("a 7-day window and a 2-hour grace period", () => {
    expect(COMPLETED_MAIL_WINDOW_MS).toBe(7 * DAY);
    expect(COMPLETED_MAIL_GRACE_MS).toBe(2 * HOUR);
  });

  // Selected by when the tournament reached COMPLETED (Tournament.completedAt,
  // stamped by the writers of COMPLETED; NULL for an import, a copy and every
  // tournament finished before the column existed): between 7 days and
  // 2 hours ago. Neither dateTo nor updatedAt plays a part.
  it("selects real COMPLETED tournaments whose completedAt lies between 7 days and 2 hours ago", async () => {
    await runTournamentCompletedMails(NOW);
    expect(dbMock.tournament.findMany).toHaveBeenCalledTimes(1);
    const where = dbMock.tournament.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      // The whole tournament: no further stage is still open.
      status: "COMPLETED",
      NOT: { stageLinks: { some: { target: { status: { not: "COMPLETED" } } } } },
      // Only published tournaments: a DRAFT one has no public portal.
      visibility: "PUBLISHED",
      isTestCopy: false,
      followUpOf: { is: null },
      completedAt: { lte: new Date(NOW.getTime() - 2 * HOUR) },
    });
    // The last stage to end counts: one of them ended within the week, none in the last two hours.
    expect(where.AND).toEqual([
      { OR: [{ completedAt: { gte: new Date(NOW.getTime() - 7 * DAY) } }, { stageLinks: { some: { target: { completedAt: { gte: new Date(NOW.getTime() - 7 * DAY) } } } } }] },
      { stageLinks: { none: { target: { completedAt: { gt: new Date(NOW.getTime() - 2 * HOUR) } } } } },
    ]);
    expect(where).not.toHaveProperty("updatedAt");
    expect(where).not.toHaveProperty("OR");
    expect(JSON.stringify(where)).not.toContain("dateTo");
  });

  it("mails each selected tournament's recipients and answers the totals", async () => {
    dbMock.tournament.findMany.mockResolvedValue([{ id: "t1" }, { id: "t2" }]);
    dbMock.tournament.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => ({
      ...cup,
      id: where.id,
    }));
    expect(await runTournamentCompletedMails(NOW)).toEqual({ tournaments: 2, sent: 2, skipped: 0, failed: 0 });
    expect(sendEmailMock).toHaveBeenCalledTimes(2);
  });

  it("a test copy picked up anyway is not mailed (the notifier's own check)", async () => {
    dbMock.tournament.findUnique.mockResolvedValue({ ...cup, isTestCopy: true });
    await runTournamentCompletedMails(NOW);
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("one tournament's failure does not stop the next", async () => {
    dbMock.tournament.findMany.mockResolvedValue([{ id: "bad" }, { id: "t1" }]);
    dbMock.tournament.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === "bad") throw new Error("db hiccup");
      return cup;
    });
    const result = await runTournamentCompletedMails(NOW);
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ sent: 1, failed: 1 });
  });
});

describe("runTournamentCompletedMails — once per (tournament, email)", () => {
  it("a second run sends nothing", async () => {
    await runTournamentCompletedMails(NOW);
    await runTournamentCompletedMails(new Date(NOW.getTime() + DAY));
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    expect([...sentRows]).toEqual(["t1|anna@x.com|TOURNAMENT_COMPLETED"]);
  });

  it("a failed send is retried by the next run", async () => {
    sendEmailMock.mockRejectedValueOnce(new Error("smtp down"));
    expect(await runTournamentCompletedMails(NOW)).toMatchObject({ sent: 0, failed: 1 });
    expect(sentRows.size).toBe(0);
    expect(await runTournamentCompletedMails(new Date(NOW.getTime() + DAY))).toMatchObject({ sent: 1, failed: 0 });
    expect(sendEmailMock).toHaveBeenCalledTimes(2);
    expect(sentRows.size).toBe(1);
  });
});

describe("the daily cron", () => {
  it("runs the reminders and then the completion mails", async () => {
    startTournamentRemindersCron();
    expect(cronCallbacks).toHaveLength(1);
    dbMock.tournament.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    await cronCallbacks[0]();
    // Two reminder windows, the completed-mail selection, the surveys.
    expect(dbMock.tournament.findMany).toHaveBeenCalledTimes(4);
    expect(dbMock.tournament.findMany.mock.calls[2][0].where.status).toBe("COMPLETED");
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
  });

  it("a failing reminder run does not stop the completion mails", async () => {
    startTournamentRemindersCron();
    dbMock.tournament.findMany.mockRejectedValueOnce(new Error("reminders down"));
    await cronCallbacks[0]();
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
  });
});

// Final review, finding 7: neither mail job alerted an admin when it failed.
// A run that throws, or a run in which every attempted send failed, goes
// through notifyAdmin (which honours notify.adminEnabled) once per run — not
// once per recipient. A run with one send through, or with nothing to send,
// stays quiet.
describe("the mail jobs alert an admin", () => {
  const reminderTournament = {
    id: "t2", name: "Open", publicSlug: "open", dateFrom: null, location: null, roundSchedules: [],
  };
  const alerts = () => vi.mocked(notifyAdmin).mock.calls.map(([input]) => input);

  it("completion mails: every send failed — one alert for the run", async () => {
    dbMock.tournament.findMany.mockResolvedValue([{ id: "t1" }, { id: "t3" }]);
    sendEmailMock.mockRejectedValue(new Error("smtp down"));
    expect(await runTournamentCompletedMails(NOW)).toMatchObject({ sent: 0, failed: 2 });
    expect(alerts()).toEqual([
      expect.objectContaining({ category: "CRON_FAILED", context: expect.objectContaining({ failed: 2 }) }),
    ]);
  });

  it("completion mails: one send through — no alert", async () => {
    dbMock.tournament.findMany.mockResolvedValue([{ id: "t1" }, { id: "t3" }]);
    sendEmailMock.mockRejectedValueOnce(new Error("smtp down")).mockResolvedValue({ response: "250 OK" });
    expect(await runTournamentCompletedMails(NOW)).toMatchObject({ sent: 1, failed: 1 });
    expect(alerts()).toEqual([]);
  });

  it("completion mails: nothing to send — no alert", async () => {
    dbMock.tournament.findMany.mockResolvedValue([]);
    await runTournamentCompletedMails(NOW);
    expect(alerts()).toEqual([]);
  });

  it("reminders: every send failed — one alert for the run", async () => {
    dbMock.tournament.findMany.mockResolvedValueOnce([reminderTournament]).mockResolvedValueOnce([]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", name: "Anna", email: "anna@x.com", preferredLocale: "de" },
      { id: "p2", name: "Ben", email: "ben@x.com", preferredLocale: "de" },
    ]);
    sendEmailMock.mockRejectedValue(new Error("smtp down"));
    await runTournamentReminders(NOW);
    expect(alerts()).toEqual([
      expect.objectContaining({ category: "CRON_FAILED", context: expect.objectContaining({ failed: 2 }) }),
    ]);
  });

  it("reminders: one send through — no alert", async () => {
    dbMock.tournament.findMany.mockResolvedValueOnce([reminderTournament]).mockResolvedValueOnce([]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", name: "Anna", email: "anna@x.com", preferredLocale: "de" },
      { id: "p2", name: "Ben", email: "ben@x.com", preferredLocale: "de" },
    ]);
    sendEmailMock.mockRejectedValueOnce(new Error("smtp down")).mockResolvedValue({ response: "250 OK" });
    await runTournamentReminders(NOW);
    expect(alerts()).toEqual([]);
  });

  it("the cron: a run that throws alerts once for that job, and the other job still runs", async () => {
    startTournamentRemindersCron();
    dbMock.tournament.findMany.mockRejectedValueOnce(new Error("reminders down"));
    await cronCallbacks[0]();
    expect(alerts()).toEqual([expect.objectContaining({ category: "CRON_FAILED", error: expect.any(Error) })]);
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
  });

  it("the cron: the completion run throwing alerts too", async () => {
    startTournamentRemindersCron();
    dbMock.tournament.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error("completed down"));
    await cronCallbacks[0]();
    expect(alerts()).toEqual([expect.objectContaining({ category: "CRON_FAILED", error: expect.any(Error) })]);
  });
});
