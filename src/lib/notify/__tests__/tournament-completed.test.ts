import { describe, it, expect, beforeEach, vi } from "vitest";

const { dbMock, sendEmailMock } = vi.hoisted(() => ({
  dbMock: {
    tournament: { findUnique: vi.fn() },
    player: { findMany: vi.fn() },
    emailPreference: { findMany: vi.fn() },
    reminderSent: { findUnique: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
  },
  /** The SMTP transport's sendMail (called with { from, to, subject, html }). */
  sendEmailMock: vi.fn(),
}));
const { createMagicLinkTokenMock } = vi.hoisted(() => ({ createMagicLinkTokenMock: vi.fn() }));
vi.mock("@/lib/magic-link", () => ({ createMagicLinkToken: createMagicLinkTokenMock }));

vi.mock("@/lib/db", () => ({ db: dbMock }));
const { logAuditMock } = vi.hoisted(() => ({ logAuditMock: vi.fn(async () => {}) }));
vi.mock("@/lib/audit", () => ({
  logAudit: logAuditMock,
  systemActor: (label: string) => ({ kind: "SYSTEM", label }),
  hashEmail: (e: string) => `h(${e})`,
}));
// The REAL sendEmail runs; only the SMTP transport is a double, so a failed
// send looks exactly as in production (sendEmail resolves { ok: false }).
vi.mock("nodemailer", () => ({
  default: { createTransport: () => ({ sendMail: sendEmailMock }) },
}));
process.env.SMTP_HOST = "smtp.test";
vi.mock("@/lib/email/locale", () => ({
  getEmailTranslations: vi.fn(async () => (key: string, args?: Record<string, unknown>) =>
    args ? `${key}:${Object.values(args).join(",")}` : key
  ),
  normalizeLocale: (s: string) => (s === "en" ? "en" : "de"),
}));

import { notifyTournamentCompleted, completedMailRecipientsWhere } from "../tournament-completed";
import { TOURNAMENT_TYPES, isTeamSystem } from "@/lib/tournament-types";
import type { TournamentType } from "@/generated/prisma/client";

beforeEach(() => {
  dbMock.tournament.findUnique.mockReset();
  dbMock.player.findMany.mockReset();
  dbMock.emailPreference.findMany.mockReset();
  sendEmailMock.mockReset();
  sendEmailMock.mockResolvedValue({ response: "250 OK" });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  dbMock.reminderSent.findUnique.mockReset();
  dbMock.reminderSent.create.mockReset();
  dbMock.reminderSent.deleteMany.mockReset();
  dbMock.reminderSent.deleteMany.mockResolvedValue({ count: 1 });
  createMagicLinkTokenMock.mockReset();
  logAuditMock.mockClear();
  dbMock.emailPreference.findMany.mockResolvedValue([]);
  dbMock.reminderSent.findUnique.mockResolvedValue(null);
  dbMock.reminderSent.create.mockResolvedValue({});
  createMagicLinkTokenMock.mockResolvedValue({ error: "rate limited" });
});

function makeTournament(
  overrides: Partial<{ id: string; name: string; publicSlug: string | null; status: string; isTestCopy: boolean; visibility: string }> = {},
) {
  return {
    id: "t1",
    name: "Test Cup",
    publicSlug: "test-cup",
    status: "COMPLETED",
    isTestCopy: false,
    visibility: "PUBLISHED",
    ...overrides,
  };
}

function makePlayer(overrides: Partial<{ id: string; name: string; email: string | null; preferredLocale: string }> = {}) {
  return { id: "p1", name: "Anna", email: "anna@x.com", preferredLocale: "de", ...overrides };
}

describe("notifyTournamentCompleted — gating", () => {
  it("does nothing when tournament not found", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(null);
    await notifyTournamentCompleted("missing");
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("does nothing when no players have emails", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([]);
    await notifyTournamentCompleted("t1");
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  // docs/plans/arbiter-flexibility.md, Phase 6: a test copy never mails.
  it("does nothing for a test copy", async () => {
    dbMock.tournament.findUnique.mockResolvedValue({ ...makeTournament(), isTestCopy: true });
    dbMock.player.findMany.mockResolvedValue([makePlayer()]);
    await notifyTournamentCompleted("t1");
    expect(dbMock.tournament.findUnique.mock.calls[0][0].select).toMatchObject({ isTestCopy: true });
    expect(sendEmailMock).not.toHaveBeenCalled();
  });
});

describe("notifyTournamentCompleted — HTML escaping (stored XSS)", () => {
  it("escapes a malicious player name in the report-link anchor text", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([
      makePlayer({ name: `<img src=x onerror=alert(1)>`, email: "victim@x.com" }),
    ]);

    await notifyTournamentCompleted("t1");

    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const html = sendEmailMock.mock.calls[0][0].html as string;
    expect(html).not.toContain("<img src=x onerror=alert(1)>");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it("escapes a malicious tournament name in the <h2> title", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(
      makeTournament({ name: `<script>alert(document.cookie)</script>` })
    );
    dbMock.player.findMany.mockResolvedValue([makePlayer()]);

    await notifyTournamentCompleted("t1");

    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const html = sendEmailMock.mock.calls[0][0].html as string;
    expect(html).not.toContain("<script>alert(document.cookie)</script>");
    expect(html).toContain("&lt;script&gt;alert(document.cookie)&lt;/script&gt;");
  });

  it("escapes quotes in player and tournament names so they cannot break out of attributes", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(
      makeTournament({ name: `Cup" onmouseover="alert(1)` })
    );
    dbMock.player.findMany.mockResolvedValue([
      makePlayer({ name: `Bob" onmouseover="alert(2)` }),
    ]);

    await notifyTournamentCompleted("t1");

    const html = sendEmailMock.mock.calls[0][0].html as string;
    expect(html).not.toContain(`Cup" onmouseover="alert(1)`);
    expect(html).not.toContain(`Bob" onmouseover="alert(2)`);
    expect(html).toContain("&quot;");
  });

  it("renders normal player and tournament names unchanged (no double-escaping)", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament({ name: "Spring Open 2026" }));
    dbMock.player.findMany.mockResolvedValue([
      makePlayer({ name: "Björk O'Connor-Müller", email: "bjork@x.com" }),
    ]);

    await notifyTournamentCompleted("t1");

    const html = sendEmailMock.mock.calls[0][0].html as string;
    // Straight-quote apostrophe/name text is HTML-escaped consistently
    // (escapeHtml also encodes plain apostrophes), so assert the exact
    // expected escaped form rather than raw containment.
    expect(html).toContain("Björk O&#39;Connor-Müller");
    expect(html).toContain("Spring Open 2026");
    expect(html).not.toContain("&amp;#39;"); // not double-escaped
  });
});

