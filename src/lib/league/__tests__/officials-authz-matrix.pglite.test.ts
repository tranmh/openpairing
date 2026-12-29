/**
 * Negative authorization of every Phase 5 route (docs/plans/team-leagues.md,
 * "Phase 5 review fixes"), on a real Prisma client over PGlite with every
 * guard real — the session, the request headers (API tokens, the proxy's
 * method / path hints) and the mail transport are the only seams:
 *
 * - the captain routes under `/api/league/teams/{teamId}/…` (team, match GET,
 *   report POST, lineup PUT, postponements POST / PATCH, officials) refuse
 *   another team's official, another club's admin, a mail recipient where it
 *   may not act, a revoked official on the very next request, a team of
 *   another division or season, a READ_ONLY arbiter (any arbiter account is
 *   one for a foreign division), a read-scoped API token on a mutation and a
 *   write token without the destructive flag on a grant;
 * - the club officials routes refuse another club's admin, and an id of
 *   another club answers 404;
 * - the invitation acceptance is cookie-only; `/api/league/me` lists only the
 *   caller's own grants;
 * - review M5: the director's report GET is the mutation guard — a READ_ONLY
 *   arbiter gets 403 (the dispute texts and the names are the director's);
 * - review m9: an official of a withdrawn team, a completed division or a
 *   past season reads but does not act (403 `officialGrantEnded`);
 * - review m10 / m11: the captain postponement routes run in league mode
 *   only, and their answers carry names, never user ids.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-authz-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({
  session: null as null | { user: { id: string; role: string; email: string; name: string } },
  headers: new Headers(),
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));
// The English messages with their parameters (the global mock returns keys).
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
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => actor.headers),
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} })),
}));
vi.mock("@/lib/email", async (orig) => ({
  ...(await orig<typeof import("@/lib/email")>()),
  sendEmail: vi.fn(async () => true),
}));
vi.mock("@/lib/backup", async (orig) => ({
  ...(await orig<typeof import("@/lib/backup")>()),
  createAutoBackup: vi.fn(async () => undefined),
}));

const { db } = await import("@/lib/db");
const en = (await import("../../../../messages/en.json")).default;
const { hashApiToken, apiTokenDisplayPrefix, generateApiToken } = await import("@/lib/api-token/token");
const teamRoute = await import("@/app/api/league/teams/[teamId]/route");
const matchRoute = await import("@/app/api/league/teams/[teamId]/matches/[matchId]/route");
const reportRoute = await import("@/app/api/league/teams/[teamId]/matches/[matchId]/report/route");
const lineupRoute = await import("@/app/api/league/teams/[teamId]/matches/[matchId]/lineup/route");
const postponementsRoute = await import("@/app/api/league/teams/[teamId]/matches/[matchId]/postponements/route");
const postponementRoute = await import("@/app/api/league/teams/[teamId]/matches/[matchId]/postponements/[requestId]/route");
const teamOfficialsRoute = await import("@/app/api/league/teams/[teamId]/officials/route");
const participationRoute = await import("@/app/api/league/teams/[teamId]/participation/route");
const teamOfficialRoute = await import("@/app/api/league/teams/[teamId]/officials/[officialId]/route");
const teamInviteRoute = await import("@/app/api/league/teams/[teamId]/officials/invites/[inviteId]/route");
const clubOfficialsRoute = await import("@/app/api/league/clubs/[id]/officials/route");
const clubOfficialRoute = await import("@/app/api/league/clubs/[id]/officials/[officialId]/route");
const clubInviteRoute = await import("@/app/api/league/clubs/[id]/officials/invites/[inviteId]/route");
const acceptRoute = await import("@/app/api/league/invites/accept/route");
const meRoute = await import("@/app/api/league/me/route");
const directorReportRoute = await import("@/app/api/tournaments/[id]/team-matches/[matchId]/report/route");
const divisionLineupsRoute = await import("@/app/api/tournaments/[id]/team-matches/[matchId]/lineups/route");
const divisionMatchRoute = await import("@/app/api/tournaments/[id]/team-matches/[matchId]/route");
const divisionPostponementsRoute = await import("@/app/api/tournaments/[id]/postponements/route");
const divisionFixturesRoute = await import("@/app/api/tournaments/[id]/fixtures/route");
const divisionRoundRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/route");
const divisionPlayersRoute = await import("@/app/api/tournaments/[id]/players/route");
const divisionStandingsRoute = await import("@/app/api/tournaments/[id]/standings/route");
const { getTournamentAccess } = await import("@/lib/tournament-access");
const teamClubRoute = await import("@/app/api/tournaments/[id]/teams/[teamId]/club/route");
const squadsRoute = await import("@/app/api/league/seasons/[id]/squads/route");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

type Who = string | null | { token: "READ" | "READ_WRITE" | "READ_WRITE_DESTRUCTIVE"; user: string };
type Handler<P> = (request: Request, ctx: { params: Promise<P> }) => Promise<Response>;

const users: Record<string, { id: string; role: string; email: string; name: string }> = {};
const tokens: Record<string, string> = {};
const ids = {
  season: "",
  nextSeason: "",
  division: "",
  divisionNoLineups: "",
  divisionNext: "",
  teams: {} as Record<string, string>,
  clubs: {} as Record<string, string>,
  matches: {} as Record<string, string>,
  officials: {} as Record<string, string>,
  postponements: {} as Record<string, string>,
  clubInvites: {} as Record<string, string>,
  teamInvites: {} as Record<string, string>,
};

/**
 * One request as `who`: a cookie session, nobody, or an API token of a user
 * (the proxy's method / path hints set as in production).
 */
