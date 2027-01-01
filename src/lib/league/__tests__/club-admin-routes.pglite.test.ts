/**
 * Club admins on the squad list, club and venue routes (team leagues, Phase 5
 * review M3 and the untested-path list), on a real Prisma client over PGlite
 * with every guard real (only the session is mocked):
 * - M3: a club admin's change of a decision fact (person, team number, guest
 *   flag, validity, rank) puts an approved or rejected entry back to PENDING;
 *   a display fact (rating) does not; after the squad deadline such a change
 *   is SQUAD_AFTER_DEADLINE, not overridable for the club admin (only the
 *   director accepts it); the director's own edits keep the decision;
 * - another club's list, data and venues: refused for a club admin;
 * - a decision (`status`) by a club admin: 403; a captain who is no club admin
 *   and a revoked club admin: 403.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-club-admin-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string; email: string; name: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));

const { db } = await import("@/lib/db");
const squadsRoute = await import("@/app/api/league/seasons/[id]/squads/route");
const squadEntryRoute = await import("@/app/api/league/seasons/[id]/squads/[entryId]/route");
const squadOrderRoute = await import("@/app/api/league/seasons/[id]/squads/order/route");
const clubRoute = await import("@/app/api/league/clubs/[id]/route");
const venuesRoute = await import("@/app/api/league/clubs/[id]/venues/route");
const venueRoute = await import("@/app/api/league/clubs/[id]/venues/[venueId]/route");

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
let seasonId = "";
const venueB = { id: "" };

const seasonParams = () => ({ params: Promise.resolve({ id: seasonId }) });
const entryParams = (entryId: string) => ({ params: Promise.resolve({ id: seasonId, entryId }) });
const entry = (id: string) => db.squadEntry.findUniqueOrThrow({ where: { id } });

/** A fresh approved entry of a club, added by the director (who approves at once). */
async function approvedEntry(club: string, name: string, extra: Record<string, unknown> = {}): Promise<string> {
  as("director");
  const res = await squadsRoute.POST(req("POST", { leagueClubId: clubs[club], name, approve: true, ...extra }), seasonParams());
  expect(res.status).toBe(201);
  const id = ((await res.json()) as { id: string }).id;
  expect((await entry(id)).status).toBe("APPROVED");
  return id;
}

const setDeadline = (d: Date | null) => db.event.update({ where: { id: seasonId }, data: { squadDeadline: d } });

beforeAll(async () => {
  for (const [key, role] of [
    ["director", "ARBITER"],
    ["adminA", "PLAYER"],
    ["adminB", "PLAYER"],
    ["capA", "PLAYER"],
  ] as const) {
    const u = await db.user.create({ data: { email: `${key.toLowerCase()}@example.org`, name: key, role } });
    users[key] = { id: u.id, role, email: u.email, name: key };
  }
  seasonId = (await db.event.create({ data: { name: "Season", publicSlug: "season-ca", createdById: users.director.id, kind: "LEAGUE_SEASON" } })).id;
  const divisionId = (
    await db.tournament.create({
      data: { name: "Division", publicSlug: "division-ca", type: "RR_TEAM", rounds: 3, boardCount: 4, createdById: users.director.id, eventId: seasonId, leagueLineups: true },
    })
  ).id;
  for (const [i, k] of ["A", "B"].entries()) {
    clubs[k] = (await db.leagueClub.create({ data: { name: `Club ${k}`, createdById: users.director.id } })).id;
    await db.team.create({ data: { tournamentId: divisionId, name: `Club ${k}`, startingRank: i + 1, leagueClubId: clubs[k], clubTeamNumber: 1, clubAdminsDelegated: true } });
  }
  const teamA = await db.team.findFirstOrThrow({ where: { leagueClubId: clubs.A } });
  await db.teamOfficial.create({ data: { userId: users.capA.id, teamId: teamA.id, role: "CAPTAIN" } });
  await db.clubOfficial.createMany({
    data: [
      { userId: users.adminA.id, clubId: clubs.A, role: "CLUB_ADMIN" },
      { userId: users.adminB.id, clubId: clubs.B, role: "CLUB_ADMIN" },
    ],
  });
  venueB.id = (await db.clubVenue.create({ data: { clubId: clubs.B, number: 1, name: "Hall B" } })).id;
}, 120_000);