// notifyTournamentCompleted shares the exact isOptedOut/grouping logic with
// notifyRoundPublished (round-published.test.ts has "bundling" + "opt-out"
// describe blocks), but this file previously had zero coverage for either —
// dbMock.emailPreference.findMany was wired but never populated with an
// opt-out row, so `if (await isOptedOut(...)) continue;` was never exercised
// as true by any test in this file.
describe("notifyTournamentCompleted — opt-out", () => {
  it("skips a registrant who opted out of TOURNAMENT_COMPLETED", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([
      makePlayer({ email: "anna@x.com" }),
    ]);
    dbMock.emailPreference.findMany.mockResolvedValue([
      { email: "anna@x.com", kind: "TOURNAMENT_COMPLETED", optedOut: true },
    ]);

    await notifyTournamentCompleted("t1");

    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("master-kill (ALL) suppresses the tournament-completed email too", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([
      makePlayer({ email: "anna@x.com" }),
    ]);
    dbMock.emailPreference.findMany.mockResolvedValue([
      { email: "anna@x.com", kind: "ALL", optedOut: true },
    ]);

    await notifyTournamentCompleted("t1");

    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("does not let one opted-out registrant suppress a different registrant's email", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([
      makePlayer({ id: "p1", name: "Anna", email: "anna@x.com" }),
      makePlayer({ id: "p2", name: "Bob", email: "bob@x.com" }),
    ]);
    const allPrefs = [
      { email: "anna@x.com", kind: "TOURNAMENT_COMPLETED", optedOut: true },
    ];
    dbMock.emailPreference.findMany.mockImplementation(
      async ({ where }: { where: { email: { equals: string } } }) =>
        allPrefs.filter((p) => p.email.toLowerCase() === where.email.equals.toLowerCase()),
    );

    await notifyTournamentCompleted("t1");

    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    expect(sendEmailMock.mock.calls[0][0].to).toBe("bob@x.com");
  });
});

describe("notifyTournamentCompleted — bundling", () => {
  it("groups multiple linked players sharing one registrant email into one bundled email", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([
      makePlayer({ id: "p1", name: "Anna", email: "parent@x.com" }),
      makePlayer({ id: "p2", name: "Charlie", email: "parent@x.com" }),
    ]);

    await notifyTournamentCompleted("t1");

    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const html = sendEmailMock.mock.calls[0][0].html as string;
    expect(html).toContain("Anna");
    expect(html).toContain("Charlie");
    // one report link per bundled player
    expect((html.match(/<li>/g) ?? []).length).toBe(2);
  });

  // One mail per normalized email (trim + lowercase): a parent registering
  // two children with different casing or locales gets one mail.
  it("one mail per normalized email, listing all its players, in its most frequent locale", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([
      makePlayer({ id: "p1", name: "Anna", email: " Parent@X.com", preferredLocale: "en" }),
      makePlayer({ id: "p2", name: "Charlie", email: "parent@x.com", preferredLocale: "de" }),
      makePlayer({ id: "p3", name: "Dora", email: "PARENT@x.com ", preferredLocale: "en" }),
    ]);
    const { getEmailTranslations } = await import("@/lib/email/locale");
    vi.mocked(getEmailTranslations).mockClear();
    const result = await notifyTournamentCompleted("t1");
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const mail = sendEmailMock.mock.calls[0][0];
    expect(mail.to).toBe("parent@x.com");
    expect((mail.html.match(/<li>/g) ?? []).length).toBe(3);
    expect(vi.mocked(getEmailTranslations).mock.calls.every(([locale]) => locale === "en")).toBe(true);
    expect(dbMock.reminderSent.create).toHaveBeenCalledTimes(1);
    expect(dbMock.reminderSent.create.mock.calls[0][0].data.email).toBe("parent@x.com");
    expect(result).toEqual({ sent: 1, skipped: 0, failed: 0 });
  });

  it("a locale tie falls back to the default locale", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([
      makePlayer({ id: "p1", name: "Anna", email: "parent@x.com", preferredLocale: "en" }),
      makePlayer({ id: "p2", name: "Charlie", email: "parent@x.com", preferredLocale: "fr" }),
    ]);
    const { getEmailTranslations } = await import("@/lib/email/locale");
    vi.mocked(getEmailTranslations).mockClear();
    await notifyTournamentCompleted("t1");
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    expect(vi.mocked(getEmailTranslations).mock.calls.map(([locale]) => locale)).toContain("de");
    expect(vi.mocked(getEmailTranslations).mock.calls.every(([locale]) => locale === "de")).toBe(true);
  });

  it("an opt-out stored under another casing of the address still suppresses the mail", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([makePlayer({ email: "anna@x.com" })]);
    await notifyTournamentCompleted("t1");
    expect(dbMock.emailPreference.findMany.mock.calls[0][0].where.email).toEqual({
      equals: "anna@x.com",
      mode: "insensitive",
    });
  });

  it("includes a working unsubscribe link and the portal link (no login link left this hour)", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([makePlayer({ email: "anna@x.com" })]);

    await notifyTournamentCompleted("t1");

    const html = sendEmailMock.mock.calls[0][0].html as string;
    expect(html).toMatch(/href="[^"]*\/public\/email-preferences\?token=/);
    expect(html).toMatch(/href="[^"]*\/public\/tournaments\/test-cup\/portal"/);
  });
});

