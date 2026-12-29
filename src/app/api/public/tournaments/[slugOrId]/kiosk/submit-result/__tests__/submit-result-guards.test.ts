/**
 * Full guard matrix for the anonymous kiosk submit — the sibling
 * submit-result-race.test.ts owns only the in-tx duplicate re-check.
 * Order pinned here: resolve → team gate → per-IP limit → per-tournament
 * limit → body parse → player scoping → pairing scoping → participant →
 * bye → round state → result-already → duplicate pre-check → queue create
 * with the sentinel email (arbiter still approves — src/lib/kiosk/CLAUDE.md).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
      headers: init && "headers" in init ? (init as { headers?: Record<string, string> }).headers : undefined,
    })),
  },
}));

const mockPlayerFindUnique = vi.fn();
const mockPairingFindUnique = vi.fn();
const mockSubmissionFindFirst = vi.fn();
const mockTransaction = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    player: { findUnique: (...args: unknown[]) => mockPlayerFindUnique(...args) },
    pairing: { findUnique: (...args: unknown[]) => mockPairingFindUnique(...args) },
    resultSubmission: {
      findFirst: (...args: unknown[]) => mockSubmissionFindFirst(...args),
      create: vi.fn(),
    },
    $transaction: (fn: (tx: unknown) => Promise<unknown>) => mockTransaction(fn),
  },
}));

const mockResolve = vi.fn();
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: (...args: unknown[]) => mockResolve(...args),
}));

const mockConsumeRateLimit = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: (...args: unknown[]) => mockConsumeRateLimit(...args),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

function makeTx() {
  return {
    // Round lock (lockRoundForResultWrite): the round is still open.
    $queryRaw: vi.fn(async () => [{ status: "IN_PROGRESS" }]),
    resultSubmission: {
      findFirst: vi.fn(async (): Promise<unknown> => null),
      create: vi.fn(async (args: { data: unknown }) => ({
        id: "sub-1",
        ...(args.data as object),
      })),
    },
  };
}

let tx: ReturnType<typeof makeTx>;

beforeEach(() => {
  vi.clearAllMocks();
  tx = makeTx();
  mockTransaction.mockImplementation(async (fn) => fn(tx));
  mockConsumeRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  mockResolve.mockResolvedValue({ id: "tournament-A", type: "SWISS" });
  mockPlayerFindUnique.mockResolvedValue({
    id: "p-white",
    tournamentId: "tournament-A",
  });
  mockPairingFindUnique.mockResolvedValue({
    id: "pairing-1",
    roundId: "round-1",
    whitePlayerId: "p-white",
    blackPlayerId: "p-black",
    result: "NOT_PLAYED",
    round: { id: "round-1", tournamentId: "tournament-A", status: "IN_PROGRESS" },
  });
  mockSubmissionFindFirst.mockResolvedValue(null);
});

const validBody = {
  pairingId: "pairing-1",
  claimedResult: "WHITE_WIN",
  playerId: "p-white",
};

function fakeRequest(
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return {
    json: async () => body,
    headers: { get: (name: string) => headers[name] ?? null },
  } as unknown as Request;
}

async function callRoute(body: unknown = validBody, headers: Record<string, string> = {}) {
  const { POST } = await import("../route");
  return (await POST(fakeRequest(body, headers), {
    params: Promise.resolve({ slugOrId: "tournament-A" }),
  })) as unknown as {
    status: number;
    body: { error?: string; ok?: boolean; submissionId?: string };
    headers?: Record<string, string>;
  };
}

describe("POST /kiosk/submit-result — gate ladder", () => {
  it("404s for an unknown tournament before any rate-limit token is consumed", async () => {
    mockResolve.mockResolvedValue(null);

    const res = await callRoute();

    expect(res.status).toBe(404);
    expect(mockConsumeRateLimit).not.toHaveBeenCalled();
  });

  it.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"])(
    "400s for %s (board results flow through team pairings, not the kiosk)",
    async (type) => {
      mockResolve.mockResolvedValue({ id: "tournament-A", type });

      const res = await callRoute();

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("submitNotAvailableForTeam");
      expect(mockTransaction).not.toHaveBeenCalled();
    },
  );

  it("429s on the per-IP limit with Retry-After, before the tournament bucket is touched", async () => {
    mockConsumeRateLimit.mockResolvedValueOnce({
      allowed: false,
      retryAfterMs: 61_000,
    });

    const res = await callRoute(validBody, { "x-forwarded-for": "203.0.113.9, 10.0.0.1" });

    expect(res.status).toBe(429);
    expect(res.headers?.["Retry-After"]).toBe("61");
    expect(mockConsumeRateLimit).toHaveBeenCalledTimes(1);
    expect(mockConsumeRateLimit.mock.calls[0][0]).toBe(
      "kiosk-submit:ip:203.0.113.9",
    );
  });

  it("429s on the per-tournament flood bucket even when the IP is clean", async () => {
    mockConsumeRateLimit
      .mockResolvedValueOnce({ allowed: true, retryAfterMs: 0 })
      .mockResolvedValueOnce({ allowed: false, retryAfterMs: 30_000 });

    const res = await callRoute();

    expect(res.status).toBe(429);
    expect(mockConsumeRateLimit.mock.calls[1][0]).toBe(
      "kiosk-submit:tournament:tournament-A",
    );
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("falls back to x-real-ip, then 'unknown', for the IP bucket", async () => {
    await callRoute(validBody, { "x-real-ip": "198.51.100.7" });
    expect(mockConsumeRateLimit.mock.calls[0][0]).toBe(
      "kiosk-submit:ip:198.51.100.7",
    );

    vi.clearAllMocks();
    mockConsumeRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
    mockResolve.mockResolvedValue({ id: "tournament-A", type: "SWISS" });
    mockPlayerFindUnique.mockResolvedValue({ id: "p-white", tournamentId: "tournament-A" });
    await callRoute(validBody, {});
    expect(mockConsumeRateLimit.mock.calls[0][0]).toBe("kiosk-submit:ip:unknown");
  });

  it("400s invalidData for malformed / null / schema-garbage bodies", async () => {
    for (const body of [null, {}, { pairingId: "pairing-1" }]) {
      vi.clearAllMocks();
      mockConsumeRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
      mockResolve.mockResolvedValue({ id: "tournament-A", type: "SWISS" });

      const res = await callRoute(body);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("invalidData");
      expect(mockPlayerFindUnique).not.toHaveBeenCalled();
    }
  });

  it("rejects arbiter-only outcomes — the kiosk can only claim WHITE_WIN/BLACK_WIN/DRAW", async () => {
    for (const claimedResult of [
      "WHITE_WIN_FORFEIT",
      "BLACK_WIN_FORFEIT",
      "DOUBLE_FORFEIT",
      "NOT_PLAYED",
      "BYE",
    ]) {
      const res = await callRoute({ ...validBody, claimedResult });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("invalidData");
    }
  });

  it("403s when the player does not exist or belongs to another tournament", async () => {
    mockPlayerFindUnique.mockResolvedValue(null);
    let res = await callRoute();
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("playerNotInTournament");

    mockPlayerFindUnique.mockResolvedValue({
      id: "p-white",
      tournamentId: "tournament-B",
    });
    res = await callRoute();
    expect(res.status).toBe(403);
  });

  it("404s for a missing pairing AND for a cross-tournament pairing id (IDOR)", async () => {
    mockPairingFindUnique.mockResolvedValue(null);
    let res = await callRoute();
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("pairingNotFound");

    mockPairingFindUnique.mockResolvedValue({
      id: "pairing-1",
      whitePlayerId: "p-white",
      blackPlayerId: "p-black",
      result: "NOT_PLAYED",
      round: { tournamentId: "tournament-B", status: "IN_PROGRESS" },
    });
    res = await callRoute();
    expect(res.status).toBe(404);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("403s when the named player is not part of the pairing", async () => {
    mockPairingFindUnique.mockResolvedValue({
      id: "pairing-1",
      whitePlayerId: "p-other-1",
      blackPlayerId: "p-other-2",
      result: "NOT_PLAYED",
      round: { tournamentId: "tournament-A", status: "IN_PROGRESS" },
    });

    const res = await callRoute();

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("notPartOfPairing");
  });

  it("400s for a bye pairing (no black player)", async () => {
    mockPairingFindUnique.mockResolvedValue({
      id: "pairing-1",
      whitePlayerId: "p-white",
      blackPlayerId: null,
      result: "NOT_PLAYED",
      round: { tournamentId: "tournament-A", status: "IN_PROGRESS" },
    });

    const res = await callRoute();

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("cannotSubmitForBye");
  });

  it.each(["COMPLETED", "PENDING"])(
    "400s roundAlreadyCompleted when the round is %s (only PAIRED/IN_PROGRESS accept)",
    async (status) => {
      mockPairingFindUnique.mockResolvedValue({
        id: "pairing-1",
        whitePlayerId: "p-white",
        blackPlayerId: "p-black",
        result: "NOT_PLAYED",
        round: { tournamentId: "tournament-A", status },
      });

      const res = await callRoute();

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("roundAlreadyCompleted");
    },
  );

  it("409s resultAlreadyEntered when the pairing already has a result", async () => {
    mockPairingFindUnique.mockResolvedValue({
      id: "pairing-1",
      whitePlayerId: "p-white",
      blackPlayerId: "p-black",
      result: "WHITE_WIN",
      round: { tournamentId: "tournament-A", status: "IN_PROGRESS" },
    });

    const res = await callRoute();

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("resultAlreadyEntered");
  });

  it("409s submissionExists on the friendly pre-check without opening a transaction", async () => {
    mockSubmissionFindFirst.mockResolvedValue({ id: "sub-live", status: "PENDING" });

    const res = await callRoute();

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("submissionExists");
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

describe("POST /kiosk/submit-result — success contract", () => {
  it("queues a PENDING submission under the kiosk sentinel email (never auto-approves)", async () => {
    const res = await callRoute();

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ ok: true, submissionId: "sub-1" });
    const createArgs = tx.resultSubmission.create.mock.calls[0][0] as {
      data: {
        status: string;
        submittedByEmail: string;
        submittedForPlayerId: string;
        claimedResult: string;
        pairingId: string;
      };
    };
    expect(createArgs.data.status).toBe("PENDING");
    expect(createArgs.data.submittedByEmail).toBe("kiosk@anonymous.local");
    expect(createArgs.data.submittedForPlayerId).toBe("p-white");
    expect(createArgs.data.claimedResult).toBe("WHITE_WIN");
    expect(createArgs.data.pairingId).toBe("pairing-1");
  });

  it("accepts the black player too and records the submission for them", async () => {
    mockPlayerFindUnique.mockResolvedValue({
      id: "p-black",
      tournamentId: "tournament-A",
    });

    const res = await callRoute({
      pairingId: "pairing-1",
      claimedResult: "BLACK_WIN",
      playerId: "p-black",
    });

    expect(res.status).toBe(201);
    const createArgs = tx.resultSubmission.create.mock.calls[0][0] as {
      data: { submittedForPlayerId: string; claimedResult: string };
    };
    expect(createArgs.data.submittedForPlayerId).toBe("p-black");
    expect(createArgs.data.claimedResult).toBe("BLACK_WIN");
  });
});

describe("POST /kiosk/submit-result — online play (docs/plans/online-play.md)", () => {
  it("409 ONLINE_PLAY_RESULTS before any rate-limit token is consumed", async () => {
    mockResolve.mockResolvedValue({ id: "tournament-A", type: "SWISS", onlinePlay: true });
    const res = (await callRoute()) as unknown as { status: number; body: { error?: string; code?: string } };
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "onlinePlayResults", code: "ONLINE_PLAY_RESULTS" });
    expect(mockConsumeRateLimit).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});
