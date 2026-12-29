import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /registrations/bulk — failure-path semantics the happy-path suite
 * (route.test.ts) does not cover:
 *
 *   - a failure mid-batch (F-B9): the approvals of one call are ONE
 *     transaction, so a failure on row N rolls rows 1..N-1 back too: nothing
 *     approved, no e-mail sent, no audit row. A refusal under the lock (the
 *     tournament finished meanwhile: ENTRY_TOURNAMENT_COMPLETED) is the
 *     explained 409 and, likewise, approves nobody. Before, every approval
 *     committed on its own and the answer did not say which ones had.
 *   - id scoping: the findMany filters on tournamentId + status PENDING, so
 *     cross-tournament ids and already-processed rows are silently ignored
 *     (never processed, never counted).
 *   - Zod-invalid bodies → 400 { error: invalidData, details }.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

const mockTournamentFindUniqueOrThrow = vi.fn();
const mockRegistrationFindMany = vi.fn();
const mockRegistrationUpdateMany = vi.fn();
const mockPlayerAggregate = vi.fn();
const mockRoundCount = vi.fn();
const mockTransaction = vi.fn();
const mockUserFindUnique = vi.fn();
const mockTxPlayerCreate = vi.fn();
const mockTxRegistrationUpdate = vi.fn();

// The starting rank is read under the Tournament row (FINDING-11,
// src/lib/starting-rank.ts; the lock is pinned in its own test): here it
// answers the mocked maximum + 1.
vi.mock("@/lib/starting-rank", async () => {
  const { db } = await import("@/lib/db");
  return {
    nextStartingRank: vi.fn(async (tx: { player?: { aggregate?: unknown } }, tournamentId: string) => {
      const client = (tx?.player?.aggregate ? tx : db) as typeof db;
      const max = (await client.player.aggregate({ where: { tournamentId }, _max: { startingRank: true } } as never)) as
        | { _max?: { startingRank?: number | null } }
        | undefined;
      return (max?._max?.startingRank ?? 0) + 1;
    }),
  };
});

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUniqueOrThrow: (...a: unknown[]) => mockTournamentFindUniqueOrThrow(...a) },
    registration: {
      findMany: (...a: unknown[]) => mockRegistrationFindMany(...a),
      updateMany: (...a: unknown[]) => mockRegistrationUpdateMany(...a),
    },
    player: { aggregate: (...a: unknown[]) => mockPlayerAggregate(...a) },
    round: { count: (...a: unknown[]) => mockRoundCount(...a) },
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    $transaction: (fn: (tx: unknown) => Promise<unknown>) => mockTransaction(fn),
  },
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({
    session: { user: { id: "arbiter-1", role: "ARBITER" } },
  })),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ kind: "USER", id: "arbiter-1" })),
}));

vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(async () => undefined),
}));

vi.mock("@/lib/email-templates", () => ({
  registrationApprovedEmail: vi.fn(async () => "<html/>"),
  registrationRejectedEmail: vi.fn(async () => "<html/>"),
}));

vi.mock("@/lib/url/server-base-url", () => ({
  getServerBaseUrl: vi.fn(() => "https://example.test"),
}));

vi.mock("@/lib/profile/user-resolver", () => ({
  shouldAutoClaim: vi.fn(() => false),
  autoClaimMatchingProfile: vi.fn(async () => null),
}));

vi.mock("@/lib/profile/key", () => ({
  derivePlayerProfileKey: vi.fn(() => "email-abc123"),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

import { logAudit } from "@/lib/audit";
import { sendEmail } from "@/lib/email";

beforeEach(() => {
  vi.clearAllMocks();
  mockTournamentFindUniqueOrThrow.mockResolvedValue({
    id: "tournament-A",
    name: "Test Open",
    publicSlug: "test-open",
    defaultFeeStatus: "PAID",
  });
  mockPlayerAggregate.mockResolvedValue({ _max: { startingRank: 0 } });
  mockRoundCount.mockResolvedValue(0);
  mockUserFindUnique.mockResolvedValue(null);
  mockRegistrationUpdateMany.mockResolvedValue({ count: 0 });
  mockTransaction.mockImplementation(async (fn) =>
    fn({
      player: { create: mockTxPlayerCreate },
      registration: { update: mockTxRegistrationUpdate },
      user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    }),
  );
  mockTxPlayerCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: `player-${data.startingRank}`,
    ...data,
  }));
  mockTxRegistrationUpdate.mockResolvedValue({});
});

function fakeRequest(body: unknown): Request {
  return { json: async () => body } as unknown as Request;
}

function pendingRegistration(id: string, email: string) {
  return {
    id,
    email,
    status: "PENDING",
    tournamentId: "tournament-A",
    playerData: { name: `Player ${id}`, ratingNational: 1500 },
  };
}

