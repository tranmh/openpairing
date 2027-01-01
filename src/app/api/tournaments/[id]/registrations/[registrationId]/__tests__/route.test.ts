import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

const mockRegistrationFindUnique = vi.fn();
const mockRegistrationUpdate = vi.fn();
const mockTournamentFindUnique = vi.fn();
const mockPlayerAggregate = vi.fn();
const mockPlayerCreate = vi.fn();
const mockRoundCount = vi.fn();
const mockUserFindUnique = vi.fn();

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
    registration: {
      count: async () => 0,
      findUnique: (...a: unknown[]) => mockRegistrationFindUnique(...a),
      update: (...a: unknown[]) => mockRegistrationUpdate(...a),
    },
    tournament: { findUnique: (...a: unknown[]) => mockTournamentFindUnique(...a) },
    player: {
      aggregate: (...a: unknown[]) => mockPlayerAggregate(...a),
      create: (...a: unknown[]) => mockPlayerCreate(...a),
    },
    round: { count: (...a: unknown[]) => mockRoundCount(...a) },
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    // The new Player row is created in a transaction: its starting rank is
    // read under the Tournament row (FINDING-11).
    $transaction: async (cb: (tx: unknown) => unknown) => {
      const { db } = await import("@/lib/db");
      return cb(db);
    },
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
  mockTournamentFindUnique.mockResolvedValue({
    id: "tournament-A",
    name: "Test Open",
    publicSlug: "test-open",
    defaultFeeStatus: "PAID",
  });
  mockPlayerAggregate.mockResolvedValue({ _max: { startingRank: 0 } });
  mockRoundCount.mockResolvedValue(0);
  mockUserFindUnique.mockResolvedValue(null);
  mockPlayerCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "player-new",
    ...data,
  }));
  mockRegistrationUpdate.mockResolvedValue({});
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

describe("PATCH /api/tournaments/[id]/registrations/[registrationId] (unchanged behavior after extraction)", () => {
  it("sets entryFeeStatus from tournament.defaultFeeStatus", async () => {
    mockRegistrationFindUnique.mockResolvedValue(pendingRegistration());

    const { PATCH } = await import("../route");
    const res = (await PATCH(fakeRequest({ status: "APPROVED" }), {
      params: Promise.resolve({ id: "tournament-A", registrationId: "reg-1" }),
    })) as unknown as { status: number };

    expect(res.status).toBe(200);
    expect(mockPlayerCreate).toHaveBeenCalledTimes(1);
    expect(mockPlayerCreate.mock.calls[0][0].data.entryFeeStatus).toBe("PAID");
  });

  it("links userId via _userId envelope field", async () => {
    mockRegistrationFindUnique.mockResolvedValue(
      pendingRegistration({ playerData: { name: "Alice", _userId: "user-9" } }),
    );

    const { PATCH } = await import("../route");
    await PATCH(fakeRequest({ status: "APPROVED" }), {
      params: Promise.resolve({ id: "tournament-A", registrationId: "reg-1" }),
    });

    expect(mockPlayerCreate.mock.calls[0][0].data.userId).toBe("user-9");
  });

  it("links userId via email match when _userId is absent", async () => {
    mockRegistrationFindUnique.mockResolvedValue(pendingRegistration());
    mockUserFindUnique.mockResolvedValue({ id: "user-matched" });

    const { PATCH } = await import("../route");
    await PATCH(fakeRequest({ status: "APPROVED" }), {
      params: Promise.resolve({ id: "tournament-A", registrationId: "reg-1" }),
    });

    expect(mockPlayerCreate.mock.calls[0][0].data.userId).toBe("user-matched");
  });

  it("returns 400 registrationDataInvalid when playerData fails registrationFormSchema", async () => {
    mockRegistrationFindUnique.mockResolvedValue(
      pendingRegistration({ playerData: { ratingNational: 1500 } }),
    );

    const { PATCH } = await import("../route");
    const res = (await PATCH(fakeRequest({ status: "APPROVED" }), {
      params: Promise.resolve({ id: "tournament-A", registrationId: "reg-1" }),
    })) as unknown as { status: number };

    expect(res.status).toBe(400);
    expect(mockPlayerCreate).not.toHaveBeenCalled();
  });

  it("409s an already-processed registration", async () => {
    mockRegistrationFindUnique.mockResolvedValue(pendingRegistration({ status: "APPROVED" }));

    const { PATCH } = await import("../route");
    const res = (await PATCH(fakeRequest({ status: "APPROVED" }), {
      params: Promise.resolve({ id: "tournament-A", registrationId: "reg-1" }),
    })) as unknown as { status: number };

    expect(res.status).toBe(409);
    expect(mockPlayerCreate).not.toHaveBeenCalled();
  });

  it("persists consents, preferredLocale, and registeredBy", async () => {
    mockRegistrationFindUnique.mockResolvedValue(
      pendingRegistration({
        playerData: {
          name: "Alice",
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
    );

    const { PATCH } = await import("../route");
    await PATCH(fakeRequest({ status: "APPROVED" }), {
      params: Promise.resolve({ id: "tournament-A", registrationId: "reg-1" }),
    });

    const data = mockPlayerCreate.mock.calls[0][0].data;
    expect(data.preferredLocale).toBe("fr");
    expect(data.registeredBy).toEqual({ registrantRelationship: "SELF", registrantName: "Alice" });
    expect(data.acceptedRulesVersion).toBe("v1");
    expect(data.acceptedPrivacyVersion).toBe("v2");
    expect(data.photoConsent).toBe(true);
    expect(data.profileConsent).toBe("OPT_IN");
  });

  it("rejects a registration and sends the rejection email", async () => {
    mockRegistrationFindUnique.mockResolvedValue(pendingRegistration());

    const { PATCH } = await import("../route");
    const res = (await PATCH(fakeRequest({ status: "REJECTED", rejectionNote: "No room" }), {
      params: Promise.resolve({ id: "tournament-A", registrationId: "reg-1" }),
    })) as unknown as { status: number };

    expect(res.status).toBe(200);
    expect(mockPlayerCreate).not.toHaveBeenCalled();
    expect(mockRegistrationUpdate).toHaveBeenCalledWith({
      where: { id: "reg-1" },
      data: { status: "REJECTED", rejectionNote: "No room", waitlistPosition: null },
    });
  });

  // docs/plans/arbiter-flexibility.md, Phase 6: a test copy never mails.
  it.each(["APPROVED", "REJECTED"])("%s on a test copy sends no email", async (status) => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "tournament-A",
      name: "Test Open (Test)",
      publicSlug: null,
      defaultFeeStatus: "PAID",
      isTestCopy: true,
    });
    mockRegistrationFindUnique.mockResolvedValue(pendingRegistration());
    const { sendEmail } = await import("@/lib/email");

    const { PATCH } = await import("../route");
    const res = (await PATCH(fakeRequest({ status }), {
      params: Promise.resolve({ id: "tournament-A", registrationId: "reg-1" }),
    })) as unknown as { status: number };

    expect(res.status).toBe(200);
    expect(mockTournamentFindUnique.mock.calls[0][0].select).toMatchObject({ isTestCopy: true });
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
