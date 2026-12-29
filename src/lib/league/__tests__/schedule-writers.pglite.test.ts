/**
 * The schedule writers of a league season (Phase 3 review findings 6, 7, 18)
 * on a real Prisma client over PGlite (every migration applied, a throwaway
 * data directory) — the row locks and the writes run as in production:
 * - the season calendar PUT patches: an unlisted round keeps its day, an
 *   unchanged day writes no row and no audit entry, `replace: true` makes the
 *   list the whole calendar; a moved match day pushes once per round of moved
 *   matches (the single "moved" notification, deduplicated per device in
 *   `composeRoundRescheduledMessages`);
 * - a central venue of a club without a team in the season: 400, nothing written;
 * - the match-day PUT: same scope rule, the push of the moved matches;
 * - the venue PUT refreshes the snapshots of the matches and central rounds
 *   that name the venue and moves their change stamps (iCal SEQUENCE);
 * - one open postponement request per match (the partial unique index).
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-schedule-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: { user: { id: "", role: "ADMIN", email: "d@league.test", name: "Director" } }, permission: "OWNER" }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ ...actor, tournament: {} })),
  requireConfigPermission: vi.fn(async () => null),
  requireEventAccess: vi.fn(async () => ({ ...actor, event: {} })),
  requireLeagueClubAccess: vi.fn(async () => ({ ...actor, club: {} })),
  requireClubOfficialAccess: vi.fn(async () => ({ ...actor, club: {}, via: "owner" })),
}));
vi.mock("@/lib/push/change", async (orig) => ({
  ...(await orig<typeof import("@/lib/push/change")>()),
  fireRoundRescheduled: vi.fn(),
}));

const { db } = await import("@/lib/db");
const { fireRoundRescheduled } = await import("@/lib/push/change");
const calendarRoute = await import("@/app/api/league/seasons/[id]/calendar/route");
const matchDayRoute = await import("@/app/api/tournaments/[id]/match-days/[roundNumber]/route");
const venueRoute = await import("@/app/api/league/clubs/[id]/venues/[venueId]/route");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const put = (body: unknown) =>
  new Request("http://localhost/x", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

let seasonId = "";
let divisionId = "";
let clubId = "";
let foreignClubId = "";
let venueId = "";
let foreignVenueId = "";
let round1Id = "";
let matchId = "";

beforeAll(async () => {
  const owner = await db.user.create({ data: { email: "d@league.test", name: "Director", role: "ADMIN" } });
  actor.session.user.id = owner.id;
  seasonId = (await db.event.create({ data: { name: "Season", publicSlug: "season", createdById: owner.id, kind: "LEAGUE_SEASON" } })).id;
  divisionId = (
    await db.tournament.create({
      data: { name: "Division", publicSlug: "division", type: "RR_TEAM", rounds: 3, boardCount: 1, createdById: owner.id, eventId: seasonId },
    })
  ).id;
  clubId = (await db.leagueClub.create({ data: { name: "Home club", createdById: owner.id } })).id;
  foreignClubId = (await db.leagueClub.create({ data: { name: "Other organizer's club", createdById: owner.id } })).id;
  venueId = (await db.clubVenue.create({ data: { clubId, number: 1, name: "Old hall", address: "Road 1" } })).id;
  foreignVenueId = (await db.clubVenue.create({ data: { clubId: foreignClubId, number: 1, name: "Far away" } })).id;
  const home = await db.team.create({ data: { tournamentId: divisionId, name: "Home", startingRank: 1, leagueClubId: clubId } });
  const away = await db.team.create({ data: { tournamentId: divisionId, name: "Away", startingRank: 2 } });
  round1Id = (await db.round.create({ data: { tournamentId: divisionId, roundNumber: 1, status: "PAIRED" } })).id;
  matchId = (
    await db.teamPairing.create({
      data: { roundId: round1Id, matchNumber: 1, homeTeamId: home.id, awayTeamId: away.id, venueId, venueNumber: 1, venueName: "Old hall", venueAddress: "Road 1" },
    })
  ).id;
}, 120_000);

beforeEach(() => vi.mocked(fireRoundRescheduled).mockClear());

const day = (roundNumber: number, dateTime: string, extra: object = {}) => ({ roundNumber, dateTime, ...extra });
const days = async () =>
  (await db.roundSchedule.findMany({ where: { tournamentId: divisionId }, orderBy: { roundNumber: "asc" } })).map((d) => [
    d.roundNumber,
    d.dateTime?.toISOString() ?? null,
  ]);
const auditCount = () => db.tournamentAuditEvent.count({ where: { tournamentId: divisionId, type: "SCHEDULE_UPDATED" } });

describe("season calendar PUT (review finding 18)", () => {
  const params = () => ({ params: Promise.resolve({ id: seasonId }) });

  it("writes the listed rounds and pushes the moved match once", async () => {
    const res = await calendarRoute.PUT(
      put({ divisions: [{ tournamentId: divisionId, matchDays: [day(1, "2026-10-04T12:00:00Z"), day(2, "2026-11-08T12:00:00Z")] }] }),
      params(),
    );
    expect(res.status).toBe(200);
    expect(await days()).toEqual([
      [1, "2026-10-04T12:00:00.000Z"],
      [2, "2026-11-08T12:00:00.000Z"],
    ]);
    expect(fireRoundRescheduled).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fireRoundRescheduled).mock.calls[0][0]).toBe(round1Id);
    expect(vi.mocked(fireRoundRescheduled).mock.calls[0][1].map((m) => m.homeTeamId)).toHaveLength(1);
  });

  it("patch: an unlisted round keeps its day; an unchanged day writes nothing (no audit, no push)", async () => {
    const audits = await auditCount();
    const before = await db.roundSchedule.findFirstOrThrow({ where: { tournamentId: divisionId, roundNumber: 1 } });
    const res = await calendarRoute.PUT(
      put({ divisions: [{ tournamentId: divisionId, matchDays: [day(1, "2026-10-04T12:00:00Z"), day(3, "2026-12-06T12:00:00Z")] }] }),
      params(),
    );
    expect(res.status).toBe(200);
    expect(await days()).toEqual([
      [1, "2026-10-04T12:00:00.000Z"],
      [2, "2026-11-08T12:00:00.000Z"],
      [3, "2026-12-06T12:00:00.000Z"],
    ]);
    const after = await db.roundSchedule.findFirstOrThrow({ where: { tournamentId: divisionId, roundNumber: 1 } });
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
    expect(await auditCount()).toBe(audits + 1); // round 3 changed
    expect(fireRoundRescheduled).not.toHaveBeenCalled(); // round 3 has no matches yet
  });

  it("replace: true makes the list the whole calendar", async () => {
    const res = await calendarRoute.PUT(
      put({ replace: true, divisions: [{ tournamentId: divisionId, matchDays: [day(2, "2026-11-08T12:00:00Z")] }] }),
      params(),
    );
    expect(res.status).toBe(200);
    expect(await days()).toEqual([[2, "2026-11-08T12:00:00.000Z"]]);
    // Round 1's match lost its date: a change, pushed.
    expect(fireRoundRescheduled).toHaveBeenCalledTimes(1);
  });

  it("a central venue of a club without a team in the season: 400 venueNotInSeason, nothing written", async () => {
    const before = await days();
    const res = await calendarRoute.PUT(
      put({ divisions: [{ tournamentId: divisionId, matchDays: [day(1, "2026-10-05T12:00:00Z", { isCentral: true, centralVenueId: foreignVenueId })] }] }),
      params(),
    );
    expect(res.status).toBe(400);
    expect(await days()).toEqual(before);
  });

  it("a date without an offset is refused (review finding 11)", async () => {
    const res = await calendarRoute.PUT(put({ divisions: [{ tournamentId: divisionId, matchDays: [day(1, "2026-10-05T12:00")] }] }), params());
    expect(res.status).toBe(400);
  });
});

describe("match-day PUT", () => {
  const params = (roundNumber: number) => ({ params: Promise.resolve({ id: divisionId, roundNumber: String(roundNumber) }) });

  it("sets the day under the locks and pushes the moved match", async () => {
    const res = await matchDayRoute.PUT(put({ dateTime: "2026-10-11T12:00:00+02:00", isCentral: true, centralVenueId: venueId }), params(1));
    expect(res.status).toBe(200);
    const row = await db.roundSchedule.findFirstOrThrow({ where: { tournamentId: divisionId, roundNumber: 1 } });
    expect(row.dateTime?.toISOString()).toBe("2026-10-11T10:00:00.000Z");
    expect(row.centralVenueName).toBe("Old hall");
    expect(fireRoundRescheduled).toHaveBeenCalledTimes(1);
  });

  it("a central venue of a club without a team in the season: 400", async () => {
    const res = await matchDayRoute.PUT(put({ dateTime: "2026-10-11T12:00:00Z", isCentral: true, centralVenueId: foreignVenueId }), params(1));
    expect(res.status).toBe(400);
    expect(fireRoundRescheduled).not.toHaveBeenCalled();
  });
});

describe("venue PUT (review finding 6)", () => {
  it("refreshes the snapshots of the matches and central rounds naming the venue and moves their stamps", async () => {
    const res = await venueRoute.PUT(
      put({ number: 1, name: "New hall", address: "Avenue 2", city: "Ulm" }),
      { params: Promise.resolve({ id: clubId, venueId }) },
    );
    expect(res.status).toBe(200);
    const match = await db.teamPairing.findUniqueOrThrow({ where: { id: matchId } });
    expect(match.venueName).toBe("New hall");
    expect(match.venueAddress).toContain("Avenue 2");
    expect(match.factsChangedAt).not.toBeNull();
    const central = await db.roundSchedule.findFirstOrThrow({ where: { tournamentId: divisionId, roundNumber: 1 } });
    expect(central.centralVenueName).toBe("New hall");
  });
});

describe("one open postponement request per match (review findings 9 / 21)", () => {
  it("the partial unique index refuses a second open request; a decided one does not count", async () => {
    const base = { tournamentId: divisionId, teamPairingId: matchId, proposedAt: new Date("2026-10-18T12:00:00Z") };
    await db.postponementRequest.create({ data: { ...base, status: "WITHDRAWN" } });
    const open = await db.postponementRequest.create({ data: { ...base, status: "REQUESTED" } });
    await expect(db.postponementRequest.create({ data: { ...base, status: "CONSENTED" } })).rejects.toThrow();
    await db.postponementRequest.update({ where: { id: open.id }, data: { status: "CLOSED" } });
    await expect(db.postponementRequest.create({ data: { ...base, status: "REQUESTED" } })).resolves.toBeTruthy();
  });
});