async function call<P>(who: Who, handler: Handler<P>, method: string, urlPath: string, params: P, body?: unknown): Promise<Response> {
  const h = new Headers({ "content-type": "application/json" });
  if (who !== null && typeof who === "object") {
    actor.session = null;
    h.set("authorization", `Bearer ${tokens[`${who.user}:${who.token}`]}`);
    h.set("x-openpairing-method", method);
    h.set("x-openpairing-path", urlPath);
  } else {
    actor.session = who ? { user: { ...users[who] } } : null;
    h.set("x-openpairing-method", method);
  }
  actor.headers = h;
  const request = new Request(`http://localhost${urlPath}`, {
    method,
    headers: h,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return handler(request, { params: Promise.resolve(params) });
}

const team = (who: Who, t: string) => call(who, teamRoute.GET, "GET", `/api/league/teams/${t}`, { teamId: t });
const match = (who: Who, t: string, m: string) =>
  call(who, matchRoute.GET, "GET", `/api/league/teams/${t}/matches/${m}`, { teamId: t, matchId: m });
const report = (who: Who, t: string, m: string, body: unknown = { action: "confirm" }) =>
  call(who, reportRoute.POST, "POST", `/api/league/teams/${t}/matches/${m}/report`, { teamId: t, matchId: m }, body);
const lineup = (who: Who, t: string, m: string) =>
  call(who, lineupRoute.PUT, "PUT", `/api/league/teams/${t}/matches/${m}/lineup`, { teamId: t, matchId: m }, { entries: [] });
const FUTURE = new Date(Date.now() + 40 * 86_400_000).toISOString();
const postpone = (who: Who, t: string, m: string) =>
  call(who, postponementsRoute.POST, "POST", `/api/league/teams/${t}/matches/${m}/postponements`, { teamId: t, matchId: m }, { proposedAt: FUTURE, reason: "x" });
const actOn = (who: Who, t: string, m: string, r: string, action = "consent") =>
  call(
    who,
    postponementRoute.PATCH,
    "PATCH",
    `/api/league/teams/${t}/matches/${m}/postponements/${r}`,
    { teamId: t, matchId: m, requestId: r },
    { action },
  );
const participate = (who: Who, t: string, confirmed = true) =>
  call(who, participationRoute.PUT, "PUT", `/api/league/teams/${t}/participation`, { teamId: t }, { confirmed });
const officials = (who: Who, t: string) => call(who, teamOfficialsRoute.GET, "GET", `/api/league/teams/${t}/officials`, { teamId: t });
const invite = (who: Who, t: string, email = "someone@example.org") =>
  call(who, teamOfficialsRoute.POST, "POST", `/api/league/teams/${t}/officials`, { teamId: t }, { email, role: "DEPUTY" });
const removeOfficial = (who: Who, t: string, o: string) =>
  call(who, teamOfficialRoute.DELETE, "DELETE", `/api/league/teams/${t}/officials/${o}`, { teamId: t, officialId: o });
const revokeTeamInvite = (who: Who, t: string, i: string) =>
  call(who, teamInviteRoute.DELETE, "DELETE", `/api/league/teams/${t}/officials/invites/${i}`, { teamId: t, inviteId: i });
const clubOfficials = (who: Who, c: string) => call(who, clubOfficialsRoute.GET, "GET", `/api/league/clubs/${c}/officials`, { id: c });
const inviteClubAdmin = (who: Who, c: string) =>
  call(who, clubOfficialsRoute.POST, "POST", `/api/league/clubs/${c}/officials`, { id: c }, { email: "club.someone@example.org", role: "CLUB_ADMIN" });
const removeClubAdmin = (who: Who, c: string, o: string) =>
  call(who, clubOfficialRoute.DELETE, "DELETE", `/api/league/clubs/${c}/officials/${o}`, { id: c, officialId: o });
const revokeClubInvite = (who: Who, c: string, i: string) =>
  call(who, clubInviteRoute.DELETE, "DELETE", `/api/league/clubs/${c}/officials/invites/${i}`, { id: c, inviteId: i });
const directorReport = (who: Who, t: string, m: string) =>
  call(who, directorReportRoute.GET, "GET", `/api/tournaments/${t}/team-matches/${m}/report`, { id: t, matchId: m });

/** The match's report state: a refused request must not move it. */
const reportState = async (m: string) =>
  db.teamPairing.findUniqueOrThrow({ where: { id: m }, select: { reportStatus: true, reportedById: true, homeScore: true, awayScore: true } });
const ok = (status: number) => status >= 200 && status < 300;

beforeAll(async () => {
  for (const [key, role] of [
    ["director", "ARBITER"],
    ["foreign", "ARBITER"],
    ["capA", "PLAYER"],
    ["capB", "PLAYER"],
    ["capC", "PLAYER"],
    ["capD", "PLAYER"],
    ["mailA", "PLAYER"],
    ["revoked", "PLAYER"],
    ["capNext", "PLAYER"],
    ["capPlain", "PLAYER"],
    ["capGone", "PLAYER"],
    ["adminA", "PLAYER"],
    ["adminB", "PLAYER"],
  ] as const) {
    const u = await db.user.create({ data: { email: `${key.toLowerCase()}@example.org`, name: key, role } });
    users[key] = { id: u.id, role, email: u.email, name: key };
  }
  // API tokens of capA, adminA and the director: read, write, write + destructive.
  for (const user of ["capA", "adminA", "director"]) {
    for (const kind of ["READ", "READ_WRITE", "READ_WRITE_DESTRUCTIVE"] as const) {
      const g = generateApiToken();
      await db.apiToken.create({
        data: {
          userId: users[user].id,
          name: `${user}-${kind}`,
          tokenHash: hashApiToken(g.plaintext),
          tokenPrefix: apiTokenDisplayPrefix(g.plaintext),
          scope: kind === "READ" ? "READ" : "READ_WRITE",
          allowDestructive: kind === "READ_WRITE_DESTRUCTIVE",
        },
      });
      tokens[`${user}:${kind}`] = g.plaintext;
    }
  }

  const director = users.director.id;
  ids.season = (await db.event.create({ data: { name: "Season", publicSlug: "authz-season", createdById: director, kind: "LEAGUE_SEASON" } })).id;
  const division = (name: string, slug: string, eventId: string, extra: Record<string, unknown> = {}) =>
    db.tournament.create({
      data: { name, publicSlug: slug, type: "RR_TEAM", rounds: 3, boardCount: 2, createdById: director, eventId, leagueLineups: true, status: "IN_PROGRESS", ...extra },
    });
  ids.division = (await division("Division", "authz-div", ids.season)).id;
  ids.divisionNoLineups = (await division("Plain division", "authz-plain", ids.season, { leagueLineups: false })).id;

  let rank = 1;
  const addTeam = async (key: string, tournamentId: string, club: string) => {
    if (!ids.clubs[club]) ids.clubs[club] = (await db.leagueClub.create({ data: { name: `Club ${club}`, createdById: director } })).id;
    ids.teams[key] = (
      // Delegated to the club's admins by the director (final review B3): the Phase 5 cases below assume it.
      await db.team.create({ data: { tournamentId, name: `Team ${key}`, startingRank: rank++, leagueClubId: ids.clubs[club], clubTeamNumber: 1 + (rank % 3), clubAdminsDelegated: true } })
    ).id;
  };
  for (const k of ["A", "B", "C", "D", "Gone"]) await addTeam(k, ids.division, k === "Gone" ? "C" : k);
  await db.team.update({ where: { id: ids.teams.Gone }, data: { active: false } });
  for (const k of ["P1", "P2"]) await addTeam(k, ids.divisionNoLineups, "A");

  const addRound = async (tournamentId: string, pairs: [string, string, string][]) => {
    const round = await db.round.create({ data: { tournamentId, roundNumber: 1, status: "PAIRED" } });
    for (const [i, [key, home, away]] of pairs.entries()) {
      ids.matches[key] = (
        await db.teamPairing.create({ data: { roundId: round.id, homeTeamId: ids.teams[home], awayTeamId: ids.teams[away], matchNumber: i + 1 } })
      ).id;
    }
  };
  await addRound(ids.division, [
    ["AB", "A", "B"],
    ["CD", "C", "D"],
  ]);
  await addRound(ids.divisionNoLineups, [["P", "P1", "P2"]]);

  for (const [key, user, teamKey, role] of [
    ["capA", "capA", "A", "CAPTAIN"],
    ["capB", "capB", "B", "CAPTAIN"],
    ["capC", "capC", "C", "CAPTAIN"],
    ["capD", "capD", "D", "CAPTAIN"],
    ["mailA", "mailA", "A", "MAIL_RECIPIENT"],
    ["revoked", "revoked", "A", "DEPUTY"],
    ["capPlain", "capPlain", "P1", "CAPTAIN"],
    ["capGone", "capGone", "Gone", "CAPTAIN"],
  ] as const) {
    ids.officials[key] = (await db.teamOfficial.create({ data: { userId: users[user].id, teamId: ids.teams[teamKey], role } })).id;
  }
  for (const [user, club] of [
    ["adminA", "A"],
    ["adminB", "B"],
  ] as const) {
    ids.officials[user] = (await db.clubOfficial.create({ data: { userId: users[user].id, clubId: ids.clubs[club], role: "CLUB_ADMIN" } })).id;
  }

  // A postponement request of C–D (asked by C), one of A–B (asked by B).
  for (const [key, m, by] of [
    ["CD", "CD", "capC"],
    ["AB", "AB", "capB"],
  ] as const) {
    ids.postponements[key] = (
      await db.postponementRequest.create({
        data: { tournamentId: ids.division, teamPairingId: ids.matches[m], proposedAt: new Date(FUTURE), requestedById: users[by].id, requestedByTeamId: ids.teams[by === "capC" ? "C" : "B"] },
      })
    ).id;
  }

  // The previous season of a rollover: its teams' grants have ended (m9).
  ids.nextSeason = (
    await db.event.create({ data: { name: "Next season", publicSlug: "authz-next", createdById: director, kind: "LEAGUE_SEASON", previousSeasonId: null } })
  ).id;
  ids.divisionNext = (await division("Next division", "authz-next-div", ids.nextSeason)).id;
  await addTeam("N1", ids.divisionNext, "N");
  await addTeam("N2", ids.divisionNext, "B");
  await addRound(ids.divisionNext, [["N", "N1", "N2"]]);
  ids.officials.capNext = (await db.teamOfficial.create({ data: { userId: users.capNext.id, teamId: ids.teams.N1, role: "CAPTAIN" } })).id;
}, 180_000);

describe("captain routes: who is refused", () => {
  test("the team GET: own team 200; another team, another club's admin, a READ_ONLY arbiter, the director, nobody — refused", async () => {
    expect((await team("capA", ids.teams.A)).status).toBe(200);
    expect((await team("mailA", ids.teams.A)).status).toBe(200);
    expect((await team("capB", ids.teams.A)).status).toBe(403);
    expect((await team("adminB", ids.teams.A)).status).toBe(403);
    // A club admin is no team official (its routes are the officials and the squad).
    expect((await team("adminA", ids.teams.A)).status).toBe(403);
    expect((await team("foreign", ids.teams.A)).status).toBe(403);
    expect((await team("director", ids.teams.A)).status).toBe(403);
    expect((await team(null, ids.teams.A)).status).toBe(401);
    // A read token reads; it is the same grant.
    expect((await team({ user: "capA", token: "READ" }, ids.teams.A)).status).toBe(200);
    expect((await team({ user: "adminA", token: "READ" }, ids.teams.A)).status).toBe(403);
  });

  test("the match GET: own match 200; another team's match, a match of another division — 404; another team's official 403", async () => {
    expect((await match("capA", ids.teams.A, ids.matches.AB)).status).toBe(200);
    expect((await match("mailA", ids.teams.A, ids.matches.AB)).status).toBe(200);
    expect((await match("capA", ids.teams.A, ids.matches.CD)).status).toBe(404);
    expect((await match("capA", ids.teams.A, ids.matches.N)).status).toBe(404);
    expect((await match("capA", ids.teams.A, ids.matches.P)).status).toBe(404);
    expect((await match("capC", ids.teams.A, ids.matches.AB)).status).toBe(403);
    expect((await match("foreign", ids.teams.A, ids.matches.AB)).status).toBe(403);
    expect((await match("capNext", ids.teams.N1, ids.matches.AB)).status).toBe(404);
  });

  test("the report POST: another team's official, a mail recipient, a READ_ONLY arbiter, a read token, a non-party — refused, nothing moves", async () => {
    const before = await reportState(ids.matches.AB);
    const enter = { action: "enter", results: [] };
    for (const [who, t, m, body] of [
      ["capC", ids.teams.A, ids.matches.AB, { action: "confirm" }],
      ["adminB", ids.teams.B, ids.matches.AB, { action: "confirm" }],
      ["foreign", ids.teams.A, ids.matches.AB, enter],
      ["director", ids.teams.A, ids.matches.AB, enter],
      [{ user: "capA", token: "READ" }, ids.teams.A, ids.matches.AB, { action: "confirm" }],
      ["mailA", ids.teams.A, ids.matches.AB, { action: "confirm" }],
    ] as const) {
      const res = await report(who as Who, t, m, body);
      expect(ok(res.status), `${JSON.stringify(who)} → ${res.status}`).toBe(false);
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
    }
    const readToken = await report({ user: "capA", token: "READ" }, ids.teams.A, ids.matches.AB);
    expect(readToken.status).toBe(403);
    expect((await readToken.json()).error).toBe(en.apiError.apiTokenReadOnly);
    expect((await report("mailA", ids.teams.A, ids.matches.AB)).status).toBe(403);
    // A match of another team (C–D) and of another division: not found from team A.
    expect((await report("capA", ids.teams.A, ids.matches.CD)).status).toBe(404);
    expect((await report("capA", ids.teams.A, ids.matches.N)).status).toBe(404);
    expect(await reportState(ids.matches.AB)).toEqual(before);
    expect(await reportState(ids.matches.CD)).toMatchObject({ reportStatus: "OPEN", reportedById: null });
  });

  test("the lineup PUT: a mail recipient, another team's official, a read token, another team's or division's match — refused", async () => {
    expect((await lineup("mailA", ids.teams.A, ids.matches.AB)).status).toBe(403);
    expect((await lineup("capB", ids.teams.A, ids.matches.AB)).status).toBe(403);
    expect((await lineup("foreign", ids.teams.A, ids.matches.AB)).status).toBe(403);
    expect((await lineup({ user: "capA", token: "READ" }, ids.teams.A, ids.matches.AB)).status).toBe(403);
    expect((await lineup("capA", ids.teams.A, ids.matches.CD)).status).toBe(404);
    expect((await lineup("capA", ids.teams.A, ids.matches.N)).status).toBe(404);
    expect(await db.matchLineup.count()).toBe(0);
  });
});

describe("the participation of a team (league WTO port, phase 3)", () => {
  test("a mail recipient, another team's official, another club's admin, a foreign arbiter, a read token, nobody — refused; nothing moves", async () => {
    const before = (await db.team.findUniqueOrThrow({ where: { id: ids.teams.A } })).participationConfirmedAt;
    for (const [who, status] of [
      ["mailA", 403],
      ["capB", 403],
      ["adminB", 403],
      ["foreign", 403],
      [{ user: "capA", token: "READ" }, 403],
      [null, 401],
    ] as const) {
      expect((await participate(who as Who, ids.teams.A)).status, JSON.stringify(who)).toBe(status);
    }
    expect((await db.team.findUniqueOrThrow({ where: { id: ids.teams.A } })).participationConfirmedAt).toEqual(before);
    // The division's director passes the guard here too (as on his own route); this team's list is empty: the block.
    expect((await (await participate("director", ids.teams.A)).json()).code).toBe("SQUAD_TOO_FEW_REGULARS");
  });

  test("a withdrawn team's captain: grant ended", async () => {
    const res = await participate("capGone", ids.teams.Gone);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "officialGrantEnded" });
  });
});

