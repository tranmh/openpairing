import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

const mockPlayerFindFirst = vi.fn();
const mockRoundFindFirst = vi.fn();
const mockRoundUpsert = vi.fn();
const mockScheduleFindFirst = vi.fn();
const mockExcludedFindUnique = vi.fn();
const mockExcludedCreate = vi.fn();
const mockExcludedDeleteMany = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    player: { findFirst: (...args: unknown[]) => mockPlayerFindFirst(...args) },
    round: {
      findFirst: (...args: unknown[]) => mockRoundFindFirst(...args),
      upsert: (...args: unknown[]) => mockRoundUpsert(...args),
    },
    roundSchedule: {
      findFirst: (...args: unknown[]) => mockScheduleFindFirst(...args),
    },
    excludedRound: {
      findUnique: (...args: unknown[]) => mockExcludedFindUnique(...args),
      create: (...args: unknown[]) => mockExcludedCreate(...args),
      deleteMany: (...args: unknown[]) => mockExcludedDeleteMany(...args),
    },
  },
}));

const mockResolve = vi.fn();
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: (...args: unknown[]) => mockResolve(...args),
}));

const mockGetPortalEmail = vi.fn();
vi.mock("@/lib/portal-auth", () => ({
  getPortalEmail: (...args: unknown[]) => mockGetPortalEmail(...args),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

function swissTournament(overrides: Record<string, unknown> = {}) {
  return {
    id: "tournament-A",
    type: "SWISS",
    rounds: 7,
    byeRequestCutoffHours: 24,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue(swissTournament());
  mockGetPortalEmail.mockResolvedValue("player@example.com");
  mockPlayerFindFirst.mockResolvedValue({
    id: "player-1",
    tournamentId: "tournament-A",
    email: "player@example.com",
  });
  mockScheduleFindFirst.mockResolvedValue(null);
  mockExcludedFindUnique.mockResolvedValue(null);
  mockExcludedCreate.mockResolvedValue({ id: "ex-1" });
  // Default: no existing Round row; upsert creates the PENDING placeholder.
  mockRoundFindFirst.mockResolvedValue(null);
  mockRoundUpsert.mockResolvedValue({
    id: "round-future",
    roundNumber: 5,
    status: "PENDING",
  });
});

function fakeRequest(body: object): Request {
  return { json: async () => body } as unknown as Request;
}

async function callPost(body: object) {
  const { POST } = await import("../route");
  return (await POST(fakeRequest(body), {
    params: Promise.resolve({ slugOrId: "tournament-A" }),
  })) as unknown as { status: number; body: { error?: string; status?: string } };
}

async function callDelete(query: string) {
  const { DELETE } = await import("../route");
  return (await DELETE(
    { url: `http://x/api/byes?${query}` } as unknown as Request,
    { params: Promise.resolve({ slugOrId: "tournament-A" }) },
  )) as unknown as { status: number; body: { error?: string; ok?: boolean } };
}

describe("POST /byes — outer guards (Batch 20)", () => {
  it("404s for an unknown tournament before the portal cookie is read", async () => {
    mockResolve.mockResolvedValue(null);

    const res = await callPost({ playerId: "player-1", roundNumber: 2 });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("notFound");
    expect(mockGetPortalEmail).not.toHaveBeenCalled();
    expect(mockExcludedCreate).not.toHaveBeenCalled();
  });

  it("401s without a portal cookie before any body parse or player lookup", async () => {
    mockGetPortalEmail.mockResolvedValue(null);

    const res = await callPost({ playerId: "player-1", roundNumber: 2 });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("notAuthenticated");
    expect(mockPlayerFindFirst).not.toHaveBeenCalled();
  });

  it("DELETE mirrors both outer guards", async () => {
    mockResolve.mockResolvedValue(null);
    let res = await callDelete("playerId=player-1&roundId=round-4");
    expect(res.status).toBe(404);

    mockResolve.mockResolvedValue(swissTournament());
    mockGetPortalEmail.mockResolvedValue(null);
    res = await callDelete("playerId=player-1&roundId=round-4");
    expect(res.status).toBe(401);
    expect(mockExcludedDeleteMany).not.toHaveBeenCalled();
  });

  // The portal email is compared case-insensitively: Player.email is stored
  // as typed at registration ("Player@Example.com"), the cookie lower-cased.
  it("scopes the player lookup to id + tournament + portal email, case-insensitively (IDOR guard)", async () => {
    await callPost({ playerId: "player-1", roundNumber: 5 });

    expect(mockPlayerFindFirst).toHaveBeenCalledWith({
      where: {
        id: "player-1",
        tournamentId: "tournament-A",
        email: { equals: "player@example.com", mode: "insensitive" },
      },
    });
  });

  it("DELETE scopes its player lookup the same way", async () => {
    mockRoundFindFirst.mockResolvedValue({ id: "round-4", status: "PENDING" });
    await callDelete("playerId=player-1&roundId=round-4");
    expect(mockPlayerFindFirst.mock.calls[0][0].where.email).toEqual({ equals: "player@example.com", mode: "insensitive" });
  });
});

describe("POST /byes — future round without a Round row", () => {
  it("creates a PENDING placeholder Round and an APPROVED request before the cutoff", async () => {
    const res = await callPost({ playerId: "player-1", roundNumber: 5 });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe("APPROVED");

    // Placeholder round created (or reused) via upsert on the unique key
    expect(mockRoundUpsert).toHaveBeenCalledTimes(1);
    const upsertArgs = mockRoundUpsert.mock.calls[0][0];
    expect(upsertArgs.where).toEqual({
      tournamentId_roundNumber: { tournamentId: "tournament-A", roundNumber: 5 },
    });
    expect(upsertArgs.create).toMatchObject({
      tournamentId: "tournament-A",
      roundNumber: 5,
      status: "PENDING",
    });
    // Nothing may be (re)written on an existing round by the upsert
    expect(upsertArgs.update).toEqual({});

    expect(mockExcludedCreate).toHaveBeenCalledTimes(1);
    expect(mockExcludedCreate.mock.calls[0][0].data).toMatchObject({
      playerId: "player-1",
      roundId: "round-future",
      status: "APPROVED",
      requestedBy: "PLAYER",
    });
  });

  it("stores the request as PENDING when past the cutoff", async () => {
    // Round 5 starts in 2 hours, cutoff is 24h → past cutoff
    mockScheduleFindFirst.mockResolvedValue({
      dateTime: new Date(Date.now() + 2 * 60 * 60 * 1000),
    });

    const res = await callPost({ playerId: "player-1", roundNumber: 5 });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe("PENDING");
    expect(mockExcludedCreate.mock.calls[0][0].data.status).toBe("PENDING");
  });

  it("404s for a roundNumber beyond the tournament's round count and creates nothing", async () => {
    const res = await callPost({ playerId: "player-1", roundNumber: 8 });

    expect(res.status).toBe(404);
    expect(mockRoundUpsert).not.toHaveBeenCalled();
    expect(mockExcludedCreate).not.toHaveBeenCalled();
  });

  it("400s when neither roundId nor roundNumber is given", async () => {
    const res = await callPost({ playerId: "player-1" });

    expect(res.status).toBe(400);
    expect(mockExcludedCreate).not.toHaveBeenCalled();
  });
});

describe("POST /byes — tournament type gating", () => {
  it.each(["ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT", "KNOCKOUT_TEAM"])(
    "409s for %s tournaments (exclusions are only consumed by SWISS generation)",
    async (type) => {
      mockResolve.mockResolvedValue(swissTournament({ type }));

      const res = await callPost({ playerId: "player-1", roundNumber: 2 });

      expect(res.status).toBe(409);
      expect(mockRoundUpsert).not.toHaveBeenCalled();
      expect(mockExcludedCreate).not.toHaveBeenCalled();
    },
  );
});

describe("POST /byes — rounds that already exist", () => {
  it("never auto-approves for an already-PAIRED round: stores PENDING even before the cutoff", async () => {
    mockRoundFindFirst.mockResolvedValue({
      id: "round-2",
      roundNumber: 2,
      status: "PAIRED",
      tournamentId: "tournament-A",
    });
    // Round is 10 days away → comfortably before the cutoff
    mockScheduleFindFirst.mockResolvedValue({
      dateTime: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
    });

    const res = await callPost({ playerId: "player-1", roundId: "round-2" });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe("PENDING");
    expect(mockExcludedCreate.mock.calls[0][0].data.status).toBe("PENDING");
  });

  it("auto-approves before the cutoff for an existing PENDING (not yet paired) round", async () => {
    mockRoundFindFirst.mockResolvedValue({
      id: "round-4",
      roundNumber: 4,
      status: "PENDING",
      tournamentId: "tournament-A",
    });
    mockScheduleFindFirst.mockResolvedValue({
      dateTime: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
    });

    const res = await callPost({ playerId: "player-1", roundId: "round-4" });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe("APPROVED");
  });

  it("409s for a COMPLETED round", async () => {
    mockRoundFindFirst.mockResolvedValue({
      id: "round-1",
      roundNumber: 1,
      status: "COMPLETED",
      tournamentId: "tournament-A",
    });

    const res = await callPost({ playerId: "player-1", roundId: "round-1" });

    expect(res.status).toBe(409);
    expect(mockExcludedCreate).not.toHaveBeenCalled();
  });

  it("409s for an IN_PROGRESS round", async () => {
    mockRoundFindFirst.mockResolvedValue({
      id: "round-3",
      roundNumber: 3,
      status: "IN_PROGRESS",
      tournamentId: "tournament-A",
    });

    const res = await callPost({ playerId: "player-1", roundId: "round-3" });

    expect(res.status).toBe(409);
    expect(mockExcludedCreate).not.toHaveBeenCalled();
  });

  it("409s on a duplicate request", async () => {
    mockRoundFindFirst.mockResolvedValue({
      id: "round-4",
      roundNumber: 4,
      status: "PENDING",
      tournamentId: "tournament-A",
    });
    mockExcludedFindUnique.mockResolvedValue({ id: "ex-existing" });

    const res = await callPost({ playerId: "player-1", roundId: "round-4" });

    expect(res.status).toBe(409);
    expect(mockExcludedCreate).not.toHaveBeenCalled();
  });

  it("404s when the player does not belong to the portal email", async () => {
    mockPlayerFindFirst.mockResolvedValue(null);

    const res = await callPost({ playerId: "player-9", roundNumber: 5 });

    expect(res.status).toBe(404);
    expect(mockExcludedCreate).not.toHaveBeenCalled();
  });
});

describe("DELETE /byes", () => {
  it("removes only PLAYER-requested exclusions for the player/round", async () => {
    const res = await callDelete("playerId=player-1&roundId=round-4");

    expect(res.status).toBe(200);
    expect(mockExcludedDeleteMany).toHaveBeenCalledWith({
      where: { playerId: "player-1", roundId: "round-4", requestedBy: "PLAYER" },
    });
  });

  it("400s without playerId/roundId", async () => {
    const res = await callDelete("playerId=player-1");

    expect(res.status).toBe(400);
    expect(mockExcludedDeleteMany).not.toHaveBeenCalled();
  });
});

describe("DELETE /byes — round/exclusion state guards", () => {
  it("409s for an IN_PROGRESS round and deletes nothing", async () => {
    mockRoundFindFirst.mockResolvedValue({
      id: "round-3",
      roundNumber: 3,
      status: "IN_PROGRESS",
      tournamentId: "tournament-A",
    });

    const res = await callDelete("playerId=player-1&roundId=round-3");

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("roundAlreadyStarted");
    expect(mockExcludedDeleteMany).not.toHaveBeenCalled();
  });

  it("409s for a COMPLETED round and deletes nothing", async () => {
    mockRoundFindFirst.mockResolvedValue({
      id: "round-1",
      roundNumber: 1,
      status: "COMPLETED",
      tournamentId: "tournament-A",
    });

    const res = await callDelete("playerId=player-1&roundId=round-1");

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("roundAlreadyCompleted");
    expect(mockExcludedDeleteMany).not.toHaveBeenCalled();
  });

  it("409s for an APPROVED exclusion on a PAIRED round (pairings already reflect the bye)", async () => {
    mockRoundFindFirst.mockResolvedValue({
      id: "round-2",
      roundNumber: 2,
      status: "PAIRED",
      tournamentId: "tournament-A",
    });
    mockExcludedFindUnique.mockResolvedValue({
      id: "ex-1",
      status: "APPROVED",
      requestedBy: "PLAYER",
    });

    const res = await callDelete("playerId=player-1&roundId=round-2");

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("byeCancelContactArbiter");
    expect(mockExcludedDeleteMany).not.toHaveBeenCalled();
  });

  it("409s for an AUTO exclusion on a PAIRED round and deletes nothing", async () => {
    mockRoundFindFirst.mockResolvedValue({
      id: "round-2",
      roundNumber: 2,
      status: "PAIRED",
      tournamentId: "tournament-A",
    });
    mockExcludedFindUnique.mockResolvedValue({
      id: "ex-1",
      status: "AUTO",
      requestedBy: "PLAYER",
    });

    const res = await callDelete("playerId=player-1&roundId=round-2");

    expect(res.status).toBe(409);
    expect(mockExcludedDeleteMany).not.toHaveBeenCalled();
  });

  it("still deletes a PENDING request on a PAIRED round (arbiter has not acted yet)", async () => {
    mockRoundFindFirst.mockResolvedValue({
      id: "round-2",
      roundNumber: 2,
      status: "PAIRED",
      tournamentId: "tournament-A",
    });
    mockExcludedFindUnique.mockResolvedValue({
      id: "ex-1",
      status: "PENDING",
      requestedBy: "PLAYER",
    });

    const res = await callDelete("playerId=player-1&roundId=round-2");

    expect(res.status).toBe(200);
    expect(mockExcludedDeleteMany).toHaveBeenCalledWith({
      where: { playerId: "player-1", roundId: "round-2", requestedBy: "PLAYER" },
    });
  });

  it("still deletes on a PENDING (not yet generated) round regardless of exclusion status", async () => {
    mockRoundFindFirst.mockResolvedValue({
      id: "round-5",
      roundNumber: 5,
      status: "PENDING",
      tournamentId: "tournament-A",
    });
    mockExcludedFindUnique.mockResolvedValue({
      id: "ex-1",
      status: "APPROVED",
      requestedBy: "PLAYER",
    });

    const res = await callDelete("playerId=player-1&roundId=round-5");

    expect(res.status).toBe(200);
    expect(mockExcludedDeleteMany).toHaveBeenCalledWith({
      where: { playerId: "player-1", roundId: "round-5", requestedBy: "PLAYER" },
    });
  });
});

// A finished tournament's portal stays open (personal reports; the
// tournament-completed mail sends players there), its field does not: a bye
// request for a round that was never played would create a PENDING round
// in a COMPLETED tournament.
describe("/byes — a finished tournament", () => {
  it("POST answers 409 tournamentFinishedNoByes and writes nothing", async () => {
    mockResolve.mockResolvedValue(swissTournament({ status: "COMPLETED" }));
    const res = await callPost({ playerId: "player-1", roundNumber: 7 });
    expect(res).toEqual({ status: 409, body: { error: "tournamentFinishedNoByes" } });
    expect(mockRoundUpsert).not.toHaveBeenCalled();
    expect(mockExcludedCreate).not.toHaveBeenCalled();
  });

  it("DELETE answers 409 tournamentFinishedNoByes and deletes nothing", async () => {
    mockResolve.mockResolvedValue(swissTournament({ status: "COMPLETED" }));
    const res = await callDelete("playerId=player-1&roundId=round-4");
    expect(res).toEqual({ status: 409, body: { error: "tournamentFinishedNoByes" } });
    expect(mockExcludedDeleteMany).not.toHaveBeenCalled();
  });
});
