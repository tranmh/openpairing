/**
 * The team lists and the changes during the season (league WTO port, phases
 * 2–3; SVW WTO § 12, § 7, § 6 (3)) through the routes, on a real Prisma
 * client over PGlite with every guard real (only the session is mocked):
 * - a team's list: the 17th place, a second regular team, a reserve in a
 *   lower team — explained blocks the director accepts, a club admin is
 *   refused; a club admin reads other clubs' teams only as a count;
 * - from round 1: a club admin's entry is a PENDING late entry; the
 *   director's approval mails the officials of the division's teams, a
 *   rejection the club's admins; a move within a started team's list is
 *   SQUAD_MOVE_AFTER_START; once the third-last round is played the window is
 *   closed (club admin: plain 409, director: SQUAD_WINDOW_CLOSED);
 * - the participation: a captain confirms it on the officials' route; too few
 *   regulars or after the deadline only the director accepts; the readiness
 *   notice names the teams without a confirmation;
 * - a joint team in a division that does not allow one: SQUAD_JOINT_TEAM_NOT_ALLOWED.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-team-lists-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string; email: string; name: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));
const mails = vi.hoisted(() => [] as { to: string; subject: string }[]);
vi.mock("@/lib/email", async (orig) => ({
  ...(await orig<typeof import("@/lib/email")>()),
  sendEmail: vi.fn(async (m: { to: string; subject: string }) => {
    mails.push({ to: m.to, subject: m.subject });
    return true;
  }),
}));

const { db } = await import("@/lib/db");
const squadsRoute = await import("@/app/api/league/seasons/[id]/squads/route");
const squadEntryRoute = await import("@/app/api/league/seasons/[id]/squads/[entryId]/route");
const squadOrderRoute = await import("@/app/api/league/seasons/[id]/squads/order/route");
const officialParticipationRoute = await import("@/app/api/league/teams/[teamId]/participation/route");
const directorParticipationRoute = await import("@/app/api/tournaments/[id]/teams/[teamId]/participation/route");
const teamClubRoute = await import("@/app/api/tournaments/[id]/teams/[teamId]/club/route");
const { loadParticipationNotices } = await import("@/lib/league/participation-notices");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const req = (method: string, body?: unknown, query = "") =>
  new Request(`http://localhost/x${query}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async (res: Response) => (res.status === 204 ? null : res.json());

const users: Record<string, { id: string; role: string; email: string; name: string }> = {};
const as = (key: string | null) => {
  actor.session = key ? { user: { ...users[key] } } : null;
};
const clubs: Record<string, string> = {};
const teams: Record<string, string> = {};
let seasonId = "";
let upperId = "";
let lowerId = "";
const seasonParams = () => ({ params: Promise.resolve({ id: seasonId }) });
const entryParams = (entryId: string) => ({ params: Promise.resolve({ id: seasonId, entryId }) });

async function add(who: string, club: string, name: string, extra: Record<string, unknown> = {}, query = "") {
  as(who);
  return squadsRoute.POST(req("POST", { leagueClubId: clubs[club], name, ...(who === "director" ? { approve: true } : {}), ...extra }, query), seasonParams());
}
async function added(who: string, club: string, name: string, extra: Record<string, unknown> = {}, query = ""): Promise<string> {
  const res = await add(who, club, name, extra, query);
  expect(res.status, JSON.stringify(await json(res.clone()))).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

beforeAll(async () => {
  for (const [key, role] of [
    ["director", "ARBITER"],
    ["adminA", "PLAYER"],
    ["capA2", "PLAYER"],
    ["capB2", "PLAYER"],
    ["stranger", "PLAYER"],
  ] as const) {
    const u = await db.user.create({ data: { email: `${key.toLowerCase()}@example.org`, name: key, role } });
    users[key] = { id: u.id, role, email: u.email, name: key };
  }
  seasonId = (
    await db.event.create({ data: { name: "Season", publicSlug: "season-tl", createdById: users.director.id, kind: "LEAGUE_SEASON", dateFrom: new Date("2026-09-01"), dateTo: new Date("2027-04-30") } })
  ).id;
  const division = (name: string, slug: string, level: number, rounds: number) =>
    db.tournament.create({
      data: { name, publicSlug: slug, type: "RR_TEAM", rounds, boardCount: 8, createdById: users.director.id, eventId: seasonId, leagueLineups: true, leagueLevel: level },
    });
  upperId = (await division("Landesliga", "landesliga-tl", 1, 9)).id;
  lowerId = (await division("Bezirksliga", "bezirksliga-tl", 2, 3)).id;
  for (const [i, k] of ["A", "B"].entries()) {
    clubs[k] = (await db.leagueClub.create({ data: { name: `Club ${k}`, createdById: users.director.id } })).id;
    teams[`${k}1`] = (await db.team.create({ data: { tournamentId: upperId, name: `Club ${k}`, startingRank: i + 1, leagueClubId: clubs[k], clubTeamNumber: 1, clubAdminsDelegated: true } })).id;
    teams[`${k}2`] = (await db.team.create({ data: { tournamentId: lowerId, name: `Club ${k} II`, startingRank: i + 1, leagueClubId: clubs[k], clubTeamNumber: 2, clubAdminsDelegated: true } })).id;
  }
  await db.clubOfficial.create({ data: { userId: users.adminA.id, clubId: clubs.A, role: "CLUB_ADMIN" } });
  await db.teamOfficial.createMany({
    data: [
      { userId: users.capA2.id, teamId: teams.A2, role: "CAPTAIN" },
      { userId: users.capB2.id, teamId: teams.B2, role: "CAPTAIN" },
    ],
  });
  // Club A's first team: 16 regulars (the WTO's maximum list).
  for (let i = 1; i <= 16; i++) await added("director", "A", `A1 regular ${i}`, { teamNumber: 1, ratingNational: 2200 - i * 10 });
}, 120_000);

describe("a team's list (§ 12 (1) / (3))", () => {
  test("the 17th place: the director accepts it, a club admin is refused", async () => {
    const blockedRes = await add("director", "A", "Seventeen", { teamNumber: 1 });
    expect(blockedRes.status).toBe(409);
    const body = await json(blockedRes);
    expect(body.code).toBe("SQUAD_LIST_TOO_LONG");
    expect(body.block).toMatchObject({ overridable: true });

    const club = await add("adminA", "A", "Seventeen", { teamNumber: 1 });
    expect(club.status).toBe(409);
    expect((await json(club)).block).toMatchObject({ code: "SQUAD_LIST_TOO_LONG", overridable: false });

    const id = await added("director", "A", "Seventeen", { teamNumber: 1 }, "?ack=SQUAD_LIST_TOO_LONG");
    // An unrelated later change of the accepted list is not blocked again.
    as("director");
    expect((await squadEntryRoute.PATCH(req("PATCH", { ratingNational: 1234 }), entryParams(id))).status).toBe(200);
    as("director");
    expect((await squadEntryRoute.DELETE(req("DELETE"), entryParams(id))).status).toBe(204);
  });

  test("the same team as regular and reserve is refused (400)", async () => {
    const res = await add("director", "A", "Twice", { teamNumber: 2, reserveTeamNumber: 2 });
    expect(res.status).toBe(400);
  });

  test("a reserve only in a higher team: II → I is fine, I → II is SQUAD_RESERVE_NOT_HIGHER", async () => {
    // Team I's list is full (16): the reserve makes it 17, accepted here.
    const up = await added("director", "A", "Up Reserve", { teamNumber: 2, reserveTeamNumber: 1 }, "?ack=SQUAD_LIST_TOO_LONG");
    expect((await db.squadEntry.findUniqueOrThrow({ where: { id: up } })).reserveRank).toBe(1);
    const down = await add("director", "B", "Down Reserve", { teamNumber: 1, reserveTeamNumber: 2 });
    expect(down.status).toBe(409);
    expect((await json(down)).code).toBe("SQUAD_RESERVE_NOT_HIGHER");
  });

  test("a second regular team across clubs: SQUAD_TOO_MANY_TEAMS, for the club admin not acceptable", async () => {
    await added("director", "B", "Wanderer", { teamNumber: 2, fideId: "4711001" });
    const director = await add("director", "A", "Wanderer", { teamNumber: 2, fideId: "4711001" });
    expect(director.status).toBe(409);
    expect((await json(director)).code).toBe("SQUAD_TOO_MANY_TEAMS");

    const club = await add("adminA", "A", "Wanderer", { teamNumber: 2, fideId: "4711001" });
    expect(club.status).toBe(409);
    // (How the block names the other club's team to a club admin: team-lists-label.test.ts.)
    expect((await json(club)).block).toMatchObject({ code: "SQUAD_TOO_MANY_TEAMS", overridable: false });
  });
});

describe("changes during the season (§ 12 (2), § 6 (3))", () => {
  let roundIds: string[] = [];
  beforeAll(async () => {
    // The Bezirksliga (3 rounds) has started: round 1 paired.
    roundIds = [];
    for (const n of [1, 2, 3]) roundIds.push((await db.round.create({ data: { tournamentId: lowerId, roundNumber: n, status: n === 1 ? "PAIRED" : "PENDING" } })).id);
  });

  test("a club admin's entry after the start is a PENDING late entry; the approval mails the division's officials", async () => {
    mails.length = 0;
    const id = await added("adminA", "A", "Late Starter", { teamNumber: 2 });
    const row = await db.squadEntry.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: "PENDING", lateEntry: true });
    as("director");
    expect((await squadEntryRoute.PATCH(req("PATCH", { status: "APPROVED" }), entryParams(id))).status).toBe(200);
    // Every official of every team of the Bezirksliga (A II and B II), one mail per address.
    expect(mails.map((m) => m.to).sort()).toEqual(["capa2@example.org", "capb2@example.org"]);
    expect(mails[0].subject).toBe("leagueMail.lateApprovedSubject");
  });

  test("a rejection mails the club's admins", async () => {
    mails.length = 0;
    const id = await added("adminA", "A", "Late Rejected", { teamNumber: 2 });
    as("director");
    expect((await squadEntryRoute.PATCH(req("PATCH", { status: "REJECTED" }), entryParams(id))).status).toBe(200);
    expect(mails.map((m) => m.to)).toEqual(["admina@example.org"]);
  });

  test("a move between teams once the division started: SQUAD_MOVE_AFTER_START (§ 12 (2) Satz 4)", async () => {
    const id = await added("director", "A", "Stays Put", { teamNumber: 2 });
    as("adminA");
    const club = await squadEntryRoute.PATCH(req("PATCH", { teamNumber: 3 }), entryParams(id));
    expect(club.status).toBe(409);
    expect((await json(club)).block).toMatchObject({ code: "SQUAD_MOVE_AFTER_START", overridable: false });
    as("director");
    const director = await squadEntryRoute.PATCH(req("PATCH", { teamNumber: 3 }), entryParams(id));
    expect(director.status).toBe(409);
    expect((await json(director)).code).toBe("SQUAD_MOVE_AFTER_START");
    expect((await squadEntryRoute.PATCH(req("PATCH", { teamNumber: 3 }, "?ack=SQUAD_MOVE_AFTER_START"), entryParams(id))).status).toBe(200);
  });

  test("a reorder within a started team's list is a move too", async () => {
    as("director");
    const list = (await db.squadEntry.findMany({ where: { leagueClubId: clubs.A }, orderBy: { rank: "asc" } })).map((e) => e.id);
    // Swap the last two entries of team II (by club rank).
    const teamTwo = (await db.squadEntry.findMany({ where: { leagueClubId: clubs.A, teamNumber: 2, status: { not: "REJECTED" } }, orderBy: { rank: "asc" } })).map((e) => e.id);
    expect(teamTwo.length).toBeGreaterThanOrEqual(2);
    const [x, y] = teamTwo.slice(-2);
    const order = list.map((id) => (id === x ? y : id === y ? x : id));
    as("adminA");
    const res = await squadOrderRoute.PUT(req("PUT", { leagueClubId: clubs.A, entryIds: order }), seasonParams());
    expect(res.status).toBe(409);
    expect((await json(res)).block).toMatchObject({ code: "SQUAD_MOVE_AFTER_START", overridable: false });
  });

  test("closed once the third-last round is played: a club admin gets a plain 409, the director a block", async () => {
    await db.round.update({ where: { id: roundIds[0] }, data: { status: "COMPLETED" } });
    const club = await add("adminA", "A", "Too Late", { teamNumber: 2 });
    expect(club.status).toBe(409);
    const clubBody = await json(club);
    expect(clubBody.code).toBe("squadWindowClosed");
    expect(clubBody.block).toBeUndefined();

    const director = await add("director", "A", "Too Late", { teamNumber: 2 });
    expect(director.status).toBe(409);
    expect((await json(director)).block).toMatchObject({ code: "SQUAD_WINDOW_CLOSED", overridable: true });
    const id = await added("director", "A", "Too Late", { teamNumber: 2 }, "?ack=SQUAD_WINDOW_CLOSED");
    expect((await db.squadEntry.findUniqueOrThrow({ where: { id } })).lateEntry).toBe(true);
    // An entry on no team of a started division is judged by the season deadline only (none set): it passes.
    const free = await added("adminA", "A", "On No Team");
    expect(await db.squadEntry.findUniqueOrThrow({ where: { id: free } })).toMatchObject({ status: "PENDING", lateEntry: false });
  });
});

describe("participation (§ 12 (1) Satz 2; the officials' route)", () => {
  test("a captain confirms; too few regulars or after the deadline only the director accepts", async () => {
    // Club B's team II has one regular (Wanderer): fewer than the 8 boards.
    as("capB2");
    const short = await officialParticipationRoute.PUT(req("PUT", { confirmed: true }), { params: Promise.resolve({ teamId: teams.B2 }) });
    expect(short.status).toBe(409);
    expect((await json(short)).block).toMatchObject({ code: "SQUAD_TOO_FEW_REGULARS", overridable: false });

    as("director");
    const directorShort = await directorParticipationRoute.PUT(req("PUT", { confirmed: true }), { params: Promise.resolve({ id: lowerId, teamId: teams.B2 }) });
    expect(directorShort.status).toBe(409);
    expect((await json(directorShort)).code).toBe("SQUAD_TOO_FEW_REGULARS");

    // Club A's team I (Landesliga, not a captain's team here): the club admin confirms it (delegated team).
    as("adminA");
    const delegated = await officialParticipationRoute.PUT(req("PUT", { confirmed: true }), { params: Promise.resolve({ teamId: teams.A1 }) });
    expect(delegated.status).toBe(200);
    expect((await json(delegated)).participationConfirmedAt).not.toBeNull();

    // A stranger, and a captain of another team: 403.
    as("stranger");
    expect((await officialParticipationRoute.PUT(req("PUT", { confirmed: true }), { params: Promise.resolve({ teamId: teams.A2 }) })).status).toBe(403);
    as("capB2");
    expect((await officialParticipationRoute.PUT(req("PUT", { confirmed: true }), { params: Promise.resolve({ teamId: teams.A2 }) })).status).toBe(403);

    // After the deadline: the captain is refused.
    await db.event.update({ where: { id: seasonId }, data: { participationDeadline: new Date("2020-01-01T12:00:00Z") } });
    as("capA2");
    const late = await officialParticipationRoute.PUT(req("PUT", { confirmed: true }), { params: Promise.resolve({ teamId: teams.A2 }) });
    expect(late.status).toBe(409);
    expect((await json(late)).block).toMatchObject({ code: "PARTICIPATION_AFTER_DEADLINE", overridable: false });
    await db.event.update({ where: { id: seasonId }, data: { participationDeadline: null } });
  });

  test("the readiness notice names the teams without a confirmation (round 1 of a lineup division)", async () => {
    const t = await db.tournament.findUniqueOrThrow({ where: { id: upperId } });
    const notices = await loadParticipationNotices(t, 1);
    expect(notices).toMatchObject([{ code: "TEAM_PARTICIPATION_UNCONFIRMED", params: { teams: "Club B", count: 1 } }]);
    expect(await loadParticipationNotices(t, 2)).toEqual([]);
  });
});

describe("joint teams (§ 7)", () => {
  test("a second club in a division that does not allow joint teams is an explained block", async () => {
    as("director");
    const params = { params: Promise.resolve({ id: lowerId, teamId: teams.A2 }) };
    const body = { leagueClubId: clubs.A, clubTeamNumber: 2, secondLeagueClubId: clubs.B };
    const blockedRes = await teamClubRoute.PUT(req("PUT", body), params);
    expect(blockedRes.status).toBe(409);
    expect((await json(blockedRes)).code).toBe("SQUAD_JOINT_TEAM_NOT_ALLOWED");
    const ok = await teamClubRoute.PUT(req("PUT", { ...body, acknowledge: ["SQUAD_JOINT_TEAM_NOT_ALLOWED"] }), params);
    expect(ok.status).toBe(200);
    expect((await db.team.findUniqueOrThrow({ where: { id: teams.A2 } })).secondLeagueClubId).toBe(clubs.B);
    // Sent again unchanged: no block; the club unchanged without the field keeps it.
    expect((await teamClubRoute.PUT(req("PUT", body), params)).status).toBe(200);
    expect((await teamClubRoute.PUT(req("PUT", { leagueClubId: clubs.A, clubTeamNumber: 2 }), params)).status).toBe(200);
    expect((await db.team.findUniqueOrThrow({ where: { id: teams.A2 } })).secondLeagueClubId).toBe(clubs.B);
    // A division that allows them: no block.
    await db.tournament.update({ where: { id: upperId }, data: { leagueSquadRules: JSON.stringify({ allowJointTeams: true }) } });
    const upper = await teamClubRoute.PUT(req("PUT", { leagueClubId: clubs.A, clubTeamNumber: 1, secondLeagueClubId: clubs.B }), { params: Promise.resolve({ id: upperId, teamId: teams.A1 }) });
    expect(upper.status).toBe(200);
  });
});