describe("captain postponements", () => {
  test("POST: a non-party (409), a mail recipient, another team's official, a read token (403), a match of another division (404)", async () => {
    const before = await db.postponementRequest.count();
    const nonParty = await postpone("capA", ids.teams.A, ids.matches.CD);
    expect(nonParty.status).toBe(409);
    expect((await nonParty.json()).code).toBe("POSTPONEMENT_NOT_PARTY");
    expect((await postpone("mailA", ids.teams.A, ids.matches.AB)).status).toBe(403);
    expect((await postpone("capB", ids.teams.A, ids.matches.AB)).status).toBe(403);
    expect((await postpone("foreign", ids.teams.A, ids.matches.AB)).status).toBe(403);
    expect((await postpone({ user: "capA", token: "READ" }, ids.teams.A, ids.matches.AB)).status).toBe(403);
    expect((await postpone("capA", ids.teams.A, ids.matches.N)).status).toBe(404);
    expect(await db.postponementRequest.count()).toBe(before);
  });

  test("review m10: outside league mode the captain postponement routes answer 409 reportNotLeagueMode", async () => {
    const res = await postpone("capPlain", ids.teams.P1, ids.matches.P);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("reportNotLeagueMode");
  });

  test("PATCH: a request of another match (404), a non-party (409), a mail recipient and another team's official (403)", async () => {
    const before = await db.postponementRequest.findMany({ select: { id: true, status: true }, orderBy: { id: "asc" } });
    // C–D's request named under A–B: not found.
    expect((await actOn("capA", ids.teams.A, ids.matches.AB, ids.postponements.CD)).status).toBe(404);
    // A–B's request named under C–D: not found either.
    expect((await actOn("capC", ids.teams.C, ids.matches.CD, ids.postponements.AB)).status).toBe(404);
    // Team A acting on C–D's request under its own match id: a non-party.
    const nonParty = await actOn("capA", ids.teams.A, ids.matches.CD, ids.postponements.CD);
    expect(nonParty.status).toBe(409);
    expect((await nonParty.json()).code).toBe("POSTPONEMENT_NOT_PARTY");
    expect((await actOn("mailA", ids.teams.A, ids.matches.AB, ids.postponements.AB)).status).toBe(403);
    expect((await actOn("capC", ids.teams.A, ids.matches.AB, ids.postponements.AB)).status).toBe(403);
    expect((await actOn({ user: "capA", token: "READ" }, ids.teams.A, ids.matches.AB, ids.postponements.AB)).status).toBe(403);
    expect(await db.postponementRequest.findMany({ select: { id: true, status: true }, orderBy: { id: "asc" } })).toEqual(before);
  });

  test("review m11: the party's answer names people, never their user ids", async () => {
    const res = await actOn("capA", ids.teams.A, ids.matches.AB, ids.postponements.AB, "consent");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.requestedBy).toEqual({ name: "capB" });
    expect(body.consentBy).toEqual({ name: "capA" });
    const text = JSON.stringify(body);
    for (const u of Object.values(users)) expect(text).not.toContain(u.id);
  });
});

