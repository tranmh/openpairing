import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Completes the guard matrix for POST /results/confirm beyond the sibling
 * confirm-guards suite (which covers tournament scoping, stale-confirm and
 * in-tx race guards): mode gate, portal auth, submission state machine,
 * opponent-only confirmation, body validation, round-status recompute and
 * the success contract.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/landing/loaders", () => ({
  LANDING_CACHE_TAGS: { highlights: "landing-highlights" },
}));

const mockFindUnique = vi.fn();
const mockTransaction = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    resultSubmission: {
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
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

vi.mock("@/lib/highlights/detect", () => ({
  detectHighlights: vi.fn(() => []),
}));

// The next round's push after a completing write (src/lib/push/next-round.ts).
vi.mock("@/lib/push/next-round", () => ({ fireNextRoundPaired: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

function makeTx() {
  return {
    $queryRaw: vi.fn(async (..._args: unknown[]) => [{ status: "IN_PROGRESS" }] as unknown[]),
    resultSubmission: {
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    pairing: {
      updateMany: vi.fn(async () => ({ count: 1 })),
      findMany: vi.fn(async (): Promise<{ result: string }[]> => []),
    },
    round: {
      update: vi.fn(),
      findUnique: vi.fn(async () => null),
    },
    player: { findUnique: vi.fn(async () => null) },
    boardPairing: { findMany: vi.fn(async () => []) },
    highlight: { create: vi.fn() },
  };
}

let tx: ReturnType<typeof makeTx>;

function submission(overrides: Record<string, unknown> = {}) {
  return {
    id: "sub-1",
    pairingId: "pairing-1",
    status: "PENDING",
    claimedResult: "DRAW",
    submittedByEmail: "submitter@example.com",
    pairing: {
      id: "pairing-1",
      roundId: "round-1",
      whitePlayerId: "p-white",
      blackPlayerId: "p-black",
      result: "NOT_PLAYED",
      whitePlayer: { id: "p-white", email: "submitter@example.com" },
      blackPlayer: { id: "p-black", email: "opponent@example.com" },
      round: {
        id: "round-1",
        tournamentId: "tournament-A",
        roundNumber: 3,
        status: "IN_PROGRESS",
      },
    },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  tx = makeTx();
  mockTransaction.mockImplementation(async (fn) => fn(tx));
  mockResolve.mockResolvedValue({
    id: "tournament-A",
    resultEntryMode: "BOTH_CONFIRM",
  });
  mockGetPortalEmail.mockResolvedValue("opponent@example.com");
  mockFindUnique.mockResolvedValue(submission());
});

function req(body: object): Request {
  return { json: async () => body } as unknown as Request;
}

const params = { params: Promise.resolve({ slugOrId: "tournament-A" }) };

type RouteResponse = {
  status: number;
  body: { error?: string; status?: string };
};

async function post(body: object = { resultSubmissionId: "sub-1" }) {
  const { POST } = await import("../route");
  return (await POST(req(body), params)) as unknown as RouteResponse;
}

describe("POST /results/confirm — mode & auth gates", () => {
  it("404s for an unknown tournament", async () => {
    mockResolve.mockResolvedValue(null);
    const res = await post();
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("tournamentNotFound");
    expect(mockGetPortalEmail).not.toHaveBeenCalled();
  });

  it.each(["DIRECT_SUBMIT", "ARBITER_APPROVE"])(
    "400s confirmOnlyBothConfirm in %s mode, before the portal cookie is read",
    async (resultEntryMode) => {
      mockResolve.mockResolvedValue({ id: "tournament-A", resultEntryMode });
      const res = await post();
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("confirmOnlyBothConfirm");
      expect(mockGetPortalEmail).not.toHaveBeenCalled();
    },
  );

  it("401s without a portal cookie", async () => {
    mockGetPortalEmail.mockResolvedValue(null);
    const res = await post();
    expect(res.status).toBe(401);
    expect(res.body.error).toBe("notAuthenticated");
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it("400s invalidData for a body without resultSubmissionId", async () => {
    const res = await post({});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidData");
    expect(mockFindUnique).not.toHaveBeenCalled();
  });
});

describe("POST /results/confirm — submission state machine", () => {
  it("404s when the submission does not exist", async () => {
    mockFindUnique.mockResolvedValue(null);
    const res = await post();
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("submissionNotFound");
  });

  it.each(["CONFIRMED", "DISPUTED", "APPROVED"])(
    "409s submissionAlreadyProcessed for a %s submission",
    async (status) => {
      mockFindUnique.mockResolvedValue(submission({ status }));
      const res = await post();
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("submissionAlreadyProcessed");
      expect(mockTransaction).not.toHaveBeenCalled();
    },
  );

  it("403s notPartOfGame when the portal email is a third party", async () => {
    mockGetPortalEmail.mockResolvedValue("stranger@example.com");
    const res = await post();
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("notPartOfGame");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("403s cannotConfirmOwnSubmission when the submitter confirms themselves", async () => {
    mockGetPortalEmail.mockResolvedValue("submitter@example.com");
    const res = await post();
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("cannotConfirmOwnSubmission");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("lets the white player confirm a submission the black player made", async () => {
    mockFindUnique.mockResolvedValue(
      submission({ submittedByEmail: "opponent@example.com" }),
    );
    mockGetPortalEmail.mockResolvedValue("submitter@example.com");
    const res = await post();
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("CONFIRMED");
  });
});

describe("POST /results/confirm — success contract", () => {
  it("flips the submission conditionally, writes the claimed result conditionally, audits", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "CONFIRMED" });
    expect(tx.resultSubmission.updateMany).toHaveBeenCalledWith({
      where: { id: "sub-1", status: "PENDING" },
      data: { status: "CONFIRMED" },
    });
    expect(tx.pairing.updateMany).toHaveBeenCalledWith({
      where: { id: "pairing-1", result: "NOT_PLAYED" },
      data: { result: "DRAW" },
    });
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        tournamentId: "tournament-A",
        type: "RESULT_SUBMISSION_DECIDED",
        after: { status: "CONFIRMED", result: "DRAW" },
      }),
      tx,
    );
  });

  it("completes the round when every pairing now has a result", async () => {
    tx.pairing.findMany.mockResolvedValue([
      { result: "DRAW" },
      { result: "WHITE_WIN" },
    ]);
    await post();
    expect(tx.round.update).toHaveBeenCalledWith({
      where: { id: "round-1" },
      data: { status: "COMPLETED" },
    });
  });

  it("moves the round to IN_PROGRESS when results are partial", async () => {
    tx.pairing.findMany.mockResolvedValue([
      { result: "DRAW" },
      { result: "NOT_PLAYED" },
    ]);
    await post();
    expect(tx.round.update).toHaveBeenCalledWith({
      where: { id: "round-1" },
      data: { status: "IN_PROGRESS" },
    });
  });

  it("does not create highlights for a drawn result", async () => {
    await post();
    expect(tx.highlight.create).not.toHaveBeenCalled();
  });
});

describe("POST /results/confirm — the next round's push", () => {
  it("a confirmation that completes the round fires it once, after the commit", async () => {
    const { fireNextRoundPaired } = await import("@/lib/push/next-round");
    tx.pairing.findMany.mockResolvedValue([{ result: "DRAW" }, { result: "WHITE_WIN" }]);
    const res = await post();
    expect(res.status).toBe(200);
    expect(fireNextRoundPaired).toHaveBeenCalledTimes(1);
    expect(fireNextRoundPaired).toHaveBeenCalledWith("tournament-A", 3);
    expect(vi.mocked(fireNextRoundPaired).mock.invocationCallOrder[0]).toBeGreaterThan(
      mockTransaction.mock.invocationCallOrder[0],
    );
  });

  it("a confirmation that leaves a game open does not fire it", async () => {
    const { fireNextRoundPaired } = await import("@/lib/push/next-round");
    tx.pairing.findMany.mockResolvedValue([{ result: "DRAW" }, { result: "NOT_PLAYED" }]);
    await post();
    expect(fireNextRoundPaired).not.toHaveBeenCalled();
  });

  it("a confirmation that rolls back (lost race) does not fire it", async () => {
    const { fireNextRoundPaired } = await import("@/lib/push/next-round");
    tx.pairing.updateMany.mockResolvedValue({ count: 0 });
    tx.pairing.findMany.mockResolvedValue([{ result: "DRAW" }]);
    const res = await post();
    expect(res.status).toBe(409);
    expect(fireNextRoundPaired).not.toHaveBeenCalled();
  });
});
