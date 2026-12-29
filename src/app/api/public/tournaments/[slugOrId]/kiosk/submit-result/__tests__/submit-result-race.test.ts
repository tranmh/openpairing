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

vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterMs: 0 })),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

/** Statements issued on the transaction client, in order. */
const txCalls: string[] = [];

function makeTx() {
  return {
    $queryRaw: vi.fn(async (strings: TemplateStringsArray, ..._values: unknown[]) => {
      txCalls.push(`$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()}`);
      return [{ status: "IN_PROGRESS" }] as unknown[];
    }),
    resultSubmission: {
      findFirst: vi.fn(
        async (): Promise<{ id: string; status: string } | null> => {
          txCalls.push("resultSubmission.findFirst");
          return null;
        },
      ),
      create: vi.fn(async () => {
        txCalls.push("resultSubmission.create");
        return { id: "sub-1", status: "PENDING" };
      }),
    },
  };
}

let tx: ReturnType<typeof makeTx>;

beforeEach(() => {
  vi.clearAllMocks();
  txCalls.length = 0;
  tx = makeTx();
  mockTransaction.mockImplementation(async (fn) => fn(tx));
  mockResolve.mockResolvedValue({
    id: "tournament-A",
    type: "SWISS",
  });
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
    round: {
      id: "round-1",
      tournamentId: "tournament-A",
      status: "IN_PROGRESS",
    },
  });
  // Pre-check (outside any transaction) sees no duplicate.
  mockSubmissionFindFirst.mockResolvedValue(null);
  mockSubmissionCreate.mockResolvedValue({ id: "sub-1", status: "PENDING" });
});

function fakeRequest(body: object): Request {
  return {
    json: async () => body,
    headers: { get: () => null },
  } as unknown as Request;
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

describe("POST /kiosk/submit-result — duplicate-submission race guard (Bug 3)", () => {
  it("409s when a concurrent submission appears between pre-check and create", async () => {
    // The authoritative re-check inside the transaction finds the duplicate
    // a concurrent kiosk/portal request created after the friendly pre-check.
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

  it("creates the submission and returns 201 when the in-tx re-check finds nothing", async () => {
    const res = await callRoute();

    expect(res.status).toBe(201);
    expect(tx.resultSubmission.create).toHaveBeenCalledTimes(1);
  });
});

// Every ResultSubmission creator takes the round lock first (global lock
// order, src/lib/rounds/lock.ts), so a kiosk submit and a concurrent portal
// submit (or broadcast suggestion) for the same pairing serialize at the
// round row and the duplicate re-check below sees the other's committed row.
describe("POST /kiosk/submit-result — round lock before the duplicate re-check (G1)", () => {
  it("takes the round lock as the first statement, then re-checks, then creates", async () => {
    const res = await callRoute();

    expect(res.status).toBe(201);
    expect(txCalls[0]).toMatch(/^\$queryRaw SELECT "status" FROM "Round" WHERE "id" = \? FOR NO KEY UPDATE$/);
    expect(tx.$queryRaw.mock.calls[0].slice(1)).toEqual(["round-1"]);
    expect(txCalls.slice(1)).toEqual(["resultSubmission.findFirst", "resultSubmission.create"]);
  });

  it("a duplicate seen only under the lock answers the pre-check's 409 and creates nothing", async () => {
    tx.resultSubmission.findFirst.mockImplementation(async () => {
      txCalls.push("resultSubmission.findFirst");
      return { id: "sub-portal", status: "PENDING" };
    });

    const res = await callRoute();

    expect(res).toEqual({ status: 409, body: { error: "submissionExists" } });
    expect(txCalls).toEqual([
      expect.stringMatching(/^\$queryRaw /),
      "resultSubmission.findFirst",
    ]);
    expect(tx.resultSubmission.create).not.toHaveBeenCalled();
  });

  it("a round completed while the submit waited for the lock answers the pre-check's 400", async () => {
    tx.$queryRaw.mockImplementation(async () => [{ status: "COMPLETED" }]);

    const res = await callRoute();

    expect(res).toEqual({ status: 400, body: { error: "roundAlreadyCompleted" } });
    expect(tx.resultSubmission.create).not.toHaveBeenCalled();
  });
});
