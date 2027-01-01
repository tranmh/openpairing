/**
 * The league club routes (team leagues, docs/plans/team-leagues.md, Phase 2):
 * club list / create / update / delete and the venues, driven through the
 * route handlers with the guards and the database mocked.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth-helpers", () => ({
  requireArbiterOrAdmin: vi.fn(),
  requireAuth: vi.fn(),
  officialSessionRefusal: vi.fn(async () => null),
  requireLeagueClubAccess: vi.fn(),
  // Phase 5: the club's data and venues also open to its admins (the guard's own tests: officials-guards.pglite.test.ts).
  requireClubOfficialAccess: vi.fn(),
  checkOwnership: vi.fn((role: string, userId: string, createdById: string) => role === "ADMIN" || userId === createdById),
}));
vi.mock("@/lib/db", () => {
  const db = {
    leagueClub: { create: vi.fn(), findFirst: vi.fn(async () => null), update: vi.fn(), delete: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    clubVenue: { findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn(), findUnique: vi.fn() },
    team: { count: vi.fn(), findMany: vi.fn(async () => []) },
    clubOfficial: { findMany: vi.fn(async () => []) },
    $queryRaw: vi.fn(async () => []),
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  return { db };
});

vi.mock("@/lib/league/officials-route", async (original) => ({ ...(await original<object>()), auditClubOfficial: vi.fn() }));

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireArbiterOrAdmin, requireAuth, requireClubOfficialAccess, requireLeagueClubAccess } from "@/lib/auth-helpers";
import { GET as listClubs, POST as createClub } from "../clubs/route";
import { DELETE as deleteClub, GET as getClub, PUT as updateClub } from "../clubs/[id]/route";
import { POST as addVenue } from "../clubs/[id]/venues/route";
import { DELETE as deleteVenue, PUT as updateVenue } from "../clubs/[id]/venues/[venueId]/route";

const arbiter = { session: { user: { id: "u1", role: "ARBITER" } }, user: { id: "u1", role: "ARBITER" } };
const params = <P>(p: P) => ({ params: Promise.resolve(p) });
const json = (url: string, method: string, body: unknown) =>
  new Request(`http://localhost${url}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireArbiterOrAdmin).mockResolvedValue(arbiter as never);
  vi.mocked(requireAuth).mockResolvedValue(arbiter as never);
  vi.mocked(requireLeagueClubAccess).mockResolvedValue({ session: arbiter.session, club: { id: "c1", createdById: "u1" } } as never);
  vi.mocked(requireClubOfficialAccess).mockResolvedValue({ ...arbiter, club: { id: "c1", createdById: "u1" }, via: "owner" } as never);
});

describe("GET / POST /api/league/clubs", () => {
  it("answers the guard's refusal (a player: 403)", async () => {
    vi.mocked(requireArbiterOrAdmin).mockResolvedValue({ error: NextResponse.json({ error: "forbidden" }, { status: 403 }) } as never);
    const res = await listClubs(new Request("http://localhost/api/league/clubs"), params({}));
    expect(res.status).toBe(403);
  });

  it("lists a page of clubs with the search", async () => {
    vi.mocked(db.leagueClub.count).mockResolvedValue(1 as never);
    vi.mocked(db.leagueClub.findMany).mockResolvedValue([
      { id: "c1", name: "SV Stuttgart", shortName: null, zps: "C0327", contactName: null, createdById: "u1", _count: { venues: 2, teams: 3 } },
    ] as never);
    const res = await listClubs(new Request("http://localhost/api/league/clubs?q=c0327&page=1"), params({}));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      total: 1,
      page: 1,
      pageSize: 50,
      clubs: [{ id: "c1", name: "SV Stuttgart", shortName: null, zps: "C0327", contactName: null, createdById: "u1", venueCount: 2, teamCount: 3, contactsHidden: false }],
    });
    const where = vi.mocked(db.leagueClub.findMany).mock.calls[0][0]!.where as { OR: unknown[] };
    expect(where.OR).toContainEqual({ zps: { equals: "C0327" } });
  });

  it("refuses a bad page size (400)", async () => {
    const res = await listClubs(new Request("http://localhost/api/league/clubs?pageSize=5000"), params({}));
    expect(res.status).toBe(400);
  });

  it("creates a club owned by the caller, blanks as null, the code upper-cased", async () => {
    vi.mocked(db.leagueClub.create).mockResolvedValue({ id: "c9" } as never);
    const res = await createClub(json("/api/league/clubs", "POST", { name: "SF Deizisau", zps: "c0505", contactEmail: "" }), params({}));
    expect(res.status).toBe(201);
    expect(vi.mocked(db.leagueClub.create).mock.calls[0][0].data).toMatchObject({
      name: "SF Deizisau",
      zps: "C0505",
      contactEmail: null,
      createdById: "u1",
      // Who creates a club is a member and its admin.
      members: { create: { userId: "u1" } },
      officials: { create: { userId: "u1", role: "CLUB_ADMIN" } },
    });
  });

  it("refuses an invalid body (400 with details)", async () => {
    const res = await createClub(json("/api/league/clubs", "POST", { name: "", zps: "C-03" }), params({}));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.details.map((d: { path: string[] }) => d.path[0]).sort()).toEqual(["name", "zps"]);
  });
});

describe("/api/league/clubs/[id]", () => {
  it("GET: 404 for an unknown club; canEdit for its creator", async () => {
    vi.mocked(db.leagueClub.findUnique).mockResolvedValueOnce(null as never);
    expect((await getClub(new Request("http://localhost"), params({ id: "x" }))).status).toBe(404);
    vi.mocked(db.leagueClub.findUnique).mockResolvedValueOnce({
      id: "c1", name: "A", createdById: "u2", contactEmail: "a@example.org", contactPhone: "1", contactName: "A", venues: [], teams: [],
    } as never);
    const res = await getClub(new Request("http://localhost"), params({ id: "c1" }));
    const body = await res.json();
    expect(body.canEdit).toBe(false);
    // Another organizer's club without a team of the caller's: no contact data (review finding 17).
    expect(body).toMatchObject({ contactsHidden: true, contactEmail: null, contactPhone: null, contactName: null });
  });

  it("PUT goes through the owner guard", async () => {
    vi.mocked(requireClubOfficialAccess).mockResolvedValue({ error: NextResponse.json({ error: "forbidden" }, { status: 403 }) } as never);
    const res = await updateClub(json("/api/league/clubs/c1", "PUT", { name: "B" }), params({ id: "c1" }));
    expect(res.status).toBe(403);
    expect(db.leagueClub.update).not.toHaveBeenCalled();
  });

  it("DELETE refuses a club that fields teams (409), deletes one that does not", async () => {
    vi.mocked(db.team.count).mockResolvedValueOnce(2 as never);
    const refused = await deleteClub(new Request("http://localhost", { method: "DELETE" }), params({ id: "c1" }));
    expect(refused.status).toBe(409);
    expect((await refused.json()).error).toBe("leagueApi.clubHasTeams");
    expect(db.leagueClub.delete).not.toHaveBeenCalled();

    vi.mocked(db.team.count).mockResolvedValueOnce(0 as never);
    const ok = await deleteClub(new Request("http://localhost", { method: "DELETE" }), params({ id: "c1" }));
    expect(ok.status).toBe(200);
    expect(db.leagueClub.delete).toHaveBeenCalledWith({ where: { id: "c1" } });
  });
});

describe("venues", () => {
  it("POST takes the next free number; a taken number given: 409", async () => {
    vi.mocked(db.clubVenue.findMany).mockResolvedValue([{ number: 1 }, { number: 3 }] as never);
    vi.mocked(db.clubVenue.create).mockImplementation((async (args: { data: unknown }) => args.data) as never);
    const res = await addVenue(json("/api/league/clubs/c1/venues", "POST", { name: "Bürgerhaus", city: "Stuttgart" }), params({ id: "c1" }));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ number: 2, name: "Bürgerhaus", city: "Stuttgart", address: null, clubId: "c1" });

    const taken = await addVenue(json("/api/league/clubs/c1/venues", "POST", { name: "Schule", number: 3 }), params({ id: "c1" }));
    expect(taken.status).toBe(409);
  });

  it("PUT / DELETE of a venue of another club: 404", async () => {
    vi.mocked(db.clubVenue.updateMany).mockResolvedValue({ count: 0 } as never);
    expect((await updateVenue(json("/x", "PUT", { name: "A" }), params({ id: "c1", venueId: "v9" }))).status).toBe(404);
    vi.mocked(db.clubVenue.deleteMany).mockResolvedValue({ count: 0 } as never);
    expect((await deleteVenue(new Request("http://localhost", { method: "DELETE" }), params({ id: "c1", venueId: "v9" }))).status).toBe(404);
    expect(vi.mocked(db.clubVenue.deleteMany).mock.calls[0][0]).toEqual({ where: { id: "v9", clubId: "c1" } });
  });
});