describe("M3: a club admin's change of an approved entry goes back to the director", () => {
  test.each([
    ["the name", { name: "Someone Else" }],
    ["the FIDE id", { fideId: "1234567" }],
    ["the team number", { teamNumber: 2 }],
    ["the guest flag", { isGuest: true }],
    ["the validity", { validUntil: "2030-06-30" }],
  ])("%s: APPROVED → PENDING, approval stamps cleared", async (_label, patch) => {
    const id = await approvedEntry("A", `Entry ${Math.random()}`);
    as("adminA");
    const res = await squadEntryRoute.PATCH(req("PATCH", patch), entryParams(id));
    expect(res.status).toBe(200);
    const after = await entry(id);
    expect(after.status).toBe("PENDING");
    expect(after.approvedAt).toBeNull();
    expect(after.approvedById).toBeNull();
  });

  test("a rating change and a resent unchanged value keep the approval", async () => {
    const id = await approvedEntry("A", "Rated Player", { fideId: "7654321" });
    as("adminA");
    expect((await squadEntryRoute.PATCH(req("PATCH", { ratingNational: 2100, fideId: "7654321", name: "Rated Player" }), entryParams(id))).status).toBe(200);
    const after = await entry(id);
    expect(after.status).toBe("APPROVED");
    expect(after.ratingNational).toBe(2100);
  });

  test("a rejected entry the club admin corrects is PENDING again", async () => {
    const id = await approvedEntry("A", "Rejected Player");
    as("director");
    expect((await squadEntryRoute.PATCH(req("PATCH", { status: "REJECTED" }), entryParams(id))).status).toBe(200);
    as("adminA");
    expect((await squadEntryRoute.PATCH(req("PATCH", { birthDate: "1990" }), entryParams(id))).status).toBe(200);
    expect((await entry(id)).status).toBe("PENDING");
  });

  test("the director's own edit keeps the decision", async () => {
    const id = await approvedEntry("A", "Director Edit");
    as("director");
    expect((await squadEntryRoute.PATCH(req("PATCH", { teamNumber: 1 }), entryParams(id))).status).toBe(200);
    expect((await entry(id)).status).toBe("APPROVED");
  });

  test("a decision by a club admin is refused (403), the entry unchanged", async () => {
    const id = await approvedEntry("A", "No Decision");
    as("adminA");
    const res = await squadEntryRoute.PATCH(req("PATCH", { status: "REJECTED" }), entryParams(id));
    expect(res.status).toBe(403);
    expect((await entry(id)).status).toBe("APPROVED");
  });

  test("a reorder by a club admin: every decided entry whose rank changes is PENDING; the director's reorder keeps them", async () => {
    // A fresh club list so the ranks are known.
    const club = await db.leagueClub.create({ data: { name: "Club C", createdById: users.director.id } });
    const division = await db.tournament.findFirstOrThrow({ where: { eventId: seasonId } });
    await db.team.create({ data: { tournamentId: division.id, name: "Club C", startingRank: 3, leagueClubId: club.id, clubTeamNumber: 1, clubAdminsDelegated: true } });
    await db.clubOfficial.create({ data: { userId: users.adminA.id, clubId: club.id, role: "CLUB_ADMIN" } });
    clubs.C = club.id;
    const [c1, c2, c3] = [await approvedEntry("C", "C1"), await approvedEntry("C", "C2"), await approvedEntry("C", "C3")];
    as("director");
    expect((await squadOrderRoute.PUT(req("PUT", { leagueClubId: club.id, entryIds: [c2, c1, c3] }), seasonParams())).status).toBe(200);
    expect((await db.squadEntry.findMany({ where: { id: { in: [c1, c2, c3] } } })).every((e) => e.status === "APPROVED")).toBe(true);
    as("adminA");
    expect((await squadOrderRoute.PUT(req("PUT", { leagueClubId: club.id, entryIds: [c1, c2, c3] }), seasonParams())).status).toBe(200);
    expect((await entry(c1)).status).toBe("PENDING");
    expect((await entry(c2)).status).toBe("PENDING");
    expect((await entry(c3)).status).toBe("APPROVED");
    expect((await entry(c1)).rank).toBe(1);
  });
});

