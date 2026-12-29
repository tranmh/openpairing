import { describe, it, expect, vi, beforeEach } from "vitest";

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

// tx-scoped mocks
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
  shouldAutoClaim: vi.fn(() => true),
  autoClaimMatchingProfile: vi.fn(async () => "profile-1"),
}));

vi.mock("@/lib/profile/key", () => ({
  derivePlayerProfileKey: vi.fn(() => "email-abc123"),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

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

  // Default transaction mock: run the callback against tx-scoped mocks.
  mockTransaction.mockImplementation(async (fn) =>
    fn({
      player: { create: mockTxPlayerCreate },
      registration: { update: mockTxRegistrationUpdate },
      user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    }),
  );

  mockTxPlayerCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "player-new",
    ...data,
  }));
  mockTxRegistrationUpdate.mockResolvedValue({});
});

function fakeRequest(body: object): Request {
  return { json: async () => body } as unknown as Request;
}

function pendingRegistration(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "reg-1",
    email: "alice@example.com",
    status: "PENDING",
    tournamentId: "tournament-A",
    playerData: { name: "Alice", ratingNational: 1500 },
    ...overrides,
  };
}

// docs/plans/arbiter-flexibility.md, Phase 6: a test copy never mails.
describe("POST /api/tournaments/[id]/registrations/bulk — test copy", () => {
  it.each(["APPROVED", "REJECTED"])("%s sends no email", async (status) => {
    mockTournamentFindUniqueOrThrow.mockResolvedValue({
      id: "tournament-A",
      name: "Test Open (Test)",
      publicSlug: null,
      defaultFeeStatus: "PAID",
      isTestCopy: true,
    });
    mockRegistrationFindMany.mockResolvedValue([pendingRegistration()]);
    const { sendEmail } = await import("@/lib/email");

    const { POST } = await import("../route");
    const res = (await POST(fakeRequest({ ids: ["reg-1"], status }), {
      params: Promise.resolve({ id: "tournament-A" }),
    })) as unknown as { status: number };

    expect(res.status).toBe(200);
    expect(mockTournamentFindUniqueOrThrow.mock.calls[0][0].select).toMatchObject({ isTestCopy: true });
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe("POST /api/tournaments/[id]/registrations/bulk", () => {
  it("sets entryFeeStatus from tournament.defaultFeeStatus (PAID), not the schema UNPAID default", async () => {
    mockRegistrationFindMany.mockResolvedValue([pendingRegistration()]);

    const { POST } = await import("../route");
    const res = (await POST(fakeRequest({ ids: ["reg-1"], status: "APPROVED" }), {
      params: Promise.resolve({ id: "tournament-A" }),
    })) as unknown as { status: number; body: { processed: number } };

    expect(res.status).toBe(200);
    expect(mockTxPlayerCreate).toHaveBeenCalledTimes(1);
    const createArgs = mockTxPlayerCreate.mock.calls[0][0];
    expect(createArgs.data.entryFeeStatus).toBe("PAID");
  });

  it("links userId via the _userId envelope field", async () => {
    mockRegistrationFindMany.mockResolvedValue([
      pendingRegistration({
        playerData: { name: "Alice", ratingNational: 1500, _userId: "user-9" },
      }),
    ]);

    const { POST } = await import("../route");
    await POST(fakeRequest({ ids: ["reg-1"], status: "APPROVED" }), {
      params: Promise.resolve({ id: "tournament-A" }),
    });

    const createArgs = mockTxPlayerCreate.mock.calls[0][0];
    expect(createArgs.data.userId).toBe("user-9");
    expect(mockUserFindUnique).not.toHaveBeenCalled();
  });

  it("links userId via case-insensitive email match when _userId is absent", async () => {
    mockRegistrationFindMany.mockResolvedValue([pendingRegistration()]);
    mockUserFindUnique.mockResolvedValue({ id: "user-matched" });

    const { POST } = await import("../route");
    await POST(fakeRequest({ ids: ["reg-1"], status: "APPROVED" }), {
      params: Promise.resolve({ id: "tournament-A" }),
    });

    expect(mockUserFindUnique).toHaveBeenCalledWith({
      where: { email: "alice@example.com" },
      select: { id: true },
    });
    const createArgs = mockTxPlayerCreate.mock.calls[0][0];
    expect(createArgs.data.userId).toBe("user-matched");
  });

  it("persists consents, preferredLocale, and registeredBy from the envelope", async () => {
    mockRegistrationFindMany.mockResolvedValue([
      pendingRegistration({
        playerData: {
          name: "Alice",
          ratingNational: 1500,
          _userId: "user-9",
          _preferredLocale: "fr",
          _registrant: { registrantRelationship: "SELF", registrantName: "Alice" },
          _consents: {
            acceptedRulesVersion: "v1",
            acceptedPrivacyVersion: "v2",
            photoConsent: true,
            profileConsent: true,
          },
        },
      }),
    ]);

    const { POST } = await import("../route");
    await POST(fakeRequest({ ids: ["reg-1"], status: "APPROVED" }), {
      params: Promise.resolve({ id: "tournament-A" }),
    });

    const data = mockTxPlayerCreate.mock.calls[0][0].data;
    expect(data.preferredLocale).toBe("fr");
    expect(data.registeredBy).toEqual({ registrantRelationship: "SELF", registrantName: "Alice" });
    expect(data.acceptedRulesVersion).toBe("v1");
    expect(data.acceptedPrivacyVersion).toBe("v2");
    expect(data.photoConsent).toBe(true);
    expect(data.profileConsent).toBe("OPT_IN");
  });

  it("rejects the whole request with 400 when any selected row's playerData fails registrationFormSchema, without creating any players", async () => {
    mockRegistrationFindMany.mockResolvedValue([
      pendingRegistration({ id: "reg-1", playerData: { name: "Alice", ratingNational: 1500 } }),
      pendingRegistration({
        id: "reg-2",
        email: "bob@example.com",
        // Missing required `name` -> fails registrationFormSchema.
        playerData: { ratingNational: 1400 },
      }),
    ]);

    const { POST } = await import("../route");
    const res = (await POST(fakeRequest({ ids: ["reg-1", "reg-2"], status: "APPROVED" }), {
      params: Promise.resolve({ id: "tournament-A" }),
    })) as unknown as { status: number };

    expect(res.status).toBe(400);
    expect(mockTxPlayerCreate).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("approves the batch in one transaction: all or nothing (F-B9)", async () => {
    mockRegistrationFindMany.mockResolvedValue([pendingRegistration(), pendingRegistration({ id: "reg-2", email: "bob@example.com" })]);

    const { POST } = await import("../route");
    await POST(fakeRequest({ ids: ["reg-1", "reg-2"], status: "APPROVED" }), {
      params: Promise.resolve({ id: "tournament-A" }),
    });

    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockTxPlayerCreate).toHaveBeenCalledTimes(2);
  });

  it("increments startingRank sequentially across approved rows", async () => {
    // The batch reads the maximum once, under the Tournament row
    // (FINDING-11), and numbers its rows on from it.
    mockPlayerAggregate.mockImplementation(async () => ({ _max: { startingRank: 10 } }));
    mockRegistrationFindMany.mockResolvedValue([
      pendingRegistration({ id: "reg-1", email: "a@example.com" }),
      pendingRegistration({ id: "reg-2", email: "b@example.com" }),
    ]);

    const { POST } = await import("../route");
    await POST(fakeRequest({ ids: ["reg-1", "reg-2"], status: "APPROVED" }), {
      params: Promise.resolve({ id: "tournament-A" }),
    });

    expect(mockTxPlayerCreate.mock.calls[0][0].data.startingRank).toBe(11);
    expect(mockTxPlayerCreate.mock.calls[1][0].data.startingRank).toBe(12);
  });

  it("does not create players and 404s when no PENDING registrations match", async () => {
    mockRegistrationFindMany.mockResolvedValue([]);

    const { POST } = await import("../route");
    const res = (await POST(fakeRequest({ ids: ["reg-x"], status: "APPROVED" }), {
      params: Promise.resolve({ id: "tournament-A" }),
    })) as unknown as { status: number };

    expect(res.status).toBe(404);
    expect(mockTxPlayerCreate).not.toHaveBeenCalled();
  });

  it("still bulk-rejects without touching Player creation logic", async () => {
    mockRegistrationFindMany.mockResolvedValue([pendingRegistration()]);

    const { POST } = await import("../route");
    const res = (await POST(
      fakeRequest({ ids: ["reg-1"], status: "REJECTED", rejectionNote: "Incomplete" }),
      { params: Promise.resolve({ id: "tournament-A" }) },
    )) as unknown as { status: number; body: { processed: number } };

    expect(res.status).toBe(200);
    expect(res.body.processed).toBe(1);
    expect(mockTxPlayerCreate).not.toHaveBeenCalled();
    expect(mockRegistrationUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["reg-1"] } },
      data: { status: "REJECTED", rejectionNote: "Incomplete" },
    });
  });
});
