/**
 * The league match facts and postponement routes (team leagues, Phase 3):
 * set a match's facts, postpone it directly (the division's rules as
 * explained blocks), request → consent → approve a postponement; team
 * tournaments only; the round lock before the match.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess: vi.fn(), requireTournamentReadAccess: vi.fn() }));
vi.mock("@/lib/audit", async () => (await import("@/test/mocks/audit")).auditMock());
vi.mock("@/lib/rounds/lock", () => ({ lockRound: vi.fn(async () => "PAIRED") }));
vi.mock("@/lib/league/match-facts-load", async (orig) => {
  const actual = await orig<typeof import("@/lib/league/match-facts-load")>();
  const { NO_MATCH_FACTS } = await import("@/lib/league/match-facts");
  return {
    ...actual,
    loadMatchFacts: vi.fn(async () => new Map([["m1", NO_MATCH_FACTS]])),
    // The match's effective date: its round's day.
    resolveMatchFacts: vi.fn(async () => new Map([["m1", { ...NO_MATCH_FACTS, at: new Date("2026-10-04T12:00:00Z") }]])),
  };
});
vi.mock("@/lib/db", () => {
  const db = {
    tournament: { findUnique: vi.fn() },
    teamPairing: { findFirst: vi.fn(), update: vi.fn() },
    clubVenue: { findUnique: vi.fn() },
    leagueClub: { findUnique: vi.fn() },
    // The clubs of the division (review finding 7): c1 fields a team in it.
    team: { findMany: vi.fn(async () => [{ tournamentId: "d1", leagueClubId: "c1" }]) },
    postponementRequest: { count: vi.fn(), create: vi.fn(), findFirst: vi.fn(), update: vi.fn(), findMany: vi.fn() },
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  return { db };
});

import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { lockRound } from "@/lib/rounds/lock";
import { PATCH as patchFacts } from "../[matchId]/route";
import { POST as requestPostponement } from "../[matchId]/postponements/route";
import { PATCH as actOnRequest } from "../../postponements/[requestId]/route";

const req = (method: string, b?: unknown, query = "") =>
  new Request(`http://localhost/x${query}`, { method, headers: { "content-type": "application/json" }, ...(b ? { body: JSON.stringify(b) } : {}) });
const matchParams = { params: Promise.resolve({ id: "d1", matchId: "m1" }) };
const requestParams = { params: Promise.resolve({ id: "d1", requestId: "q1" }) };

const openBoards = [{ result: "WHITE_WIN", blackPlayerId: "p2" }, { result: "NOT_PLAYED", blackPlayerId: "p4" }];
const match = (over: object = {}) => ({
  id: "m1",
  roundId: "r1",
  homeTeamId: "h",
  awayTeamId: "a",
  scheduledAt: null,
  venueId: null,
  venueNumber: null,
  venueName: null,
  venueAddress: null,
  hostClubId: null,
  postponedFrom: null,
  clubRemark: null,
  directorRemark: null,
  factsChangedAt: null,
  round: { roundNumber: 2, tournamentId: "d1" },
  homeTeam: { name: "H", leagueClubId: null },
  awayTeam: { name: "A", leagueClubId: null },
  boardPairings: openBoards,
  ...over,
});
const request = (over: object = {}) => ({
  id: "q1",
  teamPairingId: "m1",
  status: "REQUESTED",
  proposedAt: new Date("2026-10-11T12:00:00Z"),
  previousAt: new Date("2026-10-04T12:00:00Z"),
  reason: null,
  requestedByTeamId: null,
  consentNote: null,
  consentAt: null,
  decisionNote: null,
  decidedAt: null,
  blocksAccepted: [],
  createdAt: new Date(),
  updatedAt: new Date(),
  requestedBy: null,
  consentBy: null,
  decidedBy: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    session: { user: { id: "u1", role: "ARBITER" } },
    tournament: { id: "d1" },
    permission: "OWNER",
  } as never);
  vi.mocked(db.tournament.findUnique).mockResolvedValue({ id: "d1", type: "RR_TEAM", postponeOnlyEarlier: false, postponeNoticeDays: null } as never);
  vi.mocked(db.teamPairing.findFirst).mockImplementation((async (a: { select?: object }) =>
    a.select && "boardPairings" in a.select ? match() : { roundId: "r1" }) as never);
  vi.mocked(db.postponementRequest.count).mockResolvedValue(0 as never);
  vi.mocked(db.postponementRequest.create).mockImplementation((async (a: { data: object }) => request(a.data)) as never);
  vi.mocked(db.postponementRequest.update).mockImplementation((async (a: { data: object }) => request(a.data)) as never);
  vi.mocked(db.postponementRequest.findFirst).mockImplementation((async (a: { select?: object }) =>
    a.select && "teamPairing" in a.select ? { teamPairingId: "m1", teamPairing: { roundId: "r1" } } : request()) as never);
});

describe("PATCH team match facts", () => {
  it("an individual tournament has no match facts: 400", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({ id: "d1", type: "SWISS", postponeOnlyEarlier: false, postponeNoticeDays: null } as never);
    expect((await patchFacts(req("PATCH", { clubRemark: "x" }), matchParams)).status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("sets a venue as a snapshot under the round lock, audited as SCHEDULE_UPDATED", async () => {
    vi.mocked(db.clubVenue.findUnique).mockResolvedValue({ id: "v1", clubId: "c1", number: 2, name: "Hall", address: "Road 1", city: "Ulm" } as never);
    const res = await patchFacts(req("PATCH", { venueId: "v1", clubRemark: "Parking behind" }), matchParams);
    expect(res.status).toBe(200);
    expect(lockRound).toHaveBeenCalledWith(db, "r1");
    expect(vi.mocked(db.teamPairing.update).mock.calls[0][0].data).toMatchObject({
      venueId: "v1",
      venueNumber: 2,
      venueName: "Hall",
      venueAddress: "Road 1, Ulm",
      clubRemark: "Parking behind",
    });
    expect(vi.mocked(logAudit).mock.calls.at(-1)![0]).toMatchObject({ type: "SCHEDULE_UPDATED", meta: { matchFacts: "updated" } });
  });

  it("an unknown venue: 404, nothing written", async () => {
    vi.mocked(db.clubVenue.findUnique).mockResolvedValue(null as never);
    expect((await patchFacts(req("PATCH", { venueId: "nope" }), matchParams)).status).toBe(404);
    expect(db.teamPairing.update).not.toHaveBeenCalled();
  });

  it("a direct postponement against 'only earlier' is an explained 409, accepted with acknowledge (BLOCK_OVERRIDDEN)", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue({ id: "d1", type: "RR_TEAM", postponeOnlyEarlier: true, postponeNoticeDays: null } as never);
    const body = { scheduledAt: "2026-10-11T12:00:00Z", postpone: true };
    const refused = await patchFacts(req("PATCH", body), matchParams);
    expect(refused.status).toBe(409);
    expect((await refused.json()).code).toBe("POSTPONEMENT_LATER_DATE");
    expect(db.teamPairing.update).not.toHaveBeenCalled();

    const accepted = await patchFacts(req("PATCH", { ...body, acknowledge: ["POSTPONEMENT_LATER_DATE"] }), matchParams);
    expect(accepted.status).toBe(200);
    expect(vi.mocked(db.teamPairing.update).mock.calls[0][0].data).toMatchObject({
      scheduledAt: new Date("2026-10-11T12:00:00Z"),
      postponedFrom: new Date("2026-10-04T12:00:00Z"),
    });
    expect(vi.mocked(logAudit).mock.calls.map((c) => c[0].type)).toEqual(["BLOCK_OVERRIDDEN", "SCHEDULE_UPDATED"]);
  });

  it("a decided match cannot be postponed (class ii)", async () => {
    vi.mocked(db.teamPairing.findFirst).mockImplementation((async (a: { select?: object }) =>
      a.select && "boardPairings" in a.select ? match({ boardPairings: [{ result: "DRAW", blackPlayerId: "p2" }] }) : { roundId: "r1" }) as never);
    const res = await patchFacts(req("PATCH", { scheduledAt: "2026-10-11T12:00:00Z", postpone: true, acknowledge: ["POSTPONEMENT_MATCH_DECIDED"] }), matchParams);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("POSTPONEMENT_MATCH_DECIDED");
  });
});

describe("PATCH team match facts — scoped ids and an open request (Phase 3 review findings 7 and 9)", () => {
  it("a venue of a club without a team in the division: 400 venueNotInDivision, nothing written", async () => {
    vi.mocked(db.clubVenue.findUnique).mockResolvedValue({ id: "v9", clubId: "c9", number: 1, name: "Elsewhere", address: null, city: null } as never);
    const res = await patchFacts(req("PATCH", { venueId: "v9" }), matchParams);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("leagueApi.venueNotInDivision");
    expect(db.teamPairing.update).not.toHaveBeenCalled();
  });

  it("a host club without a team in the season: 400 hostClubNotInSeason", async () => {
    vi.mocked(db.leagueClub.findUnique).mockResolvedValue({ id: "c9" } as never);
    const res = await patchFacts(req("PATCH", { hostClubId: "c9" }), matchParams);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("leagueApi.hostClubNotInSeason");
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("the venue of the match's host club is allowed", async () => {
    vi.mocked(db.team.findMany).mockResolvedValueOnce([
      { tournamentId: "d1", leagueClubId: "c1" },
      { tournamentId: "d2", leagueClubId: "c2" },
    ] as never);
    vi.mocked(db.tournament.findUnique).mockImplementation((async (a: { select?: object }) =>
      a.select && "eventId" in a.select
        ? { eventId: "e1" }
        : { id: "d1", type: "RR_TEAM", postponeOnlyEarlier: false, postponeNoticeDays: null }) as never);
    vi.mocked(db.leagueClub.findUnique).mockResolvedValue({ id: "c2" } as never);
    vi.mocked(db.clubVenue.findUnique).mockResolvedValue({ id: "v2", clubId: "c2", number: 1, name: "Host hall", address: null, city: null } as never);
    const res = await patchFacts(req("PATCH", { hostClubId: "c2", venueId: "v2" }), matchParams);
    expect(res.status).toBe(200);
    expect(vi.mocked(db.teamPairing.update).mock.calls[0][0].data).toMatchObject({ hostClubId: "c2", venueId: "v2" });
  });

  it("a date change while a postponement request is open: 409 POSTPONEMENT_OPEN_REQUEST (no stale approval later)", async () => {
    vi.mocked(db.postponementRequest.count).mockResolvedValue(1 as never);
    for (const body of [{ scheduledAt: "2026-10-11T12:00:00Z", postpone: true }, { scheduledAt: "2026-10-11T12:00:00Z" }]) {
      const res = await patchFacts(req("PATCH", body), matchParams);
      expect(res.status).toBe(409);
      expect((await res.json()).code).toBe("POSTPONEMENT_OPEN_REQUEST");
    }
    expect(db.teamPairing.update).not.toHaveBeenCalled();
    // A remark still saves.
    expect((await patchFacts(req("PATCH", { clubRemark: "Parking" }), matchParams)).status).toBe(200);
  });

  it("a date without an offset is refused (review finding 11)", async () => {
    const res = await patchFacts(req("PATCH", { scheduledAt: "2026-10-11T12:00" }), matchParams);
    expect(res.status).toBe(400);
  });

  it("withdrawing a request records who withdrew it", async () => {
    expect((await actOnRequest(req("PATCH", { action: "withdraw" }), requestParams)).status).toBe(200);
    expect(vi.mocked(db.postponementRequest.update).mock.calls[0][0].data).toMatchObject({ status: "WITHDRAWN", decidedById: "u1" });
  });
});

describe("postponement request → consent → approve", () => {
  it("POST records the request with the date it moves from", async () => {
    const res = await requestPostponement(req("POST", { proposedAt: "2026-10-11T12:00:00Z", reason: "Exams" }), matchParams);
    expect(res.status).toBe(201);
    expect(vi.mocked(db.postponementRequest.create).mock.calls[0][0].data).toMatchObject({
      tournamentId: "d1",
      teamPairingId: "m1",
      proposedAt: new Date("2026-10-11T12:00:00Z"),
      previousAt: new Date("2026-10-04T12:00:00Z"),
      reason: "Exams",
      requestedByTeamId: null,
      requestedById: "u1",
      status: "REQUESTED",
    });
  });

  it("a second open request: 409 POSTPONEMENT_OPEN_REQUEST", async () => {
    vi.mocked(db.postponementRequest.count).mockResolvedValue(1 as never);
    const res = await requestPostponement(req("POST", { proposedAt: "2026-10-11T12:00:00Z" }), matchParams);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("POSTPONEMENT_OPEN_REQUEST");
  });

  it("consent, then approve moves the match", async () => {
    expect((await actOnRequest(req("PATCH", { action: "consent" }), requestParams)).status).toBe(200);
    expect(vi.mocked(db.postponementRequest.update).mock.calls[0][0].data).toMatchObject({ status: "CONSENTED", consentById: "u1" });
    expect(db.teamPairing.update).not.toHaveBeenCalled();

    vi.mocked(db.postponementRequest.findFirst).mockImplementation((async (a: { select?: object }) =>
      a.select && "teamPairing" in a.select ? { teamPairingId: "m1", teamPairing: { roundId: "r1" } } : request({ status: "CONSENTED" })) as never);
    const res = await actOnRequest(req("PATCH", { action: "approve" }), requestParams);
    expect(res.status).toBe(200);
    expect(vi.mocked(db.teamPairing.update).mock.calls[0][0].data).toMatchObject({
      scheduledAt: new Date("2026-10-11T12:00:00Z"),
      postponedFrom: new Date("2026-10-04T12:00:00Z"),
    });
  });

  it("approve without consent asks for the acceptance first", async () => {
    const refused = await actOnRequest(req("PATCH", { action: "approve" }), requestParams);
    expect(refused.status).toBe(409);
    expect((await refused.json()).code).toBe("POSTPONEMENT_WITHOUT_CONSENT");
    expect(db.postponementRequest.update).not.toHaveBeenCalled();
    const ok = await actOnRequest(req("PATCH", { action: "approve", acknowledge: ["POSTPONEMENT_WITHOUT_CONSENT"] }), requestParams);
    expect(ok.status).toBe(200);
    expect(vi.mocked(db.postponementRequest.update).mock.calls[0][0].data).toMatchObject({ status: "APPROVED", blocksAccepted: ["POSTPONEMENT_WITHOUT_CONSENT"] });
  });

  it("a closed request takes no action; an unknown one: 404", async () => {
    vi.mocked(db.postponementRequest.findFirst).mockImplementation((async (a: { select?: object }) =>
      a.select && "teamPairing" in a.select ? { teamPairingId: "m1", teamPairing: { roundId: "r1" } } : request({ status: "REFUSED" })) as never);
    const res = await actOnRequest(req("PATCH", { action: "approve" }), requestParams);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("POSTPONEMENT_NOT_OPEN");
    vi.mocked(db.postponementRequest.findFirst).mockResolvedValue(null as never);
    expect((await actOnRequest(req("PATCH", { action: "refuse" }), requestParams)).status).toBe(404);
  });
});