describe("team officials routes", () => {
  test("GET: a team official sees names only (no address, no user id); another team's official, another club's admin, a READ_ONLY arbiter — 403", async () => {
    const res = await officials("capA", ids.teams.A);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.canManage).toBe(false);
    for (const o of body.officials) {
      expect(o.email).toBeNull();
      expect(o.userId).toBeNull();
    }
    const text = JSON.stringify(body);
    for (const u of Object.values(users)) expect(text).not.toContain(u.id);
    expect((await officials("adminA", ids.teams.A)).status).toBe(200);
    expect((await officials("capB", ids.teams.A)).status).toBe(403);
    expect((await officials("adminB", ids.teams.A)).status).toBe(403);
    expect((await officials("foreign", ids.teams.A)).status).toBe(403);
  });

  test("POST / DELETE: a captain, another club's admin, a READ_ONLY arbiter, a read token, a write token without the destructive flag — refused", async () => {
    const invites = await db.leagueInvite.count();
    expect((await invite("capA", ids.teams.A)).status).toBe(403);
    expect((await invite("adminB", ids.teams.A)).status).toBe(403);
    expect((await invite("foreign", ids.teams.A)).status).toBe(403);
    expect((await invite({ user: "adminA", token: "READ" }, ids.teams.A)).status).toBe(403);
    const write = await invite({ user: "adminA", token: "READ_WRITE" }, ids.teams.A);
    expect(write.status).toBe(403);
    expect((await write.json()).error).toBe(en.apiError.apiTokenDestructiveRequired);
    expect(await db.leagueInvite.count()).toBe(invites);
    // The destructive token of the club admin is the club admin.
    const granted = await invite({ user: "adminA", token: "READ_WRITE_DESTRUCTIVE" }, ids.teams.A, "deputy.token@example.org");
    expect(granted.status).toBe(201);
    ids.teamInvites.A = (await db.leagueInvite.findFirstOrThrow({ where: { email: "deputy.token@example.org" } })).id;

    expect((await removeOfficial("capA", ids.teams.A, ids.officials.mailA)).status).toBe(403);
    expect((await removeOfficial("adminB", ids.teams.A, ids.officials.mailA)).status).toBe(403);
    expect((await removeOfficial("foreign", ids.teams.A, ids.officials.mailA)).status).toBe(403);
    // An official of another team named under team A: not found, nothing removed.
    expect((await removeOfficial("adminA", ids.teams.A, ids.officials.capB)).status).toBe(404);
    expect((await revokeTeamInvite("adminB", ids.teams.A, ids.teamInvites.A)).status).toBe(403);
    expect((await revokeTeamInvite("adminB", ids.teams.B, ids.teamInvites.A)).status).toBe(404);
    expect(await db.teamOfficial.count({ where: { id: { in: [ids.officials.mailA, ids.officials.capB] } } })).toBe(2);
    expect(await db.leagueInvite.findUniqueOrThrow({ where: { id: ids.teamInvites.A } })).toMatchObject({ revokedAt: null });
  });

  test("a revoked official is refused on the very next request", async () => {
    expect((await match("revoked", ids.teams.A, ids.matches.AB)).status).toBe(200);
    expect((await removeOfficial("director", ids.teams.A, ids.officials.revoked)).status).toBe(200);
    expect((await match("revoked", ids.teams.A, ids.matches.AB)).status).toBe(403);
    expect((await team("revoked", ids.teams.A)).status).toBe(403);
    expect((await report("revoked", ids.teams.A, ids.matches.AB)).status).toBe(403);
  });
});

