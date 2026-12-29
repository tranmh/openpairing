/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/tournaments/[id]/players/update-ratings — behavioral companion
 * to the static update-ratings-guard.test.ts. Pins the match-field dispatch
 * (FIDE lists → fideId/ratingInternational, NATIONAL → nationalId/
 * ratingNational), the no-op fast path, the field-copy rules, birthDate
 * parsing, the audit gate (mid-tournament + actual deltas only), and the
 * 6-field outcome breakdown.
 *
 * The breakdown exists because of a production report: a TRF-imported
 * tournament has every `nationalId` NULL, so a DWZ refresh used to answer
 * "0 of 0 updated" with no way to tell WHY. The route must now count those
 * players as `unmatched` instead of filtering them out of the query.
 */

/** The response shape every success path must satisfy. */
type Outcome = {
  total: number;
  matched: number;
  unmatched: number;
  notFoundInList: number;
  unchanged: number;
  updated: number;
};

function expectInvariants(body: Record<string, unknown>) {
  const o = body as Outcome;
  expect(o.total).toBe(o.unmatched + o.notFoundInList + o.unchanged + o.updated);
  expect(o.matched).toBe(o.total - o.unmatched);
  expect(o.matched).toBe(o.notFoundInList + o.unchanged + o.updated);
}

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    player: { findMany: vi.fn(), update: vi.fn() },
    ratingList: { findUnique: vi.fn() },
    ratingListEntry: { findMany: vi.fn() },
    round: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/audit", () => ({
  AUDIT_SAMPLE_CAP: 20,
  logAudit: vi.fn().mockResolvedValue(undefined),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";

const mockPlayerFindMany = vi.mocked(db.player.findMany);
const mockPlayerUpdate = vi.mocked(db.player.update);
const mockRatingListFindUnique = vi.mocked(db.ratingList.findUnique);
const mockEntryFindMany = vi.mocked(db.ratingListEntry.findMany);
const mockRoundCount = vi.mocked(db.round.count);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);

const params = Promise.resolve({ id: "t1" });

function jsonRequest(body: unknown): Request {
  return { json: () => Promise.resolve(body) } as Request;
}

async function callPost(body: unknown = { ratingListId: "rl-1" }) {
  const { POST } = await import("../update-ratings/route");
  return POST(jsonRequest(body), { params }) as unknown as Promise<{
    body: Record<string, unknown>;
    status: number;
  }>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  mockRoundCount.mockResolvedValue(0 as never);
  mockRatingListFindUnique.mockResolvedValue({ id: "rl-1", type: "NATIONAL" } as never);
  mockPlayerFindMany.mockResolvedValue([] as never);
  mockEntryFindMany.mockResolvedValue([] as never);
  mockPlayerUpdate.mockResolvedValue({} as never);
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      // The players lock answers the roster the read returned.
      $queryRaw: vi.fn(async () =>
        ((await mockPlayerFindMany.mock.results.at(-1)?.value) as { id: string }[]).map((p) => ({ id: p.id })),
      ),
      player: { update: mockPlayerUpdate },
    });
  });
});

