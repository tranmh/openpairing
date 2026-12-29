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
const mockPairingFindUnique = vi.fn();
const mockBoardPairingFindUnique = vi.fn();
const mockSubmissionFindFirst = vi.fn();
const mockDisputeCreate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    player: { findFirst: (...args: unknown[]) => mockPlayerFindFirst(...args) },
    pairing: {
      findUnique: (...args: unknown[]) => mockPairingFindUnique(...args),
    },
    boardPairing: {
      findUnique: (...args: unknown[]) => mockBoardPairingFindUnique(...args),
    },
    resultSubmission: {
      findFirst: (...args: unknown[]) => mockSubmissionFindFirst(...args),
    },
    resultDispute: {
      create: (...args: unknown[]) => mockDisputeCreate(...args),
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

const mockLogAudit = vi.fn();
vi.mock("@/lib/audit", () => ({
  logAudit: (...args: unknown[]) => mockLogAudit(...args),
  portalActor: vi.fn(() => ({ kind: "PORTAL", emailHash: "x" })),
}));

// BUG-021 added a per-tournament+email rate limit; allow it by default so
// the guard matrix below keeps exercising the downstream checks.
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterMs: 0 })),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue({
    id: "tournament-A",
    status: "IN_PROGRESS",
    disputeWindowMinutes: 30,
  });
  mockGetPortalEmail.mockResolvedValue("raiser@example.com");
  // Player exists in tournament A and matches the portal email
  mockPlayerFindFirst.mockResolvedValue({
    id: "player-1",
    tournamentId: "tournament-A",
    email: "raiser@example.com",
  });
  mockSubmissionFindFirst.mockResolvedValue(null);
  mockDisputeCreate.mockResolvedValue({ id: "dispute-1" });
});

function pairingRow(
  overrides: {
    tournamentId?: string;
    whitePlayerId?: string;
    blackPlayerId?: string | null;
    roundStatus?: string;
    roundUpdatedAt?: Date;
    updatedAt?: Date;
  } = {},
) {
  return {
    id: "pairing-1",
    whitePlayerId: overrides.whitePlayerId ?? "player-1",
    blackPlayerId:
      overrides.blackPlayerId === undefined
        ? "player-2"
        : overrides.blackPlayerId,
    updatedAt: overrides.updatedAt ?? new Date(),
    round: {
      tournamentId: overrides.tournamentId ?? "tournament-A",
      status: overrides.roundStatus ?? "IN_PROGRESS",
      updatedAt: overrides.roundUpdatedAt ?? new Date(),
    },
  };
}

function boardPairingRow(
  overrides: {
    tournamentId?: string;
    whitePlayerId?: string;
    blackPlayerId?: string | null;
    roundStatus?: string;
    roundUpdatedAt?: Date;
    teamPairingUpdatedAt?: Date;
  } = {},
) {
  return {
    id: "bp-1",
    whitePlayerId: overrides.whitePlayerId ?? "player-1",
    blackPlayerId:
      overrides.blackPlayerId === undefined
        ? "player-2"
        : overrides.blackPlayerId,
    teamPairing: {
      updatedAt: overrides.teamPairingUpdatedAt ?? new Date(),
      round: {
        tournamentId: overrides.tournamentId ?? "tournament-A",
        status: overrides.roundStatus ?? "IN_PROGRESS",
        updatedAt: overrides.roundUpdatedAt ?? new Date(),
      },
    },
  };
}

function fakeRequest(body: object): Request {
  return { json: async () => body } as unknown as Request;
}

async function callRoute(body: object) {
  const { POST } = await import("../route");
  return (await POST(fakeRequest(body), {
    params: Promise.resolve({ slugOrId: "tournament-A" }),
  })) as unknown as { status: number; body: { error?: string } };
}

const individualBody = {
  pairingId: "pairing-1",
  raisedByPlayerId: "player-1",
  claimedResult: "WHITE_WIN",
  reason: "Wrong result recorded",
};

const teamBody = {
  boardPairingId: "bp-1",
  raisedByPlayerId: "player-1",
  claimedResult: "DRAW",
  reason: "We agreed a draw",
};