describe("M3: after the squad deadline only the director accepts a change", () => {
  afterEach(() => setDeadline(null));

  test("a club admin's change of a decision fact is SQUAD_AFTER_DEADLINE, not overridable, even when acknowledged", async () => {
    const id = await approvedEntry("A", "Late Change");
    await setDeadline(new Date("2020-01-01T12:00:00Z"));
    as("adminA");
    for (const query of ["", "?ack=SQUAD_AFTER_DEADLINE"]) {
      const res = await squadEntryRoute.PATCH(req("PATCH", { name: "Swapped Person" }, query), entryParams(id));
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.code).toBe("SQUAD_AFTER_DEADLINE");
      expect(body.directorOnly).toBe(true);
      expect(body.block.overridable).toBe(false);
      expect(body.block.ack).toBeNull();
    }
    const after = await entry(id);
    expect(after.name).toBe("Late Change");
    expect(after.status).toBe("APPROVED");
    // A display fact is not a change the deadline guards.
    expect((await squadEntryRoute.PATCH(req("PATCH", { ratingNational: 1800 }), entryParams(id))).status).toBe(200);
  });

  test("a club admin's reorder and new entry after the deadline: 409, not overridable", async () => {
    const a = await approvedEntry("B", "B Late 1");
    const b = await approvedEntry("B", "B Late 2");
    const list = (await db.squadEntry.findMany({ where: { leagueClubId: clubs.B }, orderBy: { rank: "asc" } })).map((e) => e.id);
    await setDeadline(new Date("2020-01-01T12:00:00Z"));
    as("adminB");
    const swapped = list.map((e) => (e === a ? b : e === b ? a : e));
    const order = await squadOrderRoute.PUT(req("PUT", { leagueClubId: clubs.B, entryIds: swapped }), seasonParams());
    expect(order.status).toBe(409);
    expect((await order.json()).block.overridable).toBe(false);
    expect((await entry(a)).status).toBe("APPROVED");
    const add = await squadsRoute.POST(req("POST", { leagueClubId: clubs.B, name: "Newcomer", acknowledge: ["SQUAD_AFTER_DEADLINE"] }), seasonParams());
    expect(add.status).toBe(409);
    expect((await add.json()).block.overridable).toBe(false);
  });

  test("final review: a club admin's delete is a list change too — after the deadline 409; before it the entries moving up are PENDING", async () => {
    await setDeadline(null);
    const top = await approvedEntry("B", "B Delete Top");
    const below = await approvedEntry("B", "B Delete Below");
    await setDeadline(new Date("2020-01-01T12:00:00Z"));
    as("adminB");
    const late = await squadEntryRoute.DELETE(req("DELETE"), entryParams(top));
    expect(late.status).toBe(409);
    expect((await late.json()).block).toMatchObject({ code: "SQUAD_AFTER_DEADLINE", overridable: false });
    expect(await db.squadEntry.count({ where: { id: top } })).toBe(1);
    await setDeadline(null);
    expect((await squadEntryRoute.DELETE(req("DELETE"), entryParams(top))).status).toBe(204);
    expect((await entry(below)).status).toBe("PENDING");
  });

  test("the director accepts it", async () => {
    const id = await approvedEntry("A", "Director Late");
    await setDeadline(new Date("2020-01-01T12:00:00Z"));
    as("director");
    expect((await squadEntryRoute.PATCH(req("PATCH", { name: "Director Late II" }), entryParams(id))).status).toBe(200);
    const blockedAdd = await squadsRoute.POST(req("POST", { leagueClubId: clubs.A, name: "Director Newcomer" }), seasonParams());
    expect(blockedAdd.status).toBe(409);
    expect((await blockedAdd.json()).block.overridable).toBe(true);
    const add = await squadsRoute.POST(req("POST", { leagueClubId: clubs.A, name: "Director Newcomer" }, "?ack=SQUAD_AFTER_DEADLINE"), seasonParams());
    expect(add.status).toBe(201);
  });
});