describe("dispatch + fast paths", () => {
  test("unknown rating list → 404 ratingListNotFound", async () => {
    mockRatingListFindUnique.mockResolvedValue(null as never);
    const res = await callPost();
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "ratingListNotFound" });
  });

  test("the player query is NOT filtered by the match field — key-less players must stay visible", async () => {
    // Regression: filtering by `[matchField]: { not: null }` made TRF-imported
    // players (nationalId NULL) invisible, producing an unexplainable
    // "0 of 0 updated".
    await callPost();
    const args = mockPlayerFindMany.mock.calls[0]![0] as {
      where: Record<string, unknown>;
      select?: Record<string, boolean>;
    };
    expect(args.where).toEqual({ tournamentId: "t1" });
    // Still a cheap query: only the columns the matching loop reads.
    expect(args.select).toMatchObject({
      id: true,
      fideId: true,
      nationalId: true,
      ratingNational: true,
      ratingInternational: true,
    });
  });

  test("NATIONAL list matches entries on nationalId; FIDE-ish list matches on fideId", async () => {
    mockPlayerFindMany.mockResolvedValue([
      { id: "p1", nationalId: "N-1", fideId: "F-1", ratingNational: 0, ratingInternational: 0 },
    ] as never);
    await callPost();
    expect(mockEntryFindMany).toHaveBeenCalledWith({
      where: { ratingListId: "rl-1", nationalId: { in: ["N-1"] } },
    });

    mockRatingListFindUnique.mockResolvedValue({ id: "rl-2", type: "FIDE_STANDARD" } as never);
    await callPost({ ratingListId: "rl-2" });
    expect(mockEntryFindMany).toHaveBeenCalledWith({
      where: { ratingListId: "rl-2", fideId: { in: ["F-1"] } },
    });
  });

  test("DWZ list is national: matches on nationalId, never fideId", async () => {
    mockRatingListFindUnique.mockResolvedValue({ id: "rl-3", type: "DWZ" } as never);
    mockPlayerFindMany.mockResolvedValue([
      { id: "p1", nationalId: "N-1", fideId: "F-1", ratingNational: 0, ratingInternational: 0 },
    ] as never);
    await callPost({ ratingListId: "rl-3" });
    expect(mockEntryFindMany).toHaveBeenCalledWith({
      where: { ratingListId: "rl-3", nationalId: { in: ["N-1"] } },
    });
  });

  test("DWZ list rating lands on ratingNational, never ratingInternational", async () => {
    mockRatingListFindUnique.mockResolvedValue({ id: "rl-3", type: "DWZ" } as never);
    mockPlayerFindMany.mockResolvedValue([
      { id: "p1", nationalId: "C0327-123", fideId: "12345", ratingNational: 1800, ratingInternational: 2000 },
    ] as never);
    mockEntryFindMany.mockResolvedValue([
      { nationalId: "C0327-123", fideId: "12345", rating: 1850, title: null, kFactor: null, federation: null, club: null, sex: null, birthDate: null },
    ] as never);
    const res = await callPost({ ratingListId: "rl-3" });
    expect(res.body).toEqual({
      total: 1, matched: 1, unmatched: 0, notFoundInList: 0, unchanged: 0, updated: 1,
    });
    expectInvariants(res.body);
    expect(mockPlayerUpdate).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { ratingNational: 1850 },
    });
  });

  test("empty tournament → all-zero breakdown without touching entries", async () => {
    const res = await callPost();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      total: 0, matched: 0, unmatched: 0, notFoundInList: 0, unchanged: 0, updated: 0,
    });
    expectInvariants(res.body);
    expect(mockEntryFindMany).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

