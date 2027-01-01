/**
 * The scoped grants of Phase 5 (docs/plans/team-leagues.md): the team-official
 * and club-official guards and the officials / invitation routes, on a real
 * Prisma client over PGlite with every guard real (only the session is
 * mocked):
 * - `requireTeamOfficialAccess`: own team yes, another team no, a READ_ONLY
 *   arbiter (a foreign arbiter of the division) no, the division's director
 *   not by this guard (the director has the arbiter routes);
 * - `requireClubOfficialAccess`: own club yes, another club no, the manage
 *   tier only reading (`allowManagers`);
 * - inviting: the director, the admin of the team's club; never another
 *   club's admin, a foreign arbiter or a captain; the team's officials see
 *   the names, never the addresses;
 * - an invitation: hashed at rest, single use, expiring, revocable; accepting
 *   creates an account or links the signed-in one;
 * - API tokens: granting / revoking is destructive, accepting cookie-only.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-officials-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string; email: string; name: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));
const mails = vi.hoisted(() => [] as { to: string; html: string }[]);
vi.mock("@/lib/email", async (orig) => ({
  ...(await orig<typeof import("@/lib/email")>()),
  sendEmail: vi.fn(async (m: { to: string; html: string }) => {
    mails.push({ to: m.to, html: m.html });
    return true;
  }),
}));

const { db } = await import("@/lib/db");
const { requireTeamOfficialAccess, requireClubOfficialAccess } = await import("@/lib/auth-helpers");
const teamOfficialsRoute = await import("@/app/api/league/teams/[teamId]/officials/route");
const teamOfficialRoute = await import("@/app/api/league/teams/[teamId]/officials/[officialId]/route");
const teamInviteRoute = await import("@/app/api/league/teams/[teamId]/officials/invites/[inviteId]/route");
const clubOfficialsRoute = await import("@/app/api/league/clubs/[id]/officials/route");
const acceptRoute = await import("@/app/api/league/invites/accept/route");
const { classifyApiRequest } = await import("@/lib/api-token/scope");
const { leagueInviteTokenHash } = await import("@/lib/invite-token");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const req = (method: string, body?: unknown) =>
  new Request("http://localhost/x", {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async (res: Response) => (res.status === 204 ? null : res.json());

const users: Record<string, { id: string; role: string; email: string; name: string }> = {};
const as = (key: string | null) => {
  actor.session = key ? { user: { ...users[key] } } : null;
};
const teams: Record<string, string> = {};
const clubs: Record<string, string> = {};
let divisionId = "";

/** The token of the last invitation mail (the link `/league/invite/<token>`). */
const lastToken = () => decodeURIComponent(/\/league\/invite\/([^"'<\s]+)/.exec(mails.at(-1)!.html)![1]);

beforeAll(async () => {
  for (const [key, role] of [
    ["director", "ARBITER"],
    ["foreign", "ARBITER"],
    ["capA", "PLAYER"],
    ["capB", "PLAYER"],
    ["adminA", "PLAYER"],
    ["adminB", "PLAYER"],
  ] as const) {
    const u = await db.user.create({ data: { email: `${key.toLowerCase()}@example.org`, name: key, role } });
    users[key] = { id: u.id, role, email: u.email, name: key };
  }
  const season = await db.event.create({ data: { name: "Season", publicSlug: "season-off", createdById: users.director.id, kind: "LEAGUE_SEASON" } });
  divisionId = (
    await db.tournament.create({
      data: { name: "Division", publicSlug: "division-off", type: "SWISS_TEAM", rounds: 5, boardCount: 4, createdById: users.director.id, eventId: season.id, leagueLineups: true },
    })
  ).id;
  for (const [i, k] of ["A", "B"].entries()) {
    clubs[k] = (await db.leagueClub.create({ data: { name: `Club ${k}`, createdById: users.director.id } })).id;
    teams[k] = (await db.team.create({ data: { tournamentId: divisionId, name: `Club ${k}`, startingRank: i + 1, leagueClubId: clubs[k], clubTeamNumber: 1, clubAdminsDelegated: true } })).id;
  }
  await db.teamOfficial.createMany({
    data: [
      { userId: users.capA.id, teamId: teams.A, role: "CAPTAIN" },
      { userId: users.capB.id, teamId: teams.B, role: "CAPTAIN" },
    ],
  });
  await db.clubOfficial.createMany({
    data: [
      { userId: users.adminA.id, clubId: clubs.A, role: "CLUB_ADMIN" },
      { userId: users.adminB.id, clubId: clubs.B, role: "CLUB_ADMIN" },
    ],
  });
}, 120_000);

const status = (r: object) => ("error" in r && r.error ? (r.error as Response).status : 200);

describe("requireTeamOfficialAccess", () => {
  test("own team yes; another team, a READ_ONLY arbiter and the director (not an official) no", async () => {
    as("capA");
    expect(status(await requireTeamOfficialAccess(teams.A))).toBe(200);
    expect(status(await requireTeamOfficialAccess(teams.B))).toBe(403);
    as("foreign");
    expect(status(await requireTeamOfficialAccess(teams.A))).toBe(403);
    as("director");
    expect(status(await requireTeamOfficialAccess(teams.A))).toBe(403);
    as(null);
    expect(status(await requireTeamOfficialAccess(teams.A))).toBe(401);
  });

  test("a mail recipient only where the route allows it", async () => {
    await db.teamOfficial.create({ data: { userId: users.adminA.id, teamId: teams.A, role: "MAIL_RECIPIENT" } });
    as("adminA");
    expect(status(await requireTeamOfficialAccess(teams.A))).toBe(403);
    expect(status(await requireTeamOfficialAccess(teams.A, { roles: ["MAIL_RECIPIENT"] }))).toBe(200);
    await db.teamOfficial.deleteMany({ where: { userId: users.adminA.id } });
  });

  test("an individual tournament has no team officials (404)", async () => {
    as("capA");
    expect(status(await requireTeamOfficialAccess("no-such-team"))).toBe(404);
  });
});

describe("requireClubOfficialAccess", () => {
  test("own club yes; another club no; every account reads with allowManagers, and only reads", async () => {
    as("adminA");
    expect(status(await requireClubOfficialAccess(clubs.A))).toBe(200);
    expect(status(await requireClubOfficialAccess(clubs.B))).toBe(403);
    as("foreign");
    expect(status(await requireClubOfficialAccess(clubs.A))).toBe(403);
    expect(status(await requireClubOfficialAccess(clubs.A, { allowOwner: true }))).toBe(403);
    const reader = await requireClubOfficialAccess(clubs.A, { allowManagers: true });
    expect(reader).toMatchObject({ via: "reader" });
    as("capA");
    expect(await requireClubOfficialAccess(clubs.A, { allowManagers: true })).toMatchObject({ via: "reader" });
    as("director");
    expect(await requireClubOfficialAccess(clubs.A, { allowOwner: true })).toMatchObject({ via: "owner" });
  });
});

describe("inviting team officials", () => {
  const invite = (team: string, email: string, role = "CAPTAIN") => teamOfficialsRoute.POST(req("POST", { email, role }), { params: Promise.resolve({ teamId: teams[team] }) });

  test("the director and the club's admin invite; another club's admin, a foreign arbiter and a captain do not", async () => {
    as("foreign");
    expect((await invite("A", "x1@example.org")).status).toBe(403);
    as("adminB");
    expect((await invite("A", "x1@example.org")).status).toBe(403);
    as("capA");
    expect((await invite("A", "x1@example.org")).status).toBe(403);
    as("adminA");
    expect((await invite("A", "deputy-a@example.org", "DEPUTY")).status).toBe(201);
    as("director");
    expect((await invite("B", "new-b@example.org", "MAIL_RECIPIENT")).status).toBe(201);
    expect(mails.at(-1)!.to).toBe("new-b@example.org");
  });

  test("the token is hashed at rest; the address is held normalized", async () => {
    const token = lastToken();
    const row = await db.leagueInvite.findFirstOrThrow({ where: { email: "new-b@example.org" } });
    expect(row.tokenHash).toBe(leagueInviteTokenHash(token));
    expect(JSON.stringify(row)).not.toContain(token);
  });

  test("a team official sees the names, never the addresses; the director sees them", async () => {
    as("capA");
    const own = await json(await teamOfficialsRoute.GET(req("GET"), { params: Promise.resolve({ teamId: teams.A }) }));
    expect(own.canManage).toBe(false);
    expect(own.officials.every((o: { email: string | null }) => o.email === null)).toBe(true);
    expect(JSON.stringify(own)).not.toMatch(/@example\.org/);
    as("capB");
    expect((await teamOfficialsRoute.GET(req("GET"), { params: Promise.resolve({ teamId: teams.A }) })).status).toBe(403);
    as("director");
    const full = await json(await teamOfficialsRoute.GET(req("GET"), { params: Promise.resolve({ teamId: teams.A }) }));
    expect(full.canManage).toBe(true);
    expect(full.officials[0].email).toBe("capa@example.org");
  });

  test("accepting creates an account: single use", async () => {
    const token = lastToken();
    as(null);
    const missing = await acceptRoute.POST(req("POST", { token }));
    expect((await json(missing)).code).toBe("inviteAccountMissing");
    // Review M7: a new account types the invited address (the page shows it masked).
    const ok = await acceptRoute.POST(req("POST", { token, account: { name: "New B", email: "new-b@example.org", password: "correct horse" } }));
    expect(ok.status).toBe(200);
    expect((await json(ok)).created).toBe(true);
    const user = await db.user.findFirstOrThrow({ where: { email: "new-b@example.org" } });
    expect(user.role).toBe("ARBITER");
    expect(await db.teamOfficial.count({ where: { userId: user.id, teamId: teams.B, role: "MAIL_RECIPIENT" } })).toBe(1);
    const again = await acceptRoute.POST(req("POST", { token, account: { name: "X", email: "new-b@example.org", password: "correct horse" } }));
    expect(again.status).toBe(410);
    expect((await json(again)).code).toBe("inviteUsed");
  });

  test("an account of the address: sign in first; signed in, the grant goes to that account", async () => {
    as("director");
    expect((await invite("A", "capb@example.org", "DEPUTY")).status).toBe(201);
    const token = lastToken();
    as(null);
    expect((await json(await acceptRoute.POST(req("POST", { token })))).code).toBe("inviteSignInFirst");
    as("capB");
    expect((await acceptRoute.POST(req("POST", { token }))).status).toBe(200);
    expect(await db.teamOfficial.count({ where: { userId: users.capB.id, teamId: teams.A, role: "DEPUTY" } })).toBe(1);
    // The new grant is scoped: captain B, now deputy of A, still cannot touch club A.
    expect(status(await requireClubOfficialAccess(clubs.A))).toBe(403);
  });

  test("expired and revoked invitations are refused", async () => {
    as("director");
    await invite("A", "late@example.org", "MAIL_RECIPIENT");
    const expiredToken = lastToken();
    await db.leagueInvite.updateMany({ where: { email: "late@example.org" }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await invite("A", "revoked@example.org", "MAIL_RECIPIENT");
    const revokedToken = lastToken();
    const revoked = await db.leagueInvite.findFirstOrThrow({ where: { email: "revoked@example.org" } });
    const res = await teamInviteRoute.DELETE(req("DELETE"), { params: Promise.resolve({ teamId: teams.A, inviteId: revoked.id }) });
    expect(res.status).toBe(200);
    as(null);
    expect((await json(await acceptRoute.POST(req("POST", { token: expiredToken })))).code).toBe("inviteExpired");
    expect((await json(await acceptRoute.POST(req("POST", { token: revokedToken })))).code).toBe("inviteRevoked");
    expect((await json(await acceptRoute.POST(req("POST", { token: "a-well-formed-token-nobody-holds" })))).code).toBe("inviteNotFound");
  });

  test("removing an official: the director or the club's admin, not a captain", async () => {
    const deputy = await db.teamOfficial.findFirstOrThrow({ where: { userId: users.capB.id, teamId: teams.A } });
    as("capA");
    expect((await teamOfficialRoute.DELETE(req("DELETE"), { params: Promise.resolve({ teamId: teams.A, officialId: deputy.id }) })).status).toBe(403);
    as("adminA");
    expect((await teamOfficialRoute.DELETE(req("DELETE"), { params: Promise.resolve({ teamId: teams.A, officialId: deputy.id }) })).status).toBe(200);
    expect(await db.teamOfficial.count({ where: { id: deputy.id } })).toBe(0);
  });
});

describe("club admins", () => {
  test("a club's admin invites admins of the own club only; the manage tier of another organizer does not", async () => {
    const post = (club: string) => clubOfficialsRoute.POST(req("POST", { email: "second-admin@example.org", role: "CLUB_ADMIN" }), { params: Promise.resolve({ id: clubs[club] }) });
    as("adminB");
    expect((await post("A")).status).toBe(403);
    as("foreign");
    expect((await post("A")).status).toBe(403);
    as("adminA");
    expect((await post("A")).status).toBe(201);
  });
});

describe("API token classification", () => {
  test("granting and revoking are destructive, accepting is cookie-only, the captain's steps are plain mutations", () => {
    expect(classifyApiRequest("POST", "/api/league/teams/t1/officials")).toMatchObject({ mutating: true, destructive: true });
    expect(classifyApiRequest("DELETE", "/api/league/teams/t1/officials/o1")).toMatchObject({ destructive: true });
    expect(classifyApiRequest("DELETE", "/api/league/clubs/c1/officials/invites/i1")).toMatchObject({ destructive: true });
    expect(classifyApiRequest("POST", "/api/league/invites/accept")).toMatchObject({ cookieOnly: true });
    expect(classifyApiRequest("POST", "/api/league/teams/t1/matches/m1/report")).toEqual({ mutating: true, destructive: false, cookieOnly: false });
    expect(classifyApiRequest("GET", "/api/league/me")).toEqual({ mutating: false, destructive: false, cookieOnly: false });
  });
});
