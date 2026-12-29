import { describe, it, expect, vi, beforeEach } from "vitest";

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
const mockSubmissionCreate = vi.fn();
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
      create: (...args: unknown[]) => mockSubmissionCreate(...args),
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

vi.mock("@/lib/url/server-base-url", () => ({
  getServerBaseUrl: vi.fn(() => "http://localhost:3000"),
}));

// The next round's push after a completing write (src/lib/push/next-round.ts).
vi.mock("@/lib/push/next-round", () => ({ fireNextRoundPaired: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

function makeTx() {
  return {
    $queryRaw: vi.fn(async (..._args: unknown[]) => [{ status: "IN_PROGRESS" }] as unknown[]),
    pairing: {
      update: vi.fn(),
      updateMany: vi.fn(async () => ({ count: 1 })),
      findMany: vi.fn(async () => []),
    },
    resultSubmission: {
      create: vi.fn(async () => ({ id: "sub-1", status: "APPROVED" })),
      findFirst: vi.fn(
        async (): Promise<{ id: string; status: string } | null> => null,
      ),
    },
    round: { update: vi.fn() },
  };
}

let tx: ReturnType<typeof makeTx>;

beforeEach(() => {
  vi.clearAllMocks();
  tx = makeTx();
  mockTransaction.mockImplementation(async (fn) => fn(tx));
  mockGetPortalEmail.mockResolvedValue("white@example.com");
  mockPlayerFindUnique.mockResolvedValue({
    id: "p-white",
    tournamentId: "tournament-A",
    email: "white@example.com",
    name: "White Player",
  });
  mockPairingFindUnique.mockResolvedValue({
    id: "pairing-1",
    roundId: "round-1",
    whitePlayerId: "p-white",
    blackPlayerId: "p-black",
    result: "NOT_PLAYED",
    round: {
      id: "round-1",
      tournamentId: "tournament-A",
      status: "IN_PROGRESS",
      roundNumber: 1,
    },
    whitePlayer: { id: "p-white", email: "white@example.com", name: "White Player" },
    blackPlayer: { id: "p-black", email: "black@example.com", name: "Black Player" },
  });
  // Pre-check sees no existing submission (the race: another request
  // creates one between this check and the write).
  mockSubmissionFindFirst.mockResolvedValue(null);
  mockSubmissionCreate.mockResolvedValue({ id: "sub-1", status: "PENDING" });
});

function fakeRequest(body: object): Request {
  return { json: async () => body } as unknown as Request;
}

async function callRoute() {
  const { POST } = await import("../route");
  return (await POST(
    fakeRequest({
      pairingId: "pairing-1",
      claimedResult: "WHITE_WIN",
      playerId: "p-white",
    }),
    { params: Promise.resolve({ slugOrId: "tournament-A" }) },
  )) as unknown as { status: number; body: { error?: string } };
}

describe("POST /results — DIRECT_SUBMIT race guard (Bug 3)", () => {
  beforeEach(() => {
    mockResolve.mockResolvedValue({
      id: "tournament-A",
      resultEntryMode: "DIRECT_SUBMIT",
      publicSlug: "tournament-a",
      name: "Tournament A",
    });
  });

  it("409s when the conditional pairing write reports count 0 (lost the race)", async () => {
    tx.pairing.updateMany.mockResolvedValue({ count: 0 });

    const res = await callRoute();

    expect(res.status).toBe(409);
    expect(tx.resultSubmission.create).not.toHaveBeenCalled();
    expect(tx.round.update).not.toHaveBeenCalled();
  });

  it("creates submission and returns 201 when the conditional write succeeds", async () => {
    const res = await callRoute();

    expect(res.status).toBe(201);
    expect(tx.resultSubmission.create).toHaveBeenCalledTimes(1);
  });

  // Two players of different games submitting at once (or a submission next
  // to an arbiter PATCH) must not both conclude "a game is still open": the
  // round row is locked before the result write.
  it("locks the round row before the conditional result write", async () => {
    const res = await callRoute();

    expect(res.status).toBe(201);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const [strings, ...values] = tx.$queryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    expect(strings.join("?").replace(/\s+/g, " ").trim()).toBe(
      'SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE',
    );
    expect(values).toEqual(["round-1"]);
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.pairing.updateMany.mock.invocationCallOrder[0],
    );
  });
});

describe("POST /results — pending-submission duplicate guard (Bug 3)", () => {
  beforeEach(() => {
    mockResolve.mockResolvedValue({
      id: "tournament-A",
      resultEntryMode: "ARBITER_APPROVE",
      publicSlug: "tournament-a",
      name: "Tournament A",
    });
  });

  it("409s when a concurrent submission appears between pre-check and create", async () => {
    // Pre-check (outside tx) saw nothing; the authoritative re-check inside
    // the transaction finds the duplicate created by a concurrent request.
    tx.resultSubmission.findFirst.mockResolvedValue({
      id: "sub-other",
      status: "PENDING",
    });

    const res = await callRoute();

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("submissionExists");
    expect(tx.resultSubmission.create).not.toHaveBeenCalled();
    expect(mockSubmissionCreate).not.toHaveBeenCalled();
  });

  it("creates the pending submission when the in-tx re-check finds nothing", async () => {
    tx.resultSubmission.create.mockResolvedValue({
      id: "sub-1",
      status: "PENDING",
    });

    const res = await callRoute();

    expect(res.status).toBe(201);
  });

  // ResultSubmission has no unique constraint on pairingId: two submissions
  // for the same game (white and black at once) each re-checked "no
  // duplicate" in their own READ COMMITTED snapshot and both created one.
  // Taking the round lock first makes the in-transaction re-check
  // authoritative — the second submitter waits, then sees the first.
  it("locks the round row before the duplicate re-check", async () => {
    const res = await callRoute();

    expect(res.status).toBe(201);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const [strings, ...values] = tx.$queryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    expect(strings.join("?").replace(/\s+/g, " ").trim()).toBe(
      'SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE',
    );
    expect(values).toEqual(["round-1"]);
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.resultSubmission.findFirst.mock.invocationCallOrder[0],
    );
  });
});

describe("POST /results — the round status read under the round lock", () => {
  // The COMPLETED pre-check reads the round before the transaction; a round
  // completed while the submission waited for the lock must refuse it the
  // same way (DIRECT_SUBMIT writes the result; a pending submission would
  // queue one for a closed round).
  it.each(["DIRECT_SUBMIT", "ARBITER_APPROVE", "BOTH_CONFIRM"])(
    "%s: 400 roundAlreadyCompleted when the round was completed while the submission waited",
    async (mode) => {
      mockResolve.mockResolvedValue({
        id: "tournament-A",
        resultEntryMode: mode,
        publicSlug: "tournament-a",
        name: "Tournament A",
      });
      tx.$queryRaw.mockResolvedValue([{ status: "COMPLETED" }]);

      const res = await callRoute();

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("roundAlreadyCompleted");
      expect(tx.pairing.updateMany).not.toHaveBeenCalled();
      expect(tx.resultSubmission.create).not.toHaveBeenCalled();
    },
  );
});

describe("POST /results — round deleted while the submission waited (G5)", () => {
  it.each(["DIRECT_SUBMIT", "ARBITER_APPROVE"])(
    "%s: the lock finds no round → the pre-check's 404 pairingNotFound, nothing written",
    async (mode) => {
      mockResolve.mockResolvedValue({
        id: "tournament-A",
        resultEntryMode: mode,
        publicSlug: "tournament-a",
        name: "Tournament A",
      });
      tx.$queryRaw.mockResolvedValue([]);

      const res = await callRoute();

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("pairingNotFound");
      expect(tx.pairing.updateMany).not.toHaveBeenCalled();
      expect(tx.resultSubmission.create).not.toHaveBeenCalled();
    },
  );
});

describe("POST /results — DIRECT_SUBMIT: the next round's push", () => {
  beforeEach(() => {
    mockResolve.mockResolvedValue({
      id: "tournament-A",
      resultEntryMode: "DIRECT_SUBMIT",
      publicSlug: "tournament-a",
      name: "Tournament A",
    });
  });

  it("a submission that completes the round fires it once, after the commit", async () => {
    const { fireNextRoundPaired } = await import("@/lib/push/next-round");
    tx.pairing.findMany.mockResolvedValue([{ result: "WHITE_WIN" }, { result: "DRAW" }] as never);
    const res = await callRoute();
    expect(res.status).toBe(201);
    expect(fireNextRoundPaired).toHaveBeenCalledTimes(1);
    expect(fireNextRoundPaired).toHaveBeenCalledWith("tournament-A", 1);
    expect(vi.mocked(fireNextRoundPaired).mock.invocationCallOrder[0]).toBeGreaterThan(
      mockTransaction.mock.invocationCallOrder[0],
    );
  });

  it("a submission that leaves a game open does not fire it", async () => {
    const { fireNextRoundPaired } = await import("@/lib/push/next-round");
    tx.pairing.findMany.mockResolvedValue([{ result: "WHITE_WIN" }, { result: "NOT_PLAYED" }] as never);
    await callRoute();
    expect(fireNextRoundPaired).not.toHaveBeenCalled();
  });
});