describe("outcome breakdown (why nothing was updated)", () => {
  test("player with a NULL nationalId is reported as `unmatched`, not silently dropped", async () => {
    // The exact production case: TRF import sets fideId + ratingNational but
    // never nationalId, then the arbiter refreshes against a DWZ list.
    mockRatingListFindUnique.mockResolvedValue({ id: "rl-dwz", type: "DWZ" } as never);
    mockPlayerFindMany.mockResolvedValue([
      { id: "p1", nationalId: null, fideId: "24680", ratingNational: 1700, ratingInternational: 1800 },
    ] as never);
    const res = await callPost({ ratingListId: "rl-dwz" });
    expect(res.body).toEqual({
      total: 1, matched: 0, unmatched: 1, notFoundInList: 0, unchanged: 0, updated: 0,
    });
    expectInvariants(res.body);
    // Nothing to look up, nothing to write.
    expect(mockEntryFindMany).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("an empty-string id counts as unmatched too", async () => {
    mockPlayerFindMany.mockResolvedValue([
      { id: "p1", nationalId: "", fideId: null, ratingNational: 0, ratingInternational: 0 },
    ] as never);
    const res = await callPost();
    expect(res.body).toMatchObject({ total: 1, matched: 0, unmatched: 1, updated: 0 });
    expectInvariants(res.body);
  });

  test("a typo'd id that matches no entry is `notFoundInList`, never `unmatched`", async () => {
    mockPlayerFindMany.mockResolvedValue([
      { id: "p1", nationalId: "N-TYPO", fideId: null, ratingNational: 1800, ratingInternational: 0 },
    ] as never);
    mockEntryFindMany.mockResolvedValue([] as never);
    const res = await callPost();
    expect(res.body).toEqual({
      total: 1, matched: 1, unmatched: 0, notFoundInList: 1, unchanged: 0, updated: 0,
    });
    expectInvariants(res.body);
    expect(mockPlayerUpdate).not.toHaveBeenCalled();
  });

  test("a matched entry with no field difference is `unchanged`, not `notFoundInList`", async () => {
    mockPlayerFindMany.mockResolvedValue([
      { id: "p1", nationalId: "N-1", fideId: null, ratingNational: 1800, ratingInternational: 0 },
    ] as never);
    mockEntryFindMany.mockResolvedValue([
      { nationalId: "N-1", rating: 1800, title: null, kFactor: null, federation: null, club: null, sex: null, birthDate: null },
    ] as never);
    const res = await callPost();
    expect(res.body).toEqual({
      total: 1, matched: 1, unmatched: 0, notFoundInList: 0, unchanged: 1, updated: 0,
    });
    expectInvariants(res.body);
  });

  test("mixed roster: every player lands in exactly one bucket and the invariant holds", async () => {
    mockPlayerFindMany.mockResolvedValue([
      // no key at all → unmatched
      { id: "p1", nationalId: null, fideId: "1", ratingNational: 1500, ratingInternational: 0 },
      { id: "p2", nationalId: null, fideId: null, ratingNational: 0, ratingInternational: 0 },
      // key on file, absent from this list → notFoundInList
      { id: "p3", nationalId: "N-GONE", fideId: null, ratingNational: 1600, ratingInternational: 0 },
      // key on file, matched, identical → unchanged
      { id: "p4", nationalId: "N-SAME", fideId: null, ratingNational: 1700, ratingInternational: 0 },
      // key on file, matched, different → updated
      { id: "p5", nationalId: "N-NEW", fideId: null, ratingNational: 1800, ratingInternational: 0 },
    ] as never);
    mockEntryFindMany.mockResolvedValue([
      { nationalId: "N-SAME", rating: 1700, title: null, kFactor: null, federation: null, club: null, sex: null, birthDate: null },
      { nationalId: "N-NEW", rating: 1850, title: null, kFactor: null, federation: null, club: null, sex: null, birthDate: null },
    ] as never);
    const res = await callPost();
    expect(res.body).toEqual({
      total: 5, matched: 3, unmatched: 2, notFoundInList: 1, unchanged: 1, updated: 1,
    });
    expectInvariants(res.body);
    expect(mockPlayerUpdate).toHaveBeenCalledTimes(1);
    expect(mockPlayerUpdate).toHaveBeenCalledWith({
      where: { id: "p5" },
      data: { ratingNational: 1850 },
    });
    // Only keyed players are looked up in the list.
    expect(mockEntryFindMany).toHaveBeenCalledWith({
      where: { ratingListId: "rl-1", nationalId: { in: ["N-GONE", "N-SAME", "N-NEW"] } },
    });
  });

  test("FIDE list: a player with only a nationalId is unmatched (wrong key for this list)", async () => {
    mockRatingListFindUnique.mockResolvedValue({ id: "rl-2", type: "FIDE_STANDARD" } as never);
    mockPlayerFindMany.mockResolvedValue([
      { id: "p1", nationalId: "N-1", fideId: null, ratingNational: 1800, ratingInternational: 0 },
    ] as never);
    const res = await callPost({ ratingListId: "rl-2" });
    expect(res.body).toMatchObject({ total: 1, matched: 0, unmatched: 1 });
    expectInvariants(res.body);
  });
});

describe("field-copy rules (NATIONAL list)", () => {
  const PLAYER = {
    id: "p1",
    nationalId: "N-1",
    fideId: null,
    ratingNational: 1800,
    ratingInternational: 2000,
  };

  beforeEach(() => {
    mockPlayerFindMany.mockResolvedValue([PLAYER] as never);
  });

  test("changed rating lands on ratingNational (never ratingInternational) and counts as updated", async () => {
    mockEntryFindMany.mockResolvedValue([
      { nationalId: "N-1", rating: 1850, title: null, kFactor: null, federation: null, club: null, sex: null, birthDate: null },
    ] as never);
    const res = await callPost();
    expect(res.body).toEqual({
      total: 1, matched: 1, unmatched: 0, notFoundInList: 0, unchanged: 0, updated: 1,
    });
    expect(mockPlayerUpdate).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { ratingNational: 1850 },
    });
  });

  test("identical rating and all-null extras → nothing to update", async () => {
    mockEntryFindMany.mockResolvedValue([
      { nationalId: "N-1", rating: 1800, title: null, kFactor: null, federation: null, club: null, sex: null, birthDate: null },
    ] as never);
    const res = await callPost();
    expect(res.body).toEqual({
      total: 1, matched: 1, unmatched: 0, notFoundInList: 0, unchanged: 1, updated: 0,
    });
    expect(mockPlayerUpdate).not.toHaveBeenCalled();
  });

  test("non-null metadata (title/kFactor/federation/club/sex) is copied; year-only birthDate becomes Jan 1 UTC", async () => {
    mockEntryFindMany.mockResolvedValue([
      {
        nationalId: "N-1",
        rating: null,
        title: "FM",
        kFactor: 20,
        federation: "GER",
        club: "SC Test",
        sex: "M",
        birthDate: "1990",
      },
    ] as never);
    await callPost();
    expect(mockPlayerUpdate).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: {
        title: "FM",
        kFactor: 20,
        federation: "GER",
        club: "SC Test",
        sex: "M",
        birthDate: new Date("1990-01-01T00:00:00.000Z"),
      },
    });
  });

  test("unparseable birthDate is dropped instead of writing an Invalid Date", async () => {
    mockEntryFindMany.mockResolvedValue([
      { nationalId: "N-1", rating: null, title: "FM", kFactor: null, federation: null, club: null, sex: null, birthDate: "garbage" },
    ] as never);
    await callPost();
    const data = (mockPlayerUpdate.mock.calls[0]![0] as { data: Record<string, unknown> }).data;
    expect(data).toEqual({ title: "FM" });
  });
});

