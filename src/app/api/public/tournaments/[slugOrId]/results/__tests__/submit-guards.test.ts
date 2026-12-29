import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Full guard matrix for POST /api/public/tournaments/[slugOrId]/results —
 * the anonymous-portal result submission entry point. The sibling
 * submit-race suite covers only the in-transaction race guards; this suite
 * pins every pre-check in order plus the per-mode behavior (DIRECT_SUBMIT
 * round-status recompute, ARBITER_APPROVE pending queue, BOTH_CONFIRM
 * opponent email).
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

const mockPlayerFindUnique = vi.fn();
const mockPairingFindUnique = vi.fn();
const mockSubmissionFindFirst = vi.fn();
const mockTransaction = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    player: {
      findUnique: (...args: unknown[]) => mockPlayerFindUnique(...args),
    },
    pairing: {
      findUnique: (...args: unknown[]) => mockPairingFindUnique(...args),
    },
    resultSubmission: {
      findFirst: (...args: unknown[]) => mockSubmissionFindFirst(...args),
    },
    $transaction: (fn: (tx: unknown) => Promise<unknown>) =>
      mockTransaction(fn),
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
  portalActor: vi.fn((email: string) => ({ kind: "PORTAL", email })),
}));

vi.mock("@/lib/url/server-base-url", () => ({
  getServerBaseUrl: vi.fn(() => "http://localhost:3000"),
}));