describe("POST /disputes — outer guards (Batch 20)", () => {
  it("404s for an unknown tournament before the portal cookie is read", async () => {
    mockResolve.mockResolvedValue(null);

    const res = await callRoute(individualBody);

    expect(res.status).toBe(404);
    expect(mockGetPortalEmail).not.toHaveBeenCalled();
    expect(mockDisputeCreate).not.toHaveBeenCalled();
  });

  it("401s without a portal cookie before any lookup", async () => {
    mockGetPortalEmail.mockResolvedValue(null);

    const res = await callRoute(individualBody);

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("notAuthenticated");
    expect(mockPlayerFindFirst).not.toHaveBeenCalled();
  });

  it("404s playerNotFound when raisedByPlayerId is not linked to the portal email (impersonation)", async () => {
    mockPlayerFindFirst.mockResolvedValue(null);

    const res = await callRoute(individualBody);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("playerNotFound");
    expect(mockPairingFindUnique).not.toHaveBeenCalled();
    expect(mockDisputeCreate).not.toHaveBeenCalled();
  });

  it("400s when BOTH pairingId and boardPairingId are supplied (exactly-one schema refine)", async () => {
    const res = await callRoute({ ...individualBody, boardPairingId: "bp-1" });

    expect(res.status).toBe(400);
    expect(mockDisputeCreate).not.toHaveBeenCalled();
  });

  it("400s when NEITHER game id is supplied", async () => {
    const res = await callRoute({
      raisedByPlayerId: "player-1",
      claimedResult: "WHITE_WIN",
      reason: "x",
    });

    expect(res.status).toBe(400);
    expect(mockDisputeCreate).not.toHaveBeenCalled();
  });

  it("400s for a non-disputable claimedResult (BYE and NOT_PLAYED are arbiter-assigned)", async () => {
    for (const claimedResult of ["BYE", "HALF_POINT_BYE", "NOT_PLAYED"]) {
      const res = await callRoute({ ...individualBody, claimedResult });
      expect(res.status).toBe(400);
    }
    expect(mockDisputeCreate).not.toHaveBeenCalled();
  });
});

describe("POST /disputes — pairing tournament scoping", () => {
  it("404s when the pairing belongs to a different tournament", async () => {
    // Cross-tournament dispute injection: pairing IDs are public via
    // snapshot/portal JSON, so a portal-authed player in tournament A must
    // not be able to file disputes against games in tournament B.
    mockPairingFindUnique.mockResolvedValue(
      pairingRow({ tournamentId: "tournament-B" }),
    );

    const res = await callRoute(individualBody);

    expect(res.status).toBe(404);
    expect(mockDisputeCreate).not.toHaveBeenCalled();
    expect(mockLogAudit).not.toHaveBeenCalled();
  });

  it("404s when the pairing does not exist", async () => {
    mockPairingFindUnique.mockResolvedValue(null);

    const res = await callRoute(individualBody);

    expect(res.status).toBe(404);
    expect(mockDisputeCreate).not.toHaveBeenCalled();
  });

  it("403s when the raising player is not a participant of the pairing", async () => {
    mockPairingFindUnique.mockResolvedValue(
      pairingRow({ whitePlayerId: "player-9", blackPlayerId: "player-8" }),
    );

    const res = await callRoute(individualBody);

    expect(res.status).toBe(403);
    expect(mockDisputeCreate).not.toHaveBeenCalled();
    expect(mockLogAudit).not.toHaveBeenCalled();
  });

  it("creates the dispute when the pairing is in-tournament and the raiser plays in it", async () => {
    mockPairingFindUnique.mockResolvedValue(pairingRow());

    const res = await callRoute(individualBody);

    expect(res.status).toBe(201);
    expect(mockDisputeCreate).toHaveBeenCalledTimes(1);
  });

  it("accepts the raiser as the black player too", async () => {
    mockPairingFindUnique.mockResolvedValue(
      pairingRow({ whitePlayerId: "player-9", blackPlayerId: "player-1" }),
    );

    const res = await callRoute(individualBody);

    expect(res.status).toBe(201);
    expect(mockDisputeCreate).toHaveBeenCalledTimes(1);
  });
});