describe("club officials routes", () => {
  test("another club's admin, a captain, a READ_ONLY arbiter — 403; an id of another club — 404", async () => {
    expect((await clubOfficials("adminA", ids.clubs.A)).status).toBe(200);
    expect((await clubOfficials("adminB", ids.clubs.A)).status).toBe(403);
    expect((await clubOfficials("capA", ids.clubs.A)).status).toBe(403);
    expect((await clubOfficials("foreign", ids.clubs.A)).status).toBe(403);
    expect((await inviteClubAdmin("adminB", ids.clubs.A)).status).toBe(403);
    expect((await inviteClubAdmin({ user: "adminA", token: "READ" }, ids.clubs.A)).status).toBe(403);
    expect((await removeClubAdmin("adminB", ids.clubs.A, ids.officials.adminA)).status).toBe(403);
    // Club B's admin named under club A (by club A's admin): not found, nothing removed.
    expect((await removeClubAdmin("adminA", ids.clubs.A, ids.officials.adminB)).status).toBe(404);
    expect(await db.clubOfficial.count({ where: { id: ids.officials.adminB } })).toBe(1);

    expect((await inviteClubAdmin("adminB", ids.clubs.B)).status).toBe(201);
    const inviteB = await db.leagueInvite.findFirstOrThrow({ where: { clubId: ids.clubs.B, clubRole: "CLUB_ADMIN" } });
    expect((await revokeClubInvite("adminA", ids.clubs.A, inviteB.id)).status).toBe(404);
    expect((await revokeClubInvite("adminA", ids.clubs.B, inviteB.id)).status).toBe(403);
    expect(await db.leagueInvite.findUniqueOrThrow({ where: { id: inviteB.id } })).toMatchObject({ revokedAt: null });
  });
});