describe("notifyTournamentCompleted — who is mailed", () => {
  it("refuses a tournament that is not COMPLETED (reopened meanwhile)", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament({ status: "IN_PROGRESS" }));
    dbMock.player.findMany.mockResolvedValue([makePlayer()]);
    const result = await notifyTournamentCompleted("t1");
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, skipped: 0, failed: 0 });
  });

  it("refuses an unpublished (DRAFT) tournament: its portal and reports are not public", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament({ visibility: "DRAFT" }));
    dbMock.player.findMany.mockResolvedValue([makePlayer()]);
    const result = await notifyTournamentCompleted("t1");
    expect(dbMock.tournament.findUnique.mock.calls[0][0].select).toMatchObject({ visibility: true });
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(dbMock.reminderSent.create).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, skipped: 0, failed: 0 });
  });

  it("reads its recipients with completedMailRecipientsWhere", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([makePlayer()]);
    await notifyTournamentCompleted("t1");
    expect(dbMock.player.findMany.mock.calls[0][0].where).toEqual(completedMailRecipientsWhere("t1"));
  });
});

/**
 * Who the predicate selects, proven on data rather than on its spelling: an
 * in-memory evaluator of the Prisma where clause (equality, `not`, `OR`,
 * relation `some`) runs it over a small world per tournament type. The
 * individual types store games as Pairing rows (a bye: a white row without a
 * black player), the team types as BoardPairing rows of the board players.
 */
