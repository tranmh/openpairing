import { describe, it, expect, beforeEach, vi } from "vitest";

/**
 * Stored-XSS / link-injection guard for transactional emails. Player and
 * tournament names (and a tournament's location) are set during public
 * self-registration or by an arbiter; interpolated raw into the HTML body they
 * would land arbitrary markup (phishing links, image beacons, header spoof) in
 * every recipient's mailbox.
 *
 * Each sender is driven with hostile values and the HTML handed to sendEmail
 * must carry them escaped only. The tournament-completed mail has the same
 * checks in tournament-completed.test.ts.
 */

const HOSTILE = `<img src=x onerror=alert(1)>"'`;
const ESCAPED = "&lt;img src=x onerror=alert(1)&gt;&quot;&#39;";

const { dbMock, sendEmailMock } = vi.hoisted(() => ({
  dbMock: {
    round: { findUnique: vi.fn() },
    tournament: { findMany: vi.fn() },
    player: { findMany: vi.fn() },
    user: { findUnique: vi.fn() },
    reminderSent: { findUnique: vi.fn(), create: vi.fn() },
    emailPreference: { findMany: vi.fn() },
  },
  sendEmailMock: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/email", () => ({ sendEmail: sendEmailMock }));
vi.mock("@/lib/email/locale", () => ({
  // Interpolated values show up in the output, so an escaped tournament name
  // passed to t("title", { tournament }) is visible to the assertions.
  getEmailTranslations: vi.fn(async () => (key: string, vars?: Record<string, unknown>) =>
    vars ? `${key}:${Object.values(vars).join(",")}` : key,
  ),
  normalizeLocale: (s: string) => (s === "en" ? "en" : "de"),
}));
vi.mock("@/lib/address-limit", () => ({ addressMayTry: async () => true }));
vi.mock("@/lib/magic-link", () => ({
  createUserAuthToken: vi.fn(async () => ({ token: "tok" })),
}));
vi.mock("@/lib/password-reset", () => ({
  createPasswordResetToken: vi.fn(async () => ({ token: "tok" })),
}));

import { notifyRoundPublished } from "../round-published";
import { runTournamentReminders } from "@/lib/jobs/tournament-reminders";
import { POST as forgotPassword } from "@/app/api/auth/forgot-password/route";
import { POST as emailLinkRequest } from "@/app/api/auth/email-link/request/route";

/** The HTML bodies handed to sendEmail. */
const sentHtml = () => sendEmailMock.mock.calls.map((c) => (c[0] as { html: string }).html);

function expectOnlyEscaped(html: string, occurrences: number) {
  expect(html).not.toContain("<img");
  expect(html).not.toContain("onerror=alert(1)>");
  expect(html.split(ESCAPED).length - 1).toBe(occurrences);
}

const post = (body: unknown) =>
  new Request("http://x/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  sendEmailMock.mockResolvedValue({ ok: true });
  dbMock.emailPreference.findMany.mockResolvedValue([]);
  dbMock.reminderSent.findUnique.mockResolvedValue(null);
  dbMock.reminderSent.create.mockResolvedValue({});
});

describe("transactional emails escape user-supplied names", () => {
  it("pairings published: player, opponent and tournament names", async () => {
    dbMock.round.findUnique.mockResolvedValue({
      id: "r1",
      roundNumber: 3,
      status: "PAIRED",
      tournament: { id: "t1", name: HOSTILE, publicSlug: "cup", isTestCopy: false },
      pairings: [
        {
          boardNumber: 1,
          whitePlayer: { id: "w", name: HOSTILE, email: "w@x", preferredLocale: "de", ratingNational: 0 },
          blackPlayer: { id: "b", name: HOSTILE, email: null, preferredLocale: "de", ratingNational: 0 },
        },
      ],
    });
    await notifyRoundPublished("r1");
    const [html] = sentHtml();
    // Title (tournament), player cell, opponent cell.
    expectOnlyEscaped(html, 3);
  });

  it("tournament reminder: player names, tournament name and location", async () => {
    dbMock.tournament.findMany
      .mockResolvedValueOnce([
        {
          id: "t1",
          name: HOSTILE,
          publicSlug: "cup",
          dateFrom: new Date("2026-04-08"),
          location: HOSTILE,
          roundSchedules: [],
        },
      ])
      .mockResolvedValueOnce([]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", name: HOSTILE, email: "parent@x", preferredLocale: "de" },
    ]);
    await runTournamentReminders(new Date("2026-04-01T06:00:00Z"));
    const html = sentHtml();
    expect(html).toHaveLength(1);
    expect(html[0]).not.toContain("<img");
    // Intro (tournament), location, the player list item — at least these three.
    expect(html[0].split(ESCAPED).length - 1).toBeGreaterThanOrEqual(3);
    expect(html[0]).toContain(`<li>${ESCAPED}</li>`);
  });

  it("email sign-in link: the user's name", async () => {
    dbMock.user.findUnique.mockResolvedValue({ id: "u1", role: "PLAYER", name: HOSTILE });
    const res = await emailLinkRequest(post({ email: "p@x.org" }), { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    expectOnlyEscaped(sentHtml()[0], 1);
  });

  it("password reset: carries no user-supplied name at all", async () => {
    const res = await forgotPassword(post({ email: "p@x.org" }), { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    const [html] = sentHtml();
    expect(html).toContain("/reset-password?token=tok");
    expect(html).not.toContain("<img");
  });
});