describe("acceptance and /me", () => {
  test("accepting is cookie-only: any API token is refused", async () => {
    for (const kind of ["READ", "READ_WRITE", "READ_WRITE_DESTRUCTIVE"] as const) {
      const res = await call({ user: "capA", token: kind }, acceptRoute.POST, "POST", "/api/league/invites/accept", {}, { token: "x".repeat(40) });
      expect(res.status).toBe(403);
      expect((await res.json()).error).toBe(en.apiError.apiTokenCookieOnly);
    }
  });

  test("/me lists the caller's own grants only; nobody 401", async () => {
    const res = await call("capA", meRoute.GET, "GET", "/api/league/me", {});
    expect(res.status).toBe(200);
    const text = JSON.stringify(await res.json());
    expect(text).toContain(ids.teams.A);
    expect(text).not.toContain(ids.teams.B);
    expect(text).not.toContain(ids.clubs.B);
    expect((await call(null, meRoute.GET, "GET", "/api/league/me", {})).status).toBe(401);
  });
});

describe("review M5: the director's report GET is the mutation guard", () => {
  test("the director 200; a READ_ONLY arbiter, a team official, nobody — refused", async () => {
    expect((await directorReport("director", ids.division, ids.matches.AB)).status).toBe(200);
    expect((await directorReport({ user: "director", token: "READ" }, ids.division, ids.matches.AB)).status).toBe(200);
    expect((await directorReport("foreign", ids.division, ids.matches.AB)).status).toBe(403);
    expect((await directorReport("capA", ids.division, ids.matches.AB)).status).toBe(403);
    expect((await directorReport(null, ids.division, ids.matches.AB)).status).toBe(401);
  });
});