type Row = Record<string, unknown>;
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === "OR") return (cond as Row[]).some((w) => matches(row, w));
    const value = row[key];
    if (cond && typeof cond === "object" && !Array.isArray(cond)) {
      const c = cond as Row;
      if ("some" in c) return ((value as Row[] | undefined) ?? []).some((r) => matches(r, c.some as Row));
      if ("not" in c) return value !== c.not;
      if ("in" in c) return (c.in as unknown[]).includes(value);
      throw new Error(`matches: unsupported condition ${JSON.stringify(c)}`);
    }
    return value === cond;
  });
}

interface WorldPlayer {
  id: string;
  active: boolean;
  email: string | null;
  games: "none" | "game" | "bye" | "black";
}

/** One Player row with its relations, as the type stores its games. */
function playerRow(type: TournamentType, p: WorldPlayer): Row {
  const team = isTeamSystem(type);
  const white = p.games === "game" ? [{ blackPlayerId: "opp" }] : p.games === "bye" ? [{ blackPlayerId: null }] : [];
  const black = p.games === "black" ? [{ whitePlayerId: "opp" }] : [];
  return {
    id: p.id,
    tournamentId: "t1",
    active: p.active,
    email: p.email,
    name: p.id,
    preferredLocale: "de",
    // A team type pairs its board players on BoardPairing only (a bye is a
    // team bye, no board row for the player).
    whitePairings: team ? [] : white,
    blackPairings: team ? [] : black,
    whiteBoardPairings: team && p.games === "game" ? [{ blackPlayerId: "opp" }] : [],
    blackBoardPairings: team && p.games === "black" ? [{ whitePlayerId: "opp" }] : [],
  };
}

const WORLD: WorldPlayer[] = [
  { id: "active-no-game", active: true, email: "a@x.com", games: "none" },
  { id: "withdrawn-white-game", active: false, email: "b@x.com", games: "game" },
  { id: "withdrawn-black-game", active: false, email: "c@x.com", games: "black" },
  { id: "withdrawn-bye-only", active: false, email: "d@x.com", games: "bye" },
  { id: "withdrawn-no-game", active: false, email: "e@x.com", games: "none" },
  { id: "active-no-email", active: true, email: null, games: "game" },
];

describe("notifyTournamentCompleted — recipients, on data, all seven types", () => {
  it.each(TOURNAMENT_TYPES)("%s: the active players and the withdrawn players who played a game", async (type) => {
    const rows = WORLD.map((p) => playerRow(type, p));
    // A team type has no bye on a player's own Pairing rows.
    if (isTeamSystem(type)) expect(rows.every((r) => (r.whitePairings as Row[]).length === 0)).toBe(true);
    dbMock.tournament.findUnique.mockResolvedValue({ ...makeTournament(), type });
    dbMock.player.findMany.mockImplementation(async (args: { where: Row }) => rows.filter((r) => matches(r, args.where)));
    const result = await notifyTournamentCompleted("t1");
    const mailed = sendEmailMock.mock.calls.map(([m]) => (m as { to: string }).to).sort();
    expect(mailed).toEqual(["a@x.com", "b@x.com", "c@x.com"]);
    expect(result).toEqual({ sent: 3, skipped: 0, failed: 0 });
  });
});

describe("notifyTournamentCompleted — once per (tournament, email): claim, then send", () => {
  const KEY = { tournamentId: "t1", email: "anna@x.com", kind: "TOURNAMENT_COMPLETED" };

  it("claims the email (ReminderSent row) before the mail is sent", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([makePlayer({ email: "anna@x.com" })]);
    const result = await notifyTournamentCompleted("t1");
    expect(dbMock.reminderSent.create).toHaveBeenCalledWith({ data: KEY });
    expect(dbMock.reminderSent.create.mock.invocationCallOrder[0]).toBeLessThan(
      sendEmailMock.mock.invocationCallOrder[0],
    );
    expect(dbMock.reminderSent.deleteMany).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 1, skipped: 0, failed: 0 });
  });

  it("an email already claimed (unique violation: an earlier run, or the cron and the button at once) is skipped, not mailed", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([makePlayer({ email: "anna@x.com" })]);
    dbMock.reminderSent.create.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
    const result = await notifyTournamentCompleted("t1");
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, skipped: 1, failed: 0 });
  });

  it("an opted-out email counts as skipped and is not claimed", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([makePlayer({ email: "anna@x.com" })]);
    dbMock.emailPreference.findMany.mockResolvedValue([
      { email: "anna@x.com", kind: "TOURNAMENT_COMPLETED", optedOut: true },
    ]);
    expect(await notifyTournamentCompleted("t1")).toEqual({ sent: 0, skipped: 1, failed: 0 });
    expect(dbMock.reminderSent.create).not.toHaveBeenCalled();
  });

  it("a failed send releases the claim (the next run retries) and does not stop the other recipients", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([
      makePlayer({ id: "p1", email: "anna@x.com" }),
      makePlayer({ id: "p2", name: "Bob", email: "bob@x.com" }),
    ]);
    sendEmailMock.mockRejectedValueOnce(new Error("smtp down"));
    const result = await notifyTournamentCompleted("t1");
    expect(sendEmailMock).toHaveBeenCalledTimes(2);
    expect(dbMock.reminderSent.create).toHaveBeenCalledTimes(2);
    expect(dbMock.reminderSent.deleteMany).toHaveBeenCalledTimes(1);
    expect(dbMock.reminderSent.deleteMany).toHaveBeenCalledWith({ where: KEY });
    expect(result).toEqual({ sent: 1, skipped: 0, failed: 1 });
  });
});