const mockSendEmail = vi.fn();
vi.mock("@/lib/email", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

vi.mock("@/lib/email-templates", () => ({
  resultConfirmationRequestEmail: vi.fn(async () => "<html>confirm</html>"),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

function makeTx() {
  return {
    $queryRaw: vi.fn(async (..._args: unknown[]) => [{ status: "IN_PROGRESS" }] as unknown[]),
    pairing: {
      updateMany: vi.fn(async () => ({ count: 1 })),
      findMany: vi.fn(async (): Promise<{ result: string }[]> => []),
    },
    resultSubmission: {
      create: vi.fn(async (args: { data: Record<string, unknown> }) => ({
        id: "sub-1",
        ...args.data,
      })),
      findFirst: vi.fn(async () => null),
    },
    round: { update: vi.fn() },
  };
}

let tx: ReturnType<typeof makeTx>;

function tournament(overrides: Record<string, unknown> = {}) {
  return {
    id: "tournament-A",
    resultEntryMode: "ARBITER_APPROVE",
    publicSlug: "tournament-a",
    name: "Tournament A",
    ...overrides,
  };
}

function pairing(overrides: Record<string, unknown> = {}) {
  return {
    id: "pairing-1",
    roundId: "round-1",
    whitePlayerId: "p-white",
    blackPlayerId: "p-black",
    result: "NOT_PLAYED",
    round: {
      id: "round-1",
      tournamentId: "tournament-A",
      status: "IN_PROGRESS",
      roundNumber: 2,
    },
    whitePlayer: { id: "p-white", email: "white@example.com", name: "White" },
    blackPlayer: { id: "p-black", email: "black@example.com", name: "Black" },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  tx = makeTx();
  mockTransaction.mockImplementation(async (fn) => fn(tx));
  mockResolve.mockResolvedValue(tournament());
  mockGetPortalEmail.mockResolvedValue("white@example.com");
  mockPlayerFindUnique.mockResolvedValue({
    id: "p-white",
    tournamentId: "tournament-A",
    email: "white@example.com",
    name: "White",
  });
  mockPairingFindUnique.mockResolvedValue(pairing());
  mockSubmissionFindFirst.mockResolvedValue(null);
});

function req(body: object): Request {
  return { json: async () => body } as unknown as Request;
}

const params = { params: Promise.resolve({ slugOrId: "tournament-A" }) };
const validBody = {
  pairingId: "pairing-1",
  claimedResult: "WHITE_WIN",
  playerId: "p-white",
};

type RouteResponse = {
  status: number;
  body: { error?: string; status?: string };
};

async function post(body: object = validBody) {
  const { POST } = await import("../route");
  return (await POST(req(body), params)) as unknown as RouteResponse;
}

describe("POST /results — resolution & auth guards", () => {
  it("404s for an unknown tournament before reading the portal cookie", async () => {
    mockResolve.mockResolvedValue(null);
    const res = await post();
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("tournamentNotFound");
    expect(mockGetPortalEmail).not.toHaveBeenCalled();
  });

  it("401s without a portal cookie, before any body/DB work", async () => {
    mockGetPortalEmail.mockResolvedValue(null);
    const res = await post();
    expect(res.status).toBe(401);
    expect(res.body.error).toBe("notAuthenticated");
    expect(mockPlayerFindUnique).not.toHaveBeenCalled();
  });

  it("scopes the portal cookie to the resolved tournament id", async () => {
    await post();
    expect(mockGetPortalEmail).toHaveBeenCalledWith("tournament-A");
  });
});

describe("POST /results — player linkage (403 playerNotLinkedToEmail)", () => {
  it("403s when the player does not exist", async () => {
    mockPlayerFindUnique.mockResolvedValue(null);
    const res = await post();
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("playerNotLinkedToEmail");
  });

  it("403s when the player belongs to a different tournament", async () => {
    mockPlayerFindUnique.mockResolvedValue({
      id: "p-white",
      tournamentId: "tournament-B",
      email: "white@example.com",
    });
    const res = await post();
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("playerNotLinkedToEmail");
  });

  it("403s when the player's email is not the portal email", async () => {
    mockPlayerFindUnique.mockResolvedValue({
      id: "p-white",
      tournamentId: "tournament-A",
      email: "someone-else@example.com",
    });
    const res = await post();
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("playerNotLinkedToEmail");
    // Impersonation attempt must never reach the pairing lookup or a write.
    expect(mockPairingFindUnique).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

describe("POST /results — pairing guards", () => {
  it("404s when the pairing does not exist", async () => {
    mockPairingFindUnique.mockResolvedValue(null);
    const res = await post();
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("pairingNotFound");
  });

  it("404s when the pairing belongs to a different tournament (cross-tournament IDOR)", async () => {
    mockPairingFindUnique.mockResolvedValue(
      pairing({
        round: {
          id: "round-9",
          tournamentId: "tournament-B",
          status: "IN_PROGRESS",
          roundNumber: 1,
        },
      }),
    );
    const res = await post();
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("pairingNotFound");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("403s when the submitting player is not part of the pairing", async () => {
    mockPairingFindUnique.mockResolvedValue(
      pairing({ whitePlayerId: "p-other-1", blackPlayerId: "p-other-2" }),
    );
    const res = await post();
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("notPartOfPairing");
  });

  it("400s for a bye pairing (no black player)", async () => {
    mockPairingFindUnique.mockResolvedValue(
      pairing({ blackPlayerId: null, blackPlayer: null }),
    );
    const res = await post();
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("cannotSubmitForBye");
  });

  it("400s when the round is already COMPLETED", async () => {
    mockPairingFindUnique.mockResolvedValue(
      pairing({
        round: {
          id: "round-1",
          tournamentId: "tournament-A",
          status: "COMPLETED",
          roundNumber: 2,
        },
      }),
    );
    const res = await post();
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("roundAlreadyCompleted");
  });

  it("409s when the pairing already has a result (pre-check, no transaction)", async () => {
    mockPairingFindUnique.mockResolvedValue(pairing({ result: "DRAW" }));
    const res = await post();
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("resultAlreadyEntered");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("409s when a live submission already exists for the pairing (pre-check)", async () => {
    mockSubmissionFindFirst.mockResolvedValue({ id: "sub-9", status: "PENDING" });
    const res = await post();
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("submissionExists");
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

describe("POST /results — body validation", () => {
  it("400s invalidData when a required field is missing", async () => {
    const res = await post({ pairingId: "pairing-1", playerId: "p-white" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidData");
    expect(mockPlayerFindUnique).not.toHaveBeenCalled();
  });

  it("rejects forfeit results — players may only claim WHITE_WIN/BLACK_WIN/DRAW", async () => {
    // Forfeits and NOT_PLAYED are arbiter-only outcomes; the portal schema
    // must not accept them from a player.
    for (const claimedResult of [
      "WHITE_WIN_FORFEIT",
      "BLACK_WIN_FORFEIT",
      "DOUBLE_FORFEIT",
      "NOT_PLAYED",
    ]) {
      const res = await post({ ...validBody, claimedResult });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("invalidData");
    }
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

describe("POST /results — DIRECT_SUBMIT mode", () => {
  beforeEach(() => {
    mockResolve.mockResolvedValue(tournament({ resultEntryMode: "DIRECT_SUBMIT" }));
  });

  it("writes the result conditionally, creates an APPROVED submission, and audits", async () => {
    const res = await post();
    expect(res.status).toBe(201);
    expect(tx.pairing.updateMany).toHaveBeenCalledWith({
      where: { id: "pairing-1", result: "NOT_PLAYED" },
      data: { result: "WHITE_WIN" },
    });
    expect(tx.resultSubmission.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        status: "APPROVED",
        claimedResult: "WHITE_WIN",
        submittedByEmail: "white@example.com",
        submittedForPlayerId: "p-white",
        pairingId: "pairing-1",
      }),
    });
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        tournamentId: "tournament-A",
        type: "RESULT_ENTERED",
        after: { result: "WHITE_WIN" },
      }),
      tx,
    );
  });

  it("completes the round when every pairing now has a result", async () => {
    tx.pairing.findMany.mockResolvedValue([
      { result: "WHITE_WIN" },
      { result: "DRAW" },
    ]);
    await post();
    expect(tx.round.update).toHaveBeenCalledWith({
      where: { id: "round-1" },
      data: { status: "COMPLETED" },
    });
  });

  it("moves the round to IN_PROGRESS when results are partial", async () => {
    tx.pairing.findMany.mockResolvedValue([
      { result: "WHITE_WIN" },
      { result: "NOT_PLAYED" },
    ]);
    await post();
    expect(tx.round.update).toHaveBeenCalledWith({
      where: { id: "round-1" },
      data: { status: "IN_PROGRESS" },
    });
  });

  it("sends no opponent email in DIRECT_SUBMIT mode", async () => {
    await post();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});

describe("POST /results — ARBITER_APPROVE mode", () => {
  it("queues a PENDING submission without touching the pairing or emailing", async () => {
    const res = await post();
    expect(res.status).toBe(201);
    expect(tx.resultSubmission.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: "PENDING" }),
    });
    expect(tx.pairing.updateMany).not.toHaveBeenCalled();
    expect(tx.round.update).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});

describe("POST /results — BOTH_CONFIRM mode", () => {
  beforeEach(() => {
    mockResolve.mockResolvedValue(tournament({ resultEntryMode: "BOTH_CONFIRM" }));
  });

  it("queues a PENDING submission and emails the opponent (white submits → black notified)", async () => {
    const res = await post();
    expect(res.status).toBe(201);
    expect(tx.resultSubmission.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: "PENDING" }),
    });
    expect(tx.pairing.updateMany).not.toHaveBeenCalled();
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "black@example.com" }),
    );
  });

  it("emails the white player when black submits", async () => {
    mockGetPortalEmail.mockResolvedValue("black@example.com");
    mockPlayerFindUnique.mockResolvedValue({
      id: "p-black",
      tournamentId: "tournament-A",
      email: "black@example.com",
      name: "Black",
    });
    const res = await post({ ...validBody, playerId: "p-black" });
    expect(res.status).toBe(201);
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "white@example.com" }),
    );
  });

  it("still 201s when the opponent has no email on file (no send attempted)", async () => {
    mockPairingFindUnique.mockResolvedValue(
      pairing({
        blackPlayer: { id: "p-black", email: null, name: "Black" },
      }),
    );
    const res = await post();
    expect(res.status).toBe(201);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});

describe("POST /results — online play (docs/plans/online-play.md)", () => {
  it("409 ONLINE_PLAY_RESULTS: the game produces the result; nothing read, nothing written", async () => {
    mockResolve.mockResolvedValue(tournament({ onlinePlay: true, resultEntryMode: "DIRECT_SUBMIT" }));
    const res = (await post()) as unknown as { status: number; body: { error?: string; code?: string } };
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "onlinePlayResults", code: "ONLINE_PLAY_RESULTS" });
    expect(mockPairingFindUnique).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("with online play off the submission goes on as before", async () => {
    mockResolve.mockResolvedValue(tournament({ onlinePlay: false }));
    const res = await post();
    expect(res.status).not.toBe(409);
    expect(mockPairingFindUnique).toHaveBeenCalled();
  });
});
