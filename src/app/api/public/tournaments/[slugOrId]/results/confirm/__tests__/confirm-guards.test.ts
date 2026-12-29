import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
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

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  portalActor: vi.fn(() => ({ kind: "PORTAL", emailHash: "x" })),
}));

vi.mock("@/lib/highlights/detect", () => ({
  detectHighlights: vi.fn(() => []),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

function makeTx() {
  return {
    $queryRaw: vi.fn(async (..._args: unknown[]) => [{ status: "IN_PROGRESS" }] as unknown[]),
    resultSubmission: {
      update: vi.fn(),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    pairing: {
      update: vi.fn(),
      updateMany: vi.fn(async () => ({ count: 1 })),
      findMany: vi.fn(async () => []),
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

beforeEach(() => {
  vi.clearAllMocks();
  tx = makeTx();
  mockTransaction.mockImplementation(async (fn) => fn(tx));
  mockResolve.mockResolvedValue({
    id: "tournament-A",
    resultEntryMode: "BOTH_CONFIRM",
  });
  mockGetPortalEmail.mockResolvedValue("opponent@example.com");
});

function submission(
  overrides: {
    tournamentId?: string;
    pairingResult?: string;
    roundStatus?: string;
  } = {},
) {
  return {
    id: "sub-1",
    pairingId: "pairing-1",
    status: "PENDING",
    claimedResult: "WHITE_WIN",
    submittedByEmail: "submitter@example.com",
    pairing: {
      id: "pairing-1",
      roundId: "round-1",
      whitePlayerId: "p-white",
      blackPlayerId: "p-black",
      result: overrides.pairingResult ?? "NOT_PLAYED",
      whitePlayer: { id: "p-white", email: "submitter@example.com" },
      blackPlayer: { id: "p-black", email: "opponent@example.com" },
      round: {
        id: "round-1",
        tournamentId: overrides.tournamentId ?? "tournament-A",
        status: overrides.roundStatus ?? "IN_PROGRESS",
      },
    },
  };
}

function fakeRequest(body: object): Request {
  return { json: async () => body } as unknown as Request;
}

async function callRoute() {
  const { POST } = await import("../route");
  return (await POST(fakeRequest({ resultSubmissionId: "sub-1" }), {
    params: Promise.resolve({ slugOrId: "tournament-A" }),
  })) as unknown as { status: number; body: { error?: string } };
}

describe("POST /results/confirm — tournament scoping (Bug 1)", () => {
  it("404s when the submission's pairing belongs to a different tournament", async () => {
    // Cross-tournament IDOR: policy checks (resultEntryMode, portal cookie)
    // run against tournament A from the URL, but the submission lives in
    // tournament B — confirming it would bypass B's result-entry policy.
    mockFindUnique.mockResolvedValue(
      submission({ tournamentId: "tournament-B" }),
    );

    const res = await callRoute();

    expect(res.status).toBe(404);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("accepts a submission belonging to the resolved tournament", async () => {
    mockFindUnique.mockResolvedValue(submission());

    const res = await callRoute();

    expect(res.status).toBe(200);
    expect(mockTransaction).toHaveBeenCalledTimes(1);
  });
});

describe("POST /results/confirm — stale-confirm guards (Bug 2)", () => {
  it("409s when the pairing already has a result (arbiter entered it)", async () => {
    mockFindUnique.mockResolvedValue(
      submission({ pairingResult: "BLACK_WIN" }),
    );

    const res = await callRoute();

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("resultAlreadyEntered");
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(tx.pairing.update).not.toHaveBeenCalled();
    expect(tx.pairing.updateMany).not.toHaveBeenCalled();
  });

  it("409s when the round is already COMPLETED", async () => {
    mockFindUnique.mockResolvedValue(submission({ roundStatus: "COMPLETED" }));

    const res = await callRoute();

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("roundAlreadyCompleted");
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

describe("POST /results/confirm — in-transaction race guards (Bug 3)", () => {
  it("409s when the conditional submission status flip reports count 0", async () => {
    // Concurrent confirm/arbiter decision won the race: the status is no
    // longer PENDING by the time the transaction runs. The conditional
    // updateMany must be the authoritative guard.
    mockFindUnique.mockResolvedValue(submission());
    tx.resultSubmission.updateMany.mockResolvedValue({ count: 0 });

    const res = await callRoute();

    expect(res.status).toBe(409);
    expect(tx.pairing.update).not.toHaveBeenCalled();
    expect(tx.pairing.updateMany).not.toHaveBeenCalled();
    expect(tx.round.update).not.toHaveBeenCalled();
  });

  it("409s when the conditional pairing result write reports count 0", async () => {
    // A concurrent writer set pairing.result between the pre-check and the
    // transaction. The write must be conditional on result = NOT_PLAYED.
    mockFindUnique.mockResolvedValue(submission());
    tx.pairing.updateMany.mockResolvedValue({ count: 0 });

    const res = await callRoute();

    expect(res.status).toBe(409);
    expect(tx.round.update).not.toHaveBeenCalled();
  });
});

describe("POST /results/confirm — concurrent result writers on one round", () => {
  // Two confirmations (or a confirmation next to an arbiter PATCH) for
  // different games of one round must not both conclude "a game is still
  // open": the round row is locked first in the transaction.
  it("locks the round row before any write of the transaction", async () => {
    mockFindUnique.mockResolvedValue(submission());

    const res = await callRoute();

    expect(res.status).toBe(200);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const [strings, ...values] = tx.$queryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    expect(strings.join("?").replace(/\s+/g, " ").trim()).toBe(
      'SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE',
    );
    expect(values).toEqual(["round-1"]);
    const lockOrder = tx.$queryRaw.mock.invocationCallOrder[0];
    expect(lockOrder).toBeLessThan(tx.resultSubmission.updateMany.mock.invocationCallOrder[0]);
    expect(lockOrder).toBeLessThan(tx.pairing.updateMany.mock.invocationCallOrder[0]);
  });
});

describe("POST /results/confirm — the round status read under the round lock", () => {
  // The COMPLETED pre-check reads the round before the transaction. A round
  // completed while the confirmation waited for the lock (e.g. a KNOCKOUT
  // round completed by a decided match while this game stayed open) must
  // refuse the confirmation exactly like the pre-check, not reopen it.
  it("409 roundAlreadyCompleted when the round was completed while the confirmation waited", async () => {
    mockFindUnique.mockResolvedValue(submission());
    tx.$queryRaw.mockResolvedValue([{ status: "COMPLETED" }]);

    const res = await callRoute();

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("roundAlreadyCompleted");
    expect(tx.resultSubmission.updateMany).not.toHaveBeenCalled();
    expect(tx.pairing.updateMany).not.toHaveBeenCalled();
    expect(tx.round.update).not.toHaveBeenCalled();
  });
});

describe("POST /results/confirm — round deleted while the confirmation waited (G5)", () => {
  it("the lock finds no round → the pre-check's 404 submissionNotFound, nothing written", async () => {
    mockFindUnique.mockResolvedValue(submission());
    tx.$queryRaw.mockResolvedValue([]);

    const res = await callRoute();

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("submissionNotFound");
    expect(tx.resultSubmission.updateMany).not.toHaveBeenCalled();
    expect(tx.pairing.updateMany).not.toHaveBeenCalled();
  });
});

describe("POST /results/confirm — online play (docs/plans/online-play.md)", () => {
  it("409 ONLINE_PLAY_RESULTS: a confirmation would enter a result the game produces", async () => {
    mockResolve.mockResolvedValue({ id: "tournament-A", resultEntryMode: "BOTH_CONFIRM", onlinePlay: true });
    const res = (await callRoute()) as unknown as { status: number; body: { error?: string; code?: string } };
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "onlinePlayResults", code: "ONLINE_PLAY_RESULTS" });
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});