describe("active-club healing (DWZ lists)", () => {
  // Player.nationalId is a per-club membership number. A player stored under
  // a PASSIVE membership row must still get their ACTIVE club stamped
  // (user report: a player active at Plochingen, shown with the other club).
  const PLAYER = {
    id: "p1",
    nationalId: "A0001-11", // passive membership's number
    fideId: null,
    ratingNational: 1637,
    ratingInternational: 1652,
    club: "SGem Vaihingen/Rohr",
  };

  beforeEach(() => {
    mockRatingListFindUnique.mockResolvedValue({ id: "rl-dwz", type: "DWZ" } as never);
    mockPlayerFindMany.mockResolvedValue([PLAYER] as never);
  });

  function mockEntries(opts: {
    matched: Record<string, unknown>;
    activeRows: Record<string, unknown>[];
  }) {
    mockEntryFindMany.mockImplementation((async (args: unknown) => {
      const where = (args as { where: Record<string, unknown> }).where;
      if (where.membershipActive === true) return opts.activeRows as never;
      return [opts.matched] as never;
    }) as never);
  }

  test("matched row is a passive membership → club comes from the person's active row", async () => {
    mockEntries({
      matched: {
        nationalId: "A0001-11", pkz: "PKZ7", membershipActive: false,
        club: "SGem Vaihingen/Rohr", rating: 1637,
        title: null, kFactor: null, federation: null, sex: null, birthDate: null,
      },
      activeRows: [{ pkz: "PKZ7", club: "SF Plochingen" }],
    });
    await callPost({ ratingListId: "rl-dwz" });
    const data = (mockPlayerUpdate.mock.calls[0]![0] as { data: Record<string, unknown> }).data;
    expect(data.club).toBe("SF Plochingen");
  });

  test("matched row passive, NO active row on file → club left untouched", async () => {
    mockEntries({
      matched: {
        nationalId: "A0001-11", pkz: "PKZ7", membershipActive: false,
        club: "SGem Vaihingen/Rohr", rating: 1700,
        title: null, kFactor: null, federation: null, sex: null, birthDate: null,
      },
      activeRows: [],
    });
    await callPost({ ratingListId: "rl-dwz" });
    const data = (mockPlayerUpdate.mock.calls[0]![0] as { data: Record<string, unknown> }).data;
    expect(data).not.toHaveProperty("club");
    expect(data.ratingNational).toBe(1700);
  });

  test("matched row IS the active membership → its club is written as before", async () => {
    mockEntries({
      matched: {
        nationalId: "A0001-11", pkz: "PKZ7", membershipActive: true,
        club: "SF Plochingen", rating: 1637,
        title: null, kFactor: null, federation: null, sex: null, birthDate: null,
      },
      activeRows: [{ pkz: "PKZ7", club: "SF Plochingen" }],
    });
    await callPost({ ratingListId: "rl-dwz" });
    const data = (mockPlayerUpdate.mock.calls[0]![0] as { data: Record<string, unknown> }).data;
    expect(data.club).toBe("SF Plochingen");
  });

  test("legacy data (membershipActive null everywhere) keeps today's behavior", async () => {
    mockEntries({
      matched: {
        nationalId: "A0001-11", pkz: "PKZ7", membershipActive: null,
        // A club other than the player's: an identical club is no change.
        club: "SV Legacy", rating: 1637,
        title: null, kFactor: null, federation: null, sex: null, birthDate: null,
      },
      activeRows: [],
    });
    await callPost({ ratingListId: "rl-dwz" });
    const data = (mockPlayerUpdate.mock.calls[0]![0] as { data: Record<string, unknown> }).data;
    expect(data.club).toBe("SV Legacy");
  });
});