describe("POST /disputes — boardPairing tournament scoping", () => {
  it("404s when the boardPairing belongs to a different tournament", async () => {
    mockBoardPairingFindUnique.mockResolvedValue(
      boardPairingRow({ tournamentId: "tournament-B" }),
    );

    const res = await callRoute(teamBody);

    expect(res.status).toBe(404);
    expect(mockDisputeCreate).not.toHaveBeenCalled();
    expect(mockLogAudit).not.toHaveBeenCalled();
  });

  it("404s when the boardPairing does not exist", async () => {
    mockBoardPairingFindUnique.mockResolvedValue(null);

    const res = await callRoute(teamBody);

    expect(res.status).toBe(404);
    expect(mockDisputeCreate).not.toHaveBeenCalled();
  });

  it("403s when the raising player is not one of the two board players", async () => {
    mockBoardPairingFindUnique.mockResolvedValue(
      boardPairingRow({ whitePlayerId: "player-9", blackPlayerId: "player-8" }),
    );

    const res = await callRoute(teamBody);

    expect(res.status).toBe(403);
    expect(mockDisputeCreate).not.toHaveBeenCalled();
    expect(mockLogAudit).not.toHaveBeenCalled();
  });

  it("creates the dispute when the boardPairing is in-tournament and the raiser plays on it", async () => {
    mockBoardPairingFindUnique.mockResolvedValue(boardPairingRow());

    const res = await callRoute(teamBody);

    expect(res.status).toBe(201);
    expect(mockDisputeCreate).toHaveBeenCalledTimes(1);
  });
});

describe("POST /disputes — dispute window still enforced", () => {
  it("409s when the confirmed result is older than the dispute window", async () => {
    mockPairingFindUnique.mockResolvedValue(pairingRow());
    mockSubmissionFindFirst.mockResolvedValue({
      updatedAt: new Date(Date.now() - 31 * 60 * 1000),
    });

    const res = await callRoute(individualBody);

    expect(res.status).toBe(409);
    expect(mockDisputeCreate).not.toHaveBeenCalled();
  });

  it("creates the dispute when within the window", async () => {
    mockPairingFindUnique.mockResolvedValue(pairingRow());
    mockSubmissionFindFirst.mockResolvedValue({
      updatedAt: new Date(Date.now() - 5 * 60 * 1000),
    });

    const res = await callRoute(individualBody);

    expect(res.status).toBe(201);
    expect(mockDisputeCreate).toHaveBeenCalledTimes(1);
  });
});