describe("notifyTournamentCompleted — the portal link", () => {
  // The mail is forwarded, archived and read on shared devices: it carries no
  // login. It links to the tournament's portal page, where the recipient
  // asks for their own sign-in link (the email is not in the URL).
  it("embeds no login token: the plain portal page, never a portal/verify link", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([makePlayer({ email: "anna@x.com" })]);
    createMagicLinkTokenMock.mockResolvedValue({ token: "tok123" });
    await notifyTournamentCompleted("t1");
    expect(createMagicLinkTokenMock).not.toHaveBeenCalled();
    const html = sendEmailMock.mock.calls[0][0].html as string;
    expect(html).toMatch(/href="[^"]*\/public\/tournaments\/test-cup\/portal"/);
    expect(html).not.toContain("portal/verify");
    expect(html).not.toContain("anna%40x.com");
    expect(html).not.toContain("report.pdf");
  });

  it("tells the recipient to ask for a sign-in link on the portal page", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([makePlayer()]);
    await notifyTournamentCompleted("t1");
    const html = sendEmailMock.mock.calls[0][0].html as string;
    expect(html).toContain("signInHint");
  });

  it("a tournament without a slug links to the portal by id", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament({ publicSlug: null }));
    dbMock.player.findMany.mockResolvedValue([makePlayer()]);
    await notifyTournamentCompleted("t1");
    const html = sendEmailMock.mock.calls[0][0].html as string;
    expect(html).toMatch(/href="[^"]*\/public\/tournaments\/t1\/portal"/);
  });
});

// Every mail sent is audited like the tournament reminders
// (SYSTEM_REMINDER_SENT under the system actor, the address hashed), whoever
// started the run: the cron or the arbiter's button.
describe("notifyTournamentCompleted — audit", () => {
  it("audits each sent mail, not a skipped or failed one", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([
      makePlayer({ id: "p1", email: "anna@x.com" }),
      makePlayer({ id: "p2", name: "Ben", email: "anna@x.com" }),
      makePlayer({ id: "p3", name: "Bob", email: "bob@x.com" }),
      makePlayer({ id: "p4", name: "Cleo", email: "cleo@x.com" }),
    ]);
    dbMock.reminderSent.create.mockImplementation(async ({ data }: { data: { email: string } }) => {
      if (data.email === "cleo@x.com") throw Object.assign(new Error("unique"), { code: "P2002" });
      return {};
    });
    sendEmailMock.mockImplementation(async ({ to }: { to: string }) => {
      if (to === "bob@x.com") throw new Error("smtp down");
      return { response: "250 OK" };
    });
    await notifyTournamentCompleted("t1");
    expect(logAuditMock).toHaveBeenCalledTimes(1);
    expect(logAuditMock).toHaveBeenCalledWith({
      tournamentId: "t1",
      actor: { kind: "SYSTEM", label: "tournament-completed-mail" },
      type: "SYSTEM_REMINDER_SENT",
      meta: { kind: "TOURNAMENT_COMPLETED", emailHash: "h(anna@x.com)", playerCount: 2 },
    });
  });

  it("a failing audit write does not turn a sent mail into a failure", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(makeTournament());
    dbMock.player.findMany.mockResolvedValue([makePlayer()]);
    logAuditMock.mockRejectedValueOnce(new Error("audit down"));
    expect(await notifyTournamentCompleted("t1")).toEqual({ sent: 1, skipped: 0, failed: 0 });
    expect(dbMock.reminderSent.deleteMany).not.toHaveBeenCalled();
  });
});