describe("another club, a captain, a revoked club admin", () => {
  test("a club admin never reads or writes another club's list", async () => {
    const idB = await approvedEntry("B", "B Only");
    as("adminA");
    expect((await squadsRoute.GET(req("GET", undefined, `?clubId=${clubs.B}`), seasonParams())).status).toBe(403);
    expect((await squadsRoute.GET(req("GET"), seasonParams())).status).toBe(403);
    expect((await squadsRoute.POST(req("POST", { leagueClubId: clubs.B, name: "Intruder" }), seasonParams())).status).toBe(403);
    expect((await squadEntryRoute.PATCH(req("PATCH", { name: "Hijacked" }), entryParams(idB))).status).toBe(403);
    expect((await squadEntryRoute.DELETE(req("DELETE"), entryParams(idB))).status).toBe(403);
    const listB = (await db.squadEntry.findMany({ where: { leagueClubId: clubs.B }, orderBy: { rank: "asc" } })).map((e) => e.id);
    expect((await squadOrderRoute.PUT(req("PUT", { leagueClubId: clubs.B, entryIds: [...listB].reverse() }), seasonParams())).status).toBe(403);
    expect((await entry(idB)).name).toBe("B Only");
    // Its own list it reads (and only it).
    const own = await squadsRoute.GET(req("GET", undefined, `?clubId=${clubs.A}`), seasonParams());
    expect(own.status).toBe(200);
    const body = (await own.json()) as { entries: { leagueClubId: string }[] };
    expect(body.entries.every((e) => e.leagueClubId === clubs.A)).toBe(true);
  });

  test("a captain who is no club admin cannot touch the list", async () => {
    const id = await approvedEntry("A", "Captain Target");
    as("capA");
    expect((await squadEntryRoute.PATCH(req("PATCH", { name: "Changed" }), entryParams(id))).status).toBe(403);
    expect((await squadsRoute.GET(req("GET", undefined, `?clubId=${clubs.A}`), seasonParams())).status).toBe(403);
  });

  test("a club admin removed is refused on the next request", async () => {
    const id = await approvedEntry("B", "Revoked Target");
    await db.clubOfficial.deleteMany({ where: { userId: users.adminB.id, clubId: clubs.B } });
    as("adminB");
    expect((await squadEntryRoute.PATCH(req("PATCH", { name: "Changed" }), entryParams(id))).status).toBe(403);
    expect((await clubRoute.PUT(req("PUT", { name: "Renamed B" }), { params: Promise.resolve({ id: clubs.B }) })).status).toBe(403);
    await db.clubOfficial.create({ data: { userId: users.adminB.id, clubId: clubs.B, role: "CLUB_ADMIN" } });
  });

  test("club data and venues: the own club; another club only as every account reads it", async () => {
    as("adminA");
    expect((await clubRoute.PUT(req("PUT", { name: "Club A renamed" }), { params: Promise.resolve({ id: clubs.A }) })).status).toBe(200);
    expect((await clubRoute.PUT(req("PUT", { name: "Club B hijacked" }), { params: Promise.resolve({ id: clubs.B }) })).status).toBe(403);
    const otherClub = await json(await clubRoute.GET(req("GET"), { params: Promise.resolve({ id: clubs.B }) }));
    expect(otherClub).toMatchObject({ canEdit: false, contactsHidden: true, contactEmail: null });
    const ownClub = await json(await clubRoute.GET(req("GET"), { params: Promise.resolve({ id: clubs.A }) }));
    expect(ownClub.canEdit).toBe(true);
    expect((await db.leagueClub.findUniqueOrThrow({ where: { id: clubs.B } })).name).toBe("Club B");

    expect((await venuesRoute.POST(req("POST", { name: "Hall A" }), { params: Promise.resolve({ id: clubs.A }) })).status).toBeLessThan(300);
    expect((await venuesRoute.POST(req("POST", { name: "Intruder hall" }), { params: Promise.resolve({ id: clubs.B }) })).status).toBe(403);
    // Another club's venue through the own club's path: not found, untouched.
    const put = await venueRoute.PUT(req("PUT", { name: "Moved" }), { params: Promise.resolve({ id: clubs.A, venueId: venueB.id }) });
    expect(put.status).toBe(404);
    const del = await venueRoute.DELETE(req("DELETE"), { params: Promise.resolve({ id: clubs.A, venueId: venueB.id }) });
    expect(del.status).toBe(404);
    expect((await venueRoute.PUT(req("PUT", { name: "Moved" }), { params: Promise.resolve({ id: clubs.B, venueId: venueB.id }) })).status).toBe(403);
    expect((await db.clubVenue.findUniqueOrThrow({ where: { id: venueB.id } })).name).toBe("Hall B");
  });
});
