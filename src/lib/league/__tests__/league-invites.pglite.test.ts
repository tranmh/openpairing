/**
 * Invitations of team officials and club admins after the Phase 5 review
 * (docs/plans/team-leagues.md, "Phase 5 review fixes"), on a real Prisma
 * client over PGlite with every guard and route real (only the session and
 * the mail transport are mocked):
 * - M7: an invitation is bound to the invited address — a signed-in account
 *   of another address is refused (the invited address masked, the account in
 *   use named); a new account must name the invited address; every acceptance
 *   writes an audit row and mails the inviter once;
 * - m6: the account is created in the transaction that stamps the invitation
 *   (a lost race leaves no account), and the admins hear of the registration;
 * - m3: removing a club admin revokes the invitations they sent;
 * - m4: the club officials routes write audit rows;
 * - m5: the invitation limits per address and per inviter (one inviter cannot
 *   use up an address's quota for the others);
 * - m8: the club's creator manages the club's admins only while it has none,
 *   and never a team's officials;
 * - two acceptances at once, the acceptance rate limit, `alreadyOfficial`, a
 *   team deleted after the invitation.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-invites-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string; email: string; name: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));
// The English messages, formatted with their parameters: the refusal and the
// inviter's mail must name what they promise (the global mock returns keys).
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("use-intl/core");
  const en = (await import("../../../../messages/en.json")).default;
  return {
    getTranslations: vi.fn(async (arg?: string | { namespace?: string }) => {
      const namespace = typeof arg === "string" ? arg : arg?.namespace;
      return createTranslator({ locale: "en", messages: en, namespace: namespace as never });
    }),
    getLocale: vi.fn(async () => "en"),
    getMessages: vi.fn(async () => en),
    getRequestConfig: vi.fn((fn: unknown) => fn),
  };
});
const mails = vi.hoisted(() => [] as { to: string; subject: string; html: string }[]);
vi.mock("@/lib/email", async (orig) => ({
  ...(await orig<typeof import("@/lib/email")>()),
  sendEmail: vi.fn(async (m: { to: string; subject: string; html: string }) => {
    mails.push({ to: m.to, subject: m.subject, html: m.html });
    return true;
  }),
}));
const registered = vi.hoisted(() => [] as { email: string; role: string }[]);
vi.mock("@/lib/notify/notify-user-registered", () => ({
  notifyUserRegistered: vi.fn(async (input: { email: string; role: string }) => {
    registered.push({ email: input.email, role: input.role });
  }),
}));

const { db } = await import("@/lib/db");
const teamOfficialsRoute = await import("@/app/api/league/teams/[teamId]/officials/route");
const clubOfficialsRoute = await import("@/app/api/league/clubs/[id]/officials/route");
const clubOfficialRoute = await import("@/app/api/league/clubs/[id]/officials/[officialId]/route");
const clubInviteRoute = await import("@/app/api/league/clubs/[id]/officials/invites/[inviteId]/route");
const acceptRoute = await import("@/app/api/league/invites/accept/route");
const { LEAGUE_INVITES_PER_HOUR, LEAGUE_INVITES_PER_INVITER_HOUR } = await import("@/lib/invite-token");
const { maskEmail } = await import("@/lib/league/officials");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

let ipCounter = 0;
/** A request from its own address (the acceptance limit counts per IP). */
const req = (method: string, body?: unknown, ip = `10.0.0.${++ipCounter}`) =>
  new Request("http://localhost/x", {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async (res: Response) => res.json();

const users: Record<string, { id: string; role: string; email: string; name: string }> = {};
const as = (key: string | null) => {
  actor.session = key ? { user: { ...users[key] } } : null;
};
const teams: Record<string, string> = {};
const clubs: Record<string, string> = {};
let divisionId = "";

const lastToken = () => decodeURIComponent(/\/league\/invite\/([^"'<\s]+)/.exec(mails.filter((m) => /\/league\/invite\//.test(m.html)).at(-1)!.html)![1]);
const inviteTeam = (team: string, email: string, role = "CAPTAIN") =>
  teamOfficialsRoute.POST(req("POST", { email, role }), { params: Promise.resolve({ teamId: teams[team] }) });
const inviteClub = (club: string, email: string) =>
  clubOfficialsRoute.POST(req("POST", { email, role: "CLUB_ADMIN" }), { params: Promise.resolve({ id: clubs[club] }) });
const accept = (body: unknown, ip?: string) => acceptRoute.POST(req("POST", body, ip));

beforeAll(async () => {
  for (const [key, role] of [
    ["director", "ARBITER"],
    ["otherDirector", "ARBITER"],
    ["clubCreator", "ARBITER"],
    ["capA", "PLAYER"],
    ["stranger", "PLAYER"],
    ["adminA", "PLAYER"],
    ["adminA2", "PLAYER"],
  ] as const) {
    const u = await db.user.create({ data: { email: `${key.toLowerCase()}@example.org`, name: key, role } });
    users[key] = { id: u.id, role, email: u.email, name: key };
  }
  const season = await db.event.create({ data: { name: "Season", publicSlug: "season-inv", createdById: users.director.id, kind: "LEAGUE_SEASON" } });
  divisionId = (
    await db.tournament.create({
      data: { name: "Division", publicSlug: "division-inv", type: "RR_TEAM", rounds: 3, boardCount: 4, createdById: users.director.id, eventId: season.id, leagueLineups: true },
    })
  ).id;
  // Club A is created by another organizer (clubCreator); the director links his team to it.
  clubs.A = (await db.leagueClub.create({ data: { name: "Club A", createdById: users.clubCreator.id } })).id;
  clubs.B = (await db.leagueClub.create({ data: { name: "Club B", createdById: users.clubCreator.id } })).id;
  teams.A = (await db.team.create({ data: { tournamentId: divisionId, name: "Club A", startingRank: 1, leagueClubId: clubs.A, clubTeamNumber: 1, clubAdminsDelegated: true } })).id;
  teams.B = (await db.team.create({ data: { tournamentId: divisionId, name: "Club B", startingRank: 2, leagueClubId: clubs.B, clubTeamNumber: 1, clubAdminsDelegated: true } })).id;
  teams.Gone = (await db.team.create({ data: { tournamentId: divisionId, name: "Gone", startingRank: 3 } })).id;
  await db.teamOfficial.create({ data: { userId: users.capA.id, teamId: teams.A, role: "CAPTAIN" } });
  await db.clubOfficial.create({ data: { userId: users.adminA.id, clubId: clubs.A, role: "CLUB_ADMIN" } });
}, 120_000);

describe("M7: an invitation is bound to the invited address", () => {
  test("a signed-in account of another address is refused: the invited address masked, the account named", async () => {
    as("director");
    expect((await inviteTeam("A", "deputy.anna@example.org", "DEPUTY")).status).toBe(201);
    const token = lastToken();
    as("stranger");
    const res = await accept({ token });
    expect(res.status).toBe(403);
    const body = await json(res);
    expect(body.code).toBe("inviteOtherAccount");
    expect(body.invited).toBe(maskEmail("deputy.anna@example.org"));
    expect(body.account).toBe("stranger@example.org");
    expect(JSON.stringify(body)).not.toContain("deputy.anna@");
    expect(body.error).toContain(maskEmail("deputy.anna@example.org"));
    expect(body.error).toContain("stranger@example.org");
    expect(await db.teamOfficial.count({ where: { userId: users.stranger.id } })).toBe(0);
    // The invitation stays open for the invited address.
    const row = await db.leagueInvite.findFirstOrThrow({ where: { email: "deputy.anna@example.org" } });
    expect(row.acceptedAt).toBeNull();
  });

  test("the address compares normalized: another case is the same address", async () => {
    as("director");
    expect((await inviteTeam("A", "Stranger@Example.org", "MAIL_RECIPIENT")).status).toBe(201);
    const token = lastToken();
    as("stranger");
    const res = await accept({ token });
    expect(res.status).toBe(200);
    expect(await db.teamOfficial.count({ where: { userId: users.stranger.id, teamId: teams.A, role: "MAIL_RECIPIENT" } })).toBe(1);
  });

  test("a new account names the invited address; another address is refused, nothing is created", async () => {
    as("director");
    expect((await inviteTeam("A", "new.captain@example.org", "DEPUTY")).status).toBe(201);
    const token = lastToken();
    as(null);
    const wrong = await accept({ token, account: { name: "Mallory", email: "mallory@example.org", password: "correct horse" } });
    expect(wrong.status).toBe(400);
    expect((await json(wrong)).code).toBe("inviteEmailMismatch");
    expect(await db.user.count({ where: { email: "mallory@example.org" } })).toBe(0);
    const ok = await accept({ token, account: { name: "New Captain", email: "New.Captain@example.org", password: "correct horse" } });
    expect(ok.status).toBe(200);
    expect((await json(ok)).created).toBe(true);
    const user = await db.user.findFirstOrThrow({ where: { email: "new.captain@example.org" } });
    expect(user.role).toBe("PLAYER");
    // m6: the admins hear of the new account, as after the registration form.
    expect(registered).toContainEqual({ email: "new.captain@example.org", role: "PLAYER" });
  });

  test("every acceptance writes an audit row with the accepting user and mails the inviter once", async () => {
    mails.length = 0;
    as("director");
    expect((await inviteTeam("A", "capa@example.org", "DEPUTY")).status).toBe(201);
    const token = lastToken();
    const invite = await db.leagueInvite.findFirstOrThrow({ where: { email: "capa@example.org", teamRole: "DEPUTY" } });
    as("capA");
    expect((await accept({ token })).status).toBe(200);
    const audit = await db.tournamentAuditEvent.findMany({ where: { tournamentId: divisionId, entityType: "team", entityId: teams.A } });
    const accepted = audit.filter((a) => (a.payload as { meta?: { official?: string } }).meta?.official === "accepted");
    expect(accepted.length).toBeGreaterThan(0);
    const last = accepted.at(-1)!;
    expect(last.actorUserId).toBe(users.capA.id);
    expect((last.payload as { meta: Record<string, unknown> }).meta).toMatchObject({ official: "accepted", role: "DEPUTY", inviteId: invite.id });
    const toInviter = mails.filter((m) => m.to === "director@example.org");
    expect(toInviter).toHaveLength(1);
    expect(toInviter[0].html).toContain("capA");
  });

  test("the inviter re-issues to another address; the first link then is revoked by hand and stops working", async () => {
    as("director");
    expect((await inviteTeam("B", "wrong.person@example.org")).status).toBe(201);
    const first = lastToken();
    const row = await db.leagueInvite.findFirstOrThrow({ where: { email: "wrong.person@example.org" } });
    expect((await inviteTeam("B", "right.person@example.org")).status).toBe(201);
    const teamInviteRoute = await import("@/app/api/league/teams/[teamId]/officials/invites/[inviteId]/route");
    expect((await teamInviteRoute.DELETE(req("DELETE"), { params: Promise.resolve({ teamId: teams.B, inviteId: row.id }) })).status).toBe(200);
    as(null);
    expect((await json(await accept({ token: first }))).code).toBe("inviteRevoked");
  });
});

describe("m6: no orphan account", () => {
  test("two acceptances at once: one wins, the loser leaves no account behind", async () => {
    as("director");
    expect((await inviteTeam("B", "race@example.org", "MAIL_RECIPIENT")).status).toBe(201);
    const token = lastToken();
    as(null);
    const [a, b] = await Promise.all([
      accept({ token, account: { name: "Race One", email: "race@example.org", password: "correct horse" } }),
      accept({ token, account: { name: "Race Two", email: "race@example.org", password: "correct horse" } }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, expect.any(Number)].sort());
    expect([a.status, b.status].filter((s) => s === 200)).toHaveLength(1);
    expect(await db.user.count({ where: { email: "race@example.org" } })).toBe(1);
    const user = await db.user.findFirstOrThrow({ where: { email: "race@example.org" } });
    expect(await db.teamOfficial.count({ where: { userId: user.id } })).toBe(1);
  });

  test("a revoked invitation creates no account", async () => {
    as("director");
    expect((await inviteTeam("B", "late.revoke@example.org", "MAIL_RECIPIENT")).status).toBe(201);
    const token = lastToken();
    await db.leagueInvite.updateMany({ where: { email: "late.revoke@example.org" }, data: { revokedAt: new Date() } });
    as(null);
    expect((await accept({ token, account: { name: "Late", email: "late.revoke@example.org", password: "correct horse" } })).status).toBe(410);
    expect(await db.user.count({ where: { email: "late.revoke@example.org" } })).toBe(0);
  });
});

describe("other acceptance paths", () => {
  test("alreadyOfficial: the same grant is refused at invitation time", async () => {
    as("director");
    const res = await inviteTeam("A", "capa@example.org", "CAPTAIN");
    expect(res.status).toBe(409);
    expect((await json(res)).code).toBe("alreadyOfficial");
  });

  test("a team deleted after the invitation: the link is void (404)", async () => {
    as("director");
    expect((await inviteTeam("Gone", "gone@example.org", "CAPTAIN")).status).toBe(201);
    const token = lastToken();
    await db.team.delete({ where: { id: teams.Gone } });
    as(null);
    const res = await accept({ token, account: { name: "Gone", email: "gone@example.org", password: "correct horse" } });
    expect(res.status).toBe(404);
    expect((await json(res)).code).toBe("inviteNotFound");
    expect(await db.user.count({ where: { email: "gone@example.org" } })).toBe(0);
  });

  test("the acceptance limit: 10 tries per IP in 15 minutes", async () => {
    as(null);
    const ip = "192.0.2.77";
    for (let i = 0; i < 10; i++) {
      expect((await accept({ token: `not-a-real-token-but-long-${i}` }, ip)).status).toBe(404);
    }
    const res = await accept({ token: "not-a-real-token-but-long-x" }, ip);
    expect(res.status).toBe(429);
    expect((await json(res)).code).toBe("inviteRateLimited");
  });
});

describe("m5: invitation limits", () => {
  test("per address and inviter: one inviter's invitations do not use up the address for another inviter", async () => {
    as("director");
    for (let i = 0; i < LEAGUE_INVITES_PER_HOUR; i++) expect((await inviteTeam("B", "victim@example.org", "MAIL_RECIPIENT")).status).toBe(201);
    const capped = await inviteTeam("B", "victim@example.org", "MAIL_RECIPIENT");
    expect(capped.status).toBe(429);
    expect((await json(capped)).code).toBe("inviteRateLimited");
    // The admin of club A still invites the same address (to his own team).
    as("adminA");
    expect((await inviteTeam("A", "victim@example.org", "MAIL_RECIPIENT")).status).toBe(201);
  });

  test("per inviter: at most LEAGUE_INVITES_PER_INVITER_HOUR an hour, whatever the addresses", async () => {
    as("adminA");
    const already = await db.leagueInvite.count({ where: { invitedById: users.adminA.id } });
    for (let i = already; i < LEAGUE_INVITES_PER_INVITER_HOUR; i++) {
      expect((await inviteTeam("A", `bulk${i}@example.org`, "MAIL_RECIPIENT")).status).toBe(201);
    }
    const res = await inviteTeam("A", "one-too-many@example.org", "MAIL_RECIPIENT");
    expect(res.status).toBe(429);
    expect((await json(res)).code).toBe("inviteInviterRateLimited");
    await db.leagueInvite.deleteMany({ where: { invitedById: users.adminA.id } });
  });
});

describe("m8: the club's creator", () => {
  test("never manages a team's officials", async () => {
    as("clubCreator");
    expect((await inviteTeam("A", "creator-pick@example.org")).status).toBe(403);
    expect((await teamOfficialsRoute.GET(req("GET"), { params: Promise.resolve({ teamId: teams.A }) })).status).toBe(403);
  });

  test("invites no club admin, not even the first one (final review B3)", async () => {
    as("clubCreator");
    for (const club of ["A", "B"] as const) {
      const refused = await inviteClub(club, `creator-pick-${club}@example.org`);
      expect(refused.status).toBe(403);
      expect((await json(refused)).code).toBe("clubAdminsByAdmins");
    }
  });
});

describe("m3 / m4: club admins", () => {
  test("removing a club admin revokes the invitations they sent; every step is audited", async () => {
    await db.clubOfficial.create({ data: { userId: users.adminA2.id, clubId: clubs.A, role: "CLUB_ADMIN" } });
    as("adminA2");
    expect((await inviteClub("A", "pending-admin@example.org")).status).toBe(201);
    expect((await inviteTeam("A", "pending-captain@example.org", "DEPUTY")).status).toBe(201);
    const pendingTokens = await db.leagueInvite.findMany({ where: { invitedById: users.adminA2.id, acceptedAt: null, revokedAt: null } });
    expect(pendingTokens).toHaveLength(2);
    as("adminA");
    const official = await db.clubOfficial.findFirstOrThrow({ where: { userId: users.adminA2.id, clubId: clubs.A } });
    const res = await clubOfficialRoute.DELETE(req("DELETE"), { params: Promise.resolve({ id: clubs.A, officialId: official.id }) });
    expect(res.status).toBe(200);
    expect((await json(res)).revokedInvites).toBe(2);
    expect(await db.leagueInvite.count({ where: { invitedById: users.adminA2.id, revokedAt: null, acceptedAt: null } })).toBe(0);
    const audit = await db.adminAuditEvent.findMany({ where: { type: "USER_UPDATED" }, orderBy: { createdAt: "asc" } });
    const kinds = audit.map((a) => (a.payload as { leagueClubOfficial?: string }).leagueClubOfficial).filter(Boolean);
    expect(kinds).toEqual(expect.arrayContaining(["invited", "removed"]));
    const removed = audit.find((a) => (a.payload as { leagueClubOfficial?: string }).leagueClubOfficial === "removed")!;
    expect(removed.actorUserId).toBe(users.adminA.id);
    expect(removed.targetUserId).toBe(users.adminA2.id);
  });

  test("club invitations of another club are not revoked through this club (404)", async () => {
    // An open club-B invitation (written directly: the club's creator no longer invites, final review B3).
    const inviteB = await db.leagueInvite.create({
      data: { tokenHash: "b3-club-b-invite", email: "club-b-admin@example.org", clubId: clubs.B, clubRole: "CLUB_ADMIN", invitedById: users.clubCreator.id, expiresAt: new Date(Date.now() + 86_400_000) },
    });
    as("adminA");
    const res = await clubInviteRoute.DELETE(req("DELETE"), { params: Promise.resolve({ id: clubs.A, inviteId: inviteB.id }) });
    expect(res.status).toBe(404);
    expect((await db.leagueInvite.findUniqueOrThrow({ where: { id: inviteB.id } })).revokedAt).toBeNull();
  });

  test("a club-admin acceptance is audited and mails the inviter", async () => {
    mails.length = 0;
    as("adminA");
    expect((await inviteClub("A", "stranger@example.org")).status).toBe(201);
    const token = lastToken();
    as("stranger");
    expect((await accept({ token })).status).toBe(200);
    const audit = await db.adminAuditEvent.findMany({ where: { type: "USER_UPDATED", targetUserId: users.stranger.id } });
    expect(audit.some((a) => (a.payload as { leagueClubOfficial?: string }).leagueClubOfficial === "accepted")).toBe(true);
    expect(mails.filter((m) => m.to === "admina@example.org")).toHaveLength(1);
  });
});

describe("final review M2: an account pre-registered under the invited address", () => {
  const captainTeamRoute = import("@/app/api/league/teams/[teamId]/officials/route");

  test("no grant into an unconfirmed password account; after the owner's reset only sessions signed in later hold it", async () => {
    // Someone registered the captain's address with a password of his own and stays signed in.
    const squatter = await db.user.create({ data: { email: "victim.captain@example.org", name: "Squatter", role: "ARBITER", passwordHash: "x" } });
    const attackerSession = { user: { id: squatter.id, role: "ARBITER", email: squatter.email, name: "Squatter", signedInAt: Date.now() - 60_000 } };
    as("director");
    expect((await inviteTeam("A", "victim.captain@example.org", "DEPUTY")).status).toBe(201);
    const token = lastToken();

    // Signed out or in: the unconfirmed account takes no grant.
    as(null);
    let res = await accept({ token });
    expect(res.status).toBe(409);
    expect((await json(res)).code).toBe("inviteConfirmAddress");
    actor.session = attackerSession;
    res = await accept({ token });
    expect(res.status).toBe(409);
    expect((await json(res)).code).toBe("inviteConfirmAddress");
    expect(await db.teamOfficial.count({ where: { userId: squatter.id } })).toBe(0);

    // The address owner resets the password through the mailed link.
    const confirmedAt = new Date();
    await db.user.update({ where: { id: squatter.id }, data: { passwordHash: "y", addressConfirmedAt: confirmedAt } });
    // The squatter's older session cannot accept…
    actor.session = attackerSession;
    res = await accept({ token });
    expect(res.status).toBe(401);
    expect((await json(res)).code).toBe("officialSessionStale");
    // …the owner, signed in after the reset, does.
    const ownerSession = { user: { ...attackerSession.user, signedInAt: confirmedAt.getTime() + 1000 } };
    actor.session = ownerSession;
    res = await accept({ token });
    expect(res.status).toBe(200);
    expect(await db.teamOfficial.count({ where: { userId: squatter.id, teamId: teams.A } })).toBe(1);

    // The grant does not serve the squatter's older session.
    const { GET } = await captainTeamRoute;
    actor.session = attackerSession;
    const stale = await GET(req("GET"), { params: Promise.resolve({ teamId: teams.A }) });
    expect(stale.status).toBe(401);
    expect((await json(stale)).code).toBe("officialSessionStale");
    actor.session = ownerSession;
    expect((await GET(req("GET"), { params: Promise.resolve({ teamId: teams.A }) })).status).toBe(200);
  });

  test("an account created through the invitation is confirmed at once", async () => {
    as("director");
    expect((await inviteTeam("A", "brand.new@example.org", "MAIL_RECIPIENT")).status).toBe(201);
    as(null);
    const res = await accept({ token: lastToken(), account: { name: "Brand New", email: "brand.new@example.org", password: "a-long-password-1" } });
    expect(res.status).toBe(200);
    expect((await db.user.findUniqueOrThrow({ where: { email: "brand.new@example.org" } })).addressConfirmedAt).not.toBeNull();
  });
});
