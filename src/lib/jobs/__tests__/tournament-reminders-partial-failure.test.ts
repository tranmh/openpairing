import { describe, it, expect, beforeEach, vi } from "vitest";

const { dbMock, sendEmailMock } = vi.hoisted(() => ({
  dbMock: {
    tournament: { findMany: vi.fn() },
    player: { findMany: vi.fn() },
    reminderSent: { findUnique: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
    emailPreference: { findMany: vi.fn() },
  },
  sendEmailMock: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/email", () => ({ sendEmail: sendEmailMock }));
vi.mock("@/lib/email/locale", () => ({
  getEmailTranslations: vi.fn(async () => (key: string, vars?: Record<string, unknown>) => `${key}:${JSON.stringify(vars ?? {})}`),
  normalizeLocale: (s: string) => (s === "en" ? "en" : "de"),
}));

import { runTournamentReminders } from "../tournament-reminders";

beforeEach(() => {
  for (const fn of [
    dbMock.tournament.findMany,
    dbMock.player.findMany,
    dbMock.reminderSent.findUnique,
    dbMock.reminderSent.create,
    dbMock.emailPreference.findMany,
    sendEmailMock,
  ]) {
    fn.mockReset();
  }
  dbMock.emailPreference.findMany.mockResolvedValue([]);
  dbMock.reminderSent.findUnique.mockResolvedValue(null);
});

describe("runTournamentReminders — per-recipient failure isolation", () => {
  // Each (tournament, email, kind) reminder only matches the ±12h window once
  // (the window is exactly as wide as the daily cron cadence), so a group that
  // fails today is effectively never retried — its reminder is permanently
  // lost, not just delayed. Before the fix, ANY error while processing one
  // recipient (e.g. a transient reminderSent.create() write failure) aborted
  // the whole run via an uncaught exception, silently dropping every other
  // still-queued recipient/tournament too even though they were unrelated
  // and would have succeeded.
  it("still emails an unrelated recipient in the SAME tournament after an earlier recipient's DB write throws", async () => {
    dbMock.tournament.findMany.mockResolvedValueOnce([
      { id: "t1", name: "Cup", publicSlug: "cup", dateFrom: new Date(), location: null, roundSchedules: [] },
    ]);
    dbMock.tournament.findMany.mockResolvedValueOnce([]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", name: "Anna", email: "a@x.com", preferredLocale: "de" },
      { id: "p2", name: "Bob", email: "b@x.com", preferredLocale: "de" },
    ]);
    dbMock.reminderSent.create.mockImplementation(async ({ data }: { data: { email: string } }) => {
      if (data.email === "a@x.com") throw new Error("transient db error");
      return {};
    });

    await expect(runTournamentReminders(new Date())).resolves.toBeUndefined();

    const recipients = sendEmailMock.mock.calls.map((c) => c[0].to);
    // The claim (ReminderSent row, written before the send) failed: no mail
    // without its record.
    expect(recipients).not.toContain("a@x.com");
    expect(recipients).toContain("b@x.com"); // must NOT be dropped by a's failure
  });

  it("still processes a later, unrelated tournament after an earlier tournament's recipient throws", async () => {
    dbMock.tournament.findMany.mockResolvedValueOnce([
      { id: "t1", name: "Cup A", publicSlug: "cup-a", dateFrom: new Date(), location: null, roundSchedules: [] },
      { id: "t2", name: "Cup B", publicSlug: "cup-b", dateFrom: new Date(), location: null, roundSchedules: [] },
    ]);
    dbMock.tournament.findMany.mockResolvedValueOnce([]);
    dbMock.player.findMany.mockImplementation(async ({ where }: { where: { tournamentId: string } }) => {
      if (where.tournamentId === "t1") {
        return [{ id: "p1", name: "Anna", email: "a@x.com", preferredLocale: "de" }];
      }
      return [{ id: "p2", name: "Bob", email: "b@x.com", preferredLocale: "de" }];
    });
    dbMock.reminderSent.create.mockImplementation(async ({ data }: { data: { email: string } }) => {
      if (data.email === "a@x.com") throw new Error("transient db error");
      return {};
    });

    await expect(runTournamentReminders(new Date())).resolves.toBeUndefined();

    const recipients = sendEmailMock.mock.calls.map((c) => c[0].to);
    expect(recipients).toContain("b@x.com");
  });

  it("logs the per-group failure instead of letting it escape as an unhandled rejection", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    dbMock.tournament.findMany.mockResolvedValueOnce([
      { id: "t1", name: "Cup", publicSlug: "cup", dateFrom: new Date(), location: null, roundSchedules: [] },
    ]);
    dbMock.tournament.findMany.mockResolvedValueOnce([]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", name: "Anna", email: "a@x.com", preferredLocale: "de" },
    ]);
    dbMock.reminderSent.create.mockRejectedValue(new Error("transient db error"));

    await runTournamentReminders(new Date());

    expect(spy).toHaveBeenCalledWith(expect.stringContaining("[Reminders]"), expect.any(Error));
    spy.mockRestore();
  });
});