async function callBulk(body: unknown) {
  const { POST } = await import("../route");
  return (await POST(fakeRequest(body), {
    params: Promise.resolve({ id: "tournament-A" }),
  })) as unknown as { status: number; body: Record<string, unknown> };
}

describe("a failure mid-batch approves nobody (F-B9)", () => {
  it("failure on the second approval → 500, the batch rolled back: no e-mail, no audit", async () => {
    mockRegistrationFindMany.mockResolvedValue([
      pendingRegistration("reg-1", "a@example.com"),
      pendingRegistration("reg-2", "b@example.com"),
    ]);
    // The second Player insert blows up (e.g. P2002) inside the batch's transaction.
    mockTxPlayerCreate
      .mockImplementationOnce(async ({ data }: { data: Record<string, unknown> }) => ({ id: "player-1", ...data }))
      .mockRejectedValueOnce(new Error("P2002 unique constraint"));

    const res = await callBulk({ ids: ["reg-1", "reg-2"], status: "APPROVED" });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });

    // One transaction for the batch: its rejection rolls row 1 back too.
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockTxPlayerCreate).toHaveBeenCalledTimes(2);
    // Nothing committed, so nobody is told they were approved.
    expect(sendEmail).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("the tournament finished meanwhile → 409 ENTRY_TOURNAMENT_COMPLETED, nobody approved", async () => {
    mockRegistrationFindMany.mockResolvedValue([
      pendingRegistration("reg-1", "a@example.com"),
      pendingRegistration("reg-2", "b@example.com"),
    ]);
    const { nextStartingRank } = await import("@/lib/starting-rank");
    const { EntryClosed } = await import("@/lib/late-entry/completed");
    vi.mocked(nextStartingRank).mockRejectedValueOnce(
      new EntryClosed({ id: "tournament-A", name: "Test Open", type: "SWISS" }),
    );

    const res = await callBulk({ ids: ["reg-1", "reg-2"], status: "APPROVED" });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "ENTRY_TOURNAMENT_COMPLETED" });
    expect(mockTxPlayerCreate).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });
});

describe("id scoping — findMany is the IDOR/state filter", () => {
  it("queries exactly { id in ids, tournamentId, status: PENDING }", async () => {
    mockRegistrationFindMany.mockResolvedValue([pendingRegistration("reg-1", "a@example.com")]);
    await callBulk({ ids: ["reg-1", "reg-other-tournament"], status: "APPROVED" });
    expect(mockRegistrationFindMany).toHaveBeenCalledWith({
      where: {
        id: { in: ["reg-1", "reg-other-tournament"] },
        tournamentId: "tournament-A",
        status: "PENDING",
      },
    });
  });

  it("processed count reflects only the rows that matched the filter", async () => {
    mockRegistrationFindMany.mockResolvedValue([pendingRegistration("reg-1", "a@example.com")]);
    const res = await callBulk({ ids: ["reg-1", "reg-foreign"], status: "APPROVED" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ processed: 1, status: "APPROVED" });
    expect(mockTxPlayerCreate).toHaveBeenCalledTimes(1);
  });

  it("bulk reject only updates the matched rows, never the raw request ids", async () => {
    mockRegistrationFindMany.mockResolvedValue([pendingRegistration("reg-1", "a@example.com")]);
    await callBulk({ ids: ["reg-1", "reg-foreign"], status: "REJECTED", rejectionNote: "n" });
    expect(mockRegistrationUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["reg-1"] } },
      data: { status: "REJECTED", rejectionNote: "n" },
    });
  });
});

describe("body validation", () => {
  it.each([
    ["empty ids array", { ids: [], status: "APPROVED" }],
    ["missing status", { ids: ["reg-1"] }],
    ["unknown status", { ids: ["reg-1"], status: "MAYBE" }],
    ["null body", null],
  ])("%s → 400 { error: invalidData, details }", async (_label, body) => {
    const res = await callBulk(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidData");
    expect(res.body.details).toBeDefined();
    expect(mockRegistrationFindMany).not.toHaveBeenCalled();
  });
});

describe("batch audit row", () => {
  it("writes ONE bulk audit row with the processed ids after a successful batch", async () => {
    mockRegistrationFindMany.mockResolvedValue([
      pendingRegistration("reg-1", "a@example.com"),
      pendingRegistration("reg-2", "b@example.com"),
    ]);
    await callBulk({ ids: ["reg-1", "reg-2"], status: "APPROVED" });
    expect(logAudit).toHaveBeenCalledTimes(1);
    const audit = vi.mocked(logAudit).mock.calls[0]![0] as unknown as Record<string, unknown>;
    expect(audit).toMatchObject({
      tournamentId: "tournament-A",
      type: "REGISTRATION_APPROVED",
      meta: {
        bulk: true,
        processed: 2,
        status: "APPROVED",
        registrationIds: ["reg-1", "reg-2"],
      },
    });
  });
});