describe("review m9: grants end with the team, the division and the season", () => {
  test("an official of a withdrawn team reads but does not act", async () => {
    expect((await team("capGone", ids.teams.Gone)).status).toBe(200);
    const res = await invite("capGone", ids.teams.Gone);
    expect(res.status).toBe(403);
    const refused = await postpone("capGone", ids.teams.Gone, ids.matches.CD);
    expect(refused.status).toBe(403);
    const body = await refused.json();
    expect(body).toMatchObject({ code: "officialGrantEnded", reason: "teamWithdrawn" });
  });

  test("a completed division: read yes, report / lineup / postponement no", async () => {
    await db.tournament.update({ where: { id: ids.divisionNext }, data: { status: "COMPLETED" } });
    expect((await match("capNext", ids.teams.N1, ids.matches.N)).status).toBe(200);
    for (const res of [
      await report("capNext", ids.teams.N1, ids.matches.N),
      await lineup("capNext", ids.teams.N1, ids.matches.N),
      await postpone("capNext", ids.teams.N1, ids.matches.N),
    ]) {
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "officialGrantEnded", reason: "divisionCompleted" });
    }
    await db.tournament.update({ where: { id: ids.divisionNext }, data: { status: "IN_PROGRESS" } });
  });

  test("a past season (the season was rolled over): read yes, act no", async () => {
    expect((await report("capA", ids.teams.A, ids.matches.AB, { action: "confirm" })).status).not.toBe(403);
    await db.event.update({ where: { id: ids.nextSeason }, data: { previousSeasonId: ids.season } });
    try {
      expect((await match("capA", ids.teams.A, ids.matches.AB)).status).toBe(200);
      expect((await officials("capA", ids.teams.A)).status).toBe(200);
      const res = await report("capA", ids.teams.A, ids.matches.AB, { action: "confirm" });
      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body).toMatchObject({ code: "officialGrantEnded", reason: "seasonOver" });
      expect(body.error).toContain("Team A");
      expect((await lineup("capA", ids.teams.A, ids.matches.AB)).status).toBe(403);
      // The next season's officials act as before.
      expect((await match("capNext", ids.teams.N1, ids.matches.N)).status).toBe(200);
    } finally {
      await db.event.update({ where: { id: ids.nextSeason }, data: { previousSeasonId: null } });
    }
  });
});

describe("final review B2: a READ_ONLY arbiter and the league's release rules", () => {
  const get = <P,>(who: Who, handler: Handler<P>, urlPath: string, params: P) => call(who, handler, "GET", urlPath, params);

  test("a league-mode division: every read-tier GET refuses a foreign arbiter (lineups before release, held results, materialised squad players)", async () => {
    const d = ids.division;
    const m = ids.matches.AB;
    for (const [handler, url, params] of [
      [divisionLineupsRoute.GET, `/api/tournaments/${d}/team-matches/${m}/lineups`, { id: d, matchId: m }],
      [divisionMatchRoute.GET, `/api/tournaments/${d}/team-matches/${m}`, { id: d, matchId: m }],
      [divisionPostponementsRoute.GET, `/api/tournaments/${d}/postponements`, { id: d }],
      [divisionFixturesRoute.GET, `/api/tournaments/${d}/fixtures`, { id: d }],
      [divisionRoundRoute.GET, `/api/tournaments/${d}/rounds/1`, { id: d, roundNumber: "1" }],
      [divisionPlayersRoute.GET, `/api/tournaments/${d}/players`, { id: d }],
      [divisionStandingsRoute.GET, `/api/tournaments/${d}/standings`, { id: d }],
    ] as [Handler<unknown>, string, unknown][]) {
      expect((await get("foreign", handler, url, params)).status, url).toBe(403);
      expect((await get("director", handler, url, params)).status, url).toBe(200);
    }
  });

  test("the dashboard: no read-only access to a league-mode division (the layout sends a foreign arbiter to the public view)", async () => {
    actor.session = { user: { ...users.foreign } };
    expect(await getTournamentAccess(ids.division)).toBeNull();
    expect((await getTournamentAccess(ids.divisionNoLineups))?.access).toBe("READ_ONLY");
  });

  test("a division without lineups: the internal remark and the user ids stay with the director", async () => {
    const d = ids.divisionNoLineups;
    const m = ids.matches.P;
    await db.teamPairing.update({ where: { id: m }, data: { directorRemark: "Internal director note", clubRemark: "Entrance at the back" } });
    await db.postponementRequest.create({
      data: { tournamentId: d, teamPairingId: m, proposedAt: new Date(FUTURE), requestedById: users.director.id, status: "REFUSED", decidedById: users.director.id },
    });
    const facts = await (await get("foreign", divisionMatchRoute.GET, `/api/tournaments/${d}/team-matches/${m}`, { id: d, matchId: m })).text();
    expect(facts).not.toContain("Internal director note");
    expect(facts).toContain("Entrance at the back");
    const fixtures = await (await get("foreign", divisionFixturesRoute.GET, `/api/tournaments/${d}/fixtures`, { id: d })).text();
    expect(fixtures).not.toContain("Internal director note");
    const list = await (await get("foreign", divisionPostponementsRoute.GET, `/api/tournaments/${d}/postponements`, { id: d })).text();
    expect(list).not.toContain(users.director.id);
    // The director keeps both.
    expect(await (await get("director", divisionMatchRoute.GET, `/api/tournaments/${d}/team-matches/${m}`, { id: d, matchId: m })).text()).toContain("Internal director note");
    expect(await (await get("director", divisionPostponementsRoute.GET, `/api/tournaments/${d}/postponements`, { id: d })).text()).toContain(users.director.id);
  });
});