describe("audit gate", () => {
  const setup = (roundCount: number) => {
    mockRoundCount.mockResolvedValue(roundCount as never);
    mockPlayerFindMany.mockResolvedValue([
      { id: "p1", nationalId: "N-1", fideId: null, ratingNational: 1800, ratingInternational: 0 },
    ] as never);
    mockEntryFindMany.mockResolvedValue([
      { nationalId: "N-1", rating: 1850, title: null, kFactor: null, federation: null, club: null, sex: null, birthDate: null },
    ] as never);
  };

  test("pre-R1 rating refresh writes NO audit row", async () => {
    setup(0);
    await callPost();
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("mid-tournament refresh with deltas writes RATING_UPDATED_VIA_LIST with the sample", async () => {
    setup(2);
    await callPost();
    expect(logAudit).toHaveBeenCalledTimes(1);
    const audit = vi.mocked(logAudit).mock.calls[0]![0] as unknown as {
      type: string;
      payload: Record<string, unknown>;
    };
    expect(audit.type).toBe("RATING_UPDATED_VIA_LIST");
    expect(audit.payload).toMatchObject({
      ratingListId: "rl-1",
      ratingListType: "NATIONAL",
      matchField: "nationalId",
      updatedPlayerCount: 1,
      totalConsidered: 1,
      sample: [{ playerId: "p1", delta: { old: 1800, new: 1850 } }],
    });
  });

  test("mid-tournament refresh that only copies metadata (no rating delta) writes NO audit row", async () => {
    mockRoundCount.mockResolvedValue(2 as never);
    mockPlayerFindMany.mockResolvedValue([
      { id: "p1", nationalId: "N-1", fideId: null, ratingNational: 1800, ratingInternational: 0 },
    ] as never);
    mockEntryFindMany.mockResolvedValue([
      { nationalId: "N-1", rating: 1800, title: "FM", kFactor: null, federation: null, club: null, sex: null, birthDate: null },
    ] as never);
    await callPost();
    expect(mockPlayerUpdate).toHaveBeenCalledTimes(1); // title copied
    expect(logAudit).not.toHaveBeenCalled();
  });
});