// Plan B8 (docs/plans/player-journey-bundle.md): "Locked once dispute window
// closes AND Round.status = COMPLETED". The window must anchor on the latest
// CONFIRMED **or APPROVED** submission (DIRECT_SUBMIT creates APPROVED rows),
// and when no submission exists at all (arbiter-entered results, every
// boardPairing dispute) it must fall back to the round-completion /
// result-entry timestamps instead of silently never applying.
describe("POST /disputes — window enforced for all result paths", () => {
  const TWO_HOURS_AGO = new Date(Date.now() - 2 * 60 * 60 * 1000);
  const FIVE_MIN_AGO = new Date(Date.now() - 5 * 60 * 1000);

  /** Fake submission store honoring the route's status filter: only an
   *  APPROVED row exists (DIRECT_SUBMIT / arbiter-approved flow). */
  function onlyApprovedSubmission(updatedAt: Date) {
    mockSubmissionFindFirst.mockImplementation((args: unknown) => {
      const where = (args as { where?: { status?: unknown } })?.where ?? {};
      const s = where.status as string | { in?: string[] } | undefined;
      const statuses =
        typeof s === "string" ? [s] : Array.isArray(s?.in) ? s.in : [];
      return Promise.resolve(
        statuses.includes("APPROVED")
          ? { status: "APPROVED", updatedAt }
          : null,
      );
    });
  }

  it("409s for a DIRECT_SUBMIT (APPROVED) submission older than the window on a COMPLETED round", async () => {
    mockResolve.mockResolvedValue({
      id: "tournament-A",
      status: "IN_PROGRESS",
      disputeWindowMinutes: 60,
    });
    mockPairingFindUnique.mockResolvedValue(
      pairingRow({
        roundStatus: "COMPLETED",
        roundUpdatedAt: TWO_HOURS_AGO,
        updatedAt: TWO_HOURS_AGO,
      }),
    );
    onlyApprovedSubmission(TWO_HOURS_AGO);

    const res = await callRoute(individualBody);

    expect(res.status).toBe(409);
    expect(mockDisputeCreate).not.toHaveBeenCalled();
  });

  it("201s for an APPROVED submission still within the window", async () => {
    onlyApprovedSubmission(FIVE_MIN_AGO);
    mockPairingFindUnique.mockResolvedValue(
      pairingRow({ roundStatus: "COMPLETED", roundUpdatedAt: TWO_HOURS_AGO }),
    );

    const res = await callRoute(individualBody);

    expect(res.status).toBe(201);
    expect(mockDisputeCreate).toHaveBeenCalledTimes(1);
  });

  it("409s for an arbiter-entered result (no submission) on a COMPLETED round past the window", async () => {
    mockSubmissionFindFirst.mockResolvedValue(null);
    mockPairingFindUnique.mockResolvedValue(
      pairingRow({
        roundStatus: "COMPLETED",
        roundUpdatedAt: TWO_HOURS_AGO,
        updatedAt: TWO_HOURS_AGO,
      }),
    );

    const res = await callRoute(individualBody);

    expect(res.status).toBe(409);
    expect(mockDisputeCreate).not.toHaveBeenCalled();
  });

  it("201s for an arbiter-entered result on a COMPLETED round still within the window", async () => {
    mockSubmissionFindFirst.mockResolvedValue(null);
    mockPairingFindUnique.mockResolvedValue(
      pairingRow({
        roundStatus: "COMPLETED",
        roundUpdatedAt: FIVE_MIN_AGO,
        updatedAt: FIVE_MIN_AGO,
      }),
    );

    const res = await callRoute(individualBody);

    expect(res.status).toBe(201);
    expect(mockDisputeCreate).toHaveBeenCalledTimes(1);
  });

  it("201s for an arbiter-entered result past the window while the round is still IN_PROGRESS (plan: lock requires Round COMPLETED)", async () => {
    mockSubmissionFindFirst.mockResolvedValue(null);
    mockPairingFindUnique.mockResolvedValue(
      pairingRow({
        roundStatus: "IN_PROGRESS",
        roundUpdatedAt: TWO_HOURS_AGO,
        updatedAt: TWO_HOURS_AGO,
      }),
    );

    const res = await callRoute(individualBody);

    expect(res.status).toBe(201);
    expect(mockDisputeCreate).toHaveBeenCalledTimes(1);
  });

  it("409s for a boardPairing dispute on a COMPLETED round past the window", async () => {
    mockBoardPairingFindUnique.mockResolvedValue(
      boardPairingRow({
        roundStatus: "COMPLETED",
        roundUpdatedAt: TWO_HOURS_AGO,
        teamPairingUpdatedAt: TWO_HOURS_AGO,
      }),
    );

    const res = await callRoute(teamBody);

    expect(res.status).toBe(409);
    expect(mockDisputeCreate).not.toHaveBeenCalled();
  });

  it("201s for a boardPairing dispute on a COMPLETED round within the window", async () => {
    mockBoardPairingFindUnique.mockResolvedValue(
      boardPairingRow({
        roundStatus: "COMPLETED",
        roundUpdatedAt: FIVE_MIN_AGO,
        teamPairingUpdatedAt: FIVE_MIN_AGO,
      }),
    );

    const res = await callRoute(teamBody);

    expect(res.status).toBe(201);
    expect(mockDisputeCreate).toHaveBeenCalledTimes(1);
  });

  it("409s when the tournament itself is COMPLETED and the window has long elapsed", async () => {
    mockResolve.mockResolvedValue({
      id: "tournament-A",
      status: "COMPLETED",
      disputeWindowMinutes: 30,
    });
    mockSubmissionFindFirst.mockResolvedValue(null);
    mockPairingFindUnique.mockResolvedValue(
      pairingRow({
        roundStatus: "IN_PROGRESS",
        roundUpdatedAt: TWO_HOURS_AGO,
        updatedAt: TWO_HOURS_AGO,
      }),
    );

    const res = await callRoute(individualBody);

    expect(res.status).toBe(409);
    expect(mockDisputeCreate).not.toHaveBeenCalled();
  });

  it("anchors on a post-completion result correction (pairing touched after the round closed)", async () => {
    // Arbiter corrected the result 5 minutes ago on a round completed 2h ago:
    // the correction reopens the window.
    mockSubmissionFindFirst.mockResolvedValue(null);
    mockPairingFindUnique.mockResolvedValue(
      pairingRow({
        roundStatus: "COMPLETED",
        roundUpdatedAt: TWO_HOURS_AGO,
        updatedAt: FIVE_MIN_AGO,
      }),
    );

    const res = await callRoute(individualBody);

    expect(res.status).toBe(201);
    expect(mockDisputeCreate).toHaveBeenCalledTimes(1);
  });
});