describe("final review B3: a club admin's reach is the director's explicit delegation", () => {
  const putClub = (who: Who, tournamentId: string, teamId: string, body: unknown) =>
    call(who, teamClubRoute.PUT, "PUT", `/api/tournaments/${tournamentId}/teams/${teamId}/club`, { id: tournamentId, teamId }, body);
  const addSquad = (who: Who, seasonId: string, clubId: string, name: string) =>
    call(who, squadsRoute.POST, "POST", `/api/league/seasons/${seasonId}/squads`, { id: seasonId }, { leagueClubId: clubId, name });

  test("the creator of a club appoints no club admin, not even the first one", async () => {
    const fresh = (await db.leagueClub.create({ data: { name: "Fresh club", createdById: users.director.id } })).id;
    const res = await call("director", clubOfficialsRoute.POST, "POST", `/api/league/clubs/${fresh}/officials`, { id: fresh }, { email: "director@example.org", role: "CLUB_ADMIN" });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "clubAdminsByAdmins" });
    expect(await db.leagueInvite.count({ where: { clubId: fresh } })).toBe(0);
  });

  test("a team linked to the club but not delegated: the club's admin manages none of its officials; the director does", async () => {
    const undelegated = (
      await db.team.create({ data: { tournamentId: ids.division, name: "Team Undelegated", startingRank: 50, leagueClubId: ids.clubs.A, clubTeamNumber: null } })
    ).id;
    expect((await invite("adminA", undelegated)).status).toBe(403);
    expect((await officials("adminA", undelegated)).status).toBe(403);
    expect((await invite("director", undelegated, "deputy-undelegated@example.org")).status).toBe(201);
  });

  test("the club's squad list of a season: only while a team of the club is delegated in it, and not after the season", async () => {
    expect((await addSquad("adminA", ids.season, ids.clubs.A, "Delegated Entry")).status).toBe(201);
    await db.team.updateMany({ where: { leagueClubId: ids.clubs.A, tournament: { eventId: ids.season } }, data: { clubAdminsDelegated: false } });
    try {
      expect((await addSquad("adminA", ids.season, ids.clubs.A, "Undelegated Entry")).status).toBe(403);
      expect((await addSquad("director", ids.season, ids.clubs.A, "Director Entry")).status).toBe(201);
    } finally {
      await db.team.updateMany({ where: { leagueClubId: ids.clubs.A, tournament: { eventId: ids.season }, name: { not: "Team Undelegated" } }, data: { clubAdminsDelegated: true } });
    }
    await db.event.update({ where: { id: ids.nextSeason }, data: { previousSeasonId: ids.season } });
    try {
      expect((await addSquad("adminA", ids.season, ids.clubs.A, "Past Season Entry")).status).toBe(403);
    } finally {
      await db.event.update({ where: { id: ids.nextSeason }, data: { previousSeasonId: null } });
    }
  });

  test("withdrawing the delegation (or changing the club) removes what the club's admins granted the team; the director's grants stay", async () => {
    const team = (
      await db.team.create({ data: { tournamentId: ids.division, name: "Team Revoke", startingRank: 51, leagueClubId: ids.clubs.A, clubTeamNumber: null, clubAdminsDelegated: true } })
    ).id;
    const byClubAdmin = await db.teamOfficial.create({ data: { userId: users.capD.id, teamId: team, role: "DEPUTY", createdById: users.adminA.id } });
    const byDirector = await db.teamOfficial.create({ data: { userId: users.capC.id, teamId: team, role: "MAIL_RECIPIENT", createdById: users.director.id } });
    expect((await invite("adminA", team, "pending-by-club@example.org")).status).toBe(201);
    expect((await invite("director", team, "pending-by-director@example.org")).status).toBe(201);
    // Re-saving the same club without the flag keeps the delegation.
    expect((await putClub("director", ids.division, team, { leagueClubId: ids.clubs.A, clubTeamNumber: null })).status).toBe(200);
    expect((await db.team.findUniqueOrThrow({ where: { id: team } })).clubAdminsDelegated).toBe(true);
    const res = await putClub("director", ids.division, team, { leagueClubId: ids.clubs.A, clubTeamNumber: null, clubAdminsDelegated: false });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ clubAdminsDelegated: false, revokedClubAdminGrants: { officials: 1, invitations: 1 } });
    expect(await db.teamOfficial.findUnique({ where: { id: byClubAdmin.id } })).toBeNull();
    expect(await db.teamOfficial.findUnique({ where: { id: byDirector.id } })).not.toBeNull();
    const open = await db.leagueInvite.findMany({ where: { teamId: team, revokedAt: null, acceptedAt: null }, select: { email: true } });
    expect(open.map((i) => i.email)).toEqual(["pending-by-director@example.org"]);
    // Only the director delegates.
    expect((await putClub("adminA", ids.division, team, { leagueClubId: ids.clubs.A, clubTeamNumber: null, clubAdminsDelegated: true })).status).toBe(403);
  });
});
