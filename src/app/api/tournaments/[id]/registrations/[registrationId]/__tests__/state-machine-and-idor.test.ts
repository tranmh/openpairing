import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * PATCH /registrations/[registrationId] — approve/reject state machine and
 * cross-tournament IDOR. The existing route.test.ts covers the approval
 * field-mapping; this suite pins:
 *
 *   - registration row belonging to ANOTHER tournament → 404, no state change
 *     (the route must check registration.tournamentId against the [id] the
 *     guard authorized, or a collaborator of tournament A could process
 *     tournament B's registrations by id)
 *   - the PENDING-only state machine: re-approve, reject-after-approve,
 *     approve-after-reject, re-reject → all 409, no writes
 *   - Zod-invalid bodies → 400 { error: invalidData, details }
 *   - approval/rejection responses + audit rows
 */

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

function fakeRequest(body: unknown): Request {
  return { json: async () => body } as unknown as Request;
}

function registration(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "reg-1",
    email: "alice@example.com",
    status: "PENDING",
    tournamentId: "tournament-A",
    playerData: { name: "Alice", ratingNational: 1500 },
    ...overrides,
  };
}

async function callPatch(body: unknown, tournamentId = "tournament-A") {
  const { PATCH } = await import("../route");
  return (await PATCH(fakeRequest(body), {
    params: Promise.resolve({ id: tournamentId, registrationId: "reg-1" }),
  })) as unknown as { status: number; body: Record<string, unknown> };
}

describe("cross-tournament IDOR", () => {
  it("404s a registration row that belongs to ANOTHER tournament, without touching it", async () => {
    // The guard authorized tournament-A; the row lives in tournament-B.
    mockRegistrationFindUnique.mockResolvedValue(
      registration({ tournamentId: "tournament-B" }),
    );
    const res = await callPatch({ status: "APPROVED" });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "registrationNotFound" });
    expect(mockPlayerCreate).not.toHaveBeenCalled();
    expect(mockRegistrationUpdate).not.toHaveBeenCalled();
  });

  it("404s a nonexistent registration id", async () => {
    mockRegistrationFindUnique.mockResolvedValue(null);
    const res = await callPatch({ status: "REJECTED" });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "registrationNotFound" });
  });
});

describe("PENDING-only state machine", () => {
  it.each([
    ["re-approve an APPROVED row", "APPROVED", "APPROVED"],
    ["reject an APPROVED row", "APPROVED", "REJECTED"],
    ["approve a REJECTED row", "REJECTED", "APPROVED"],
    ["re-reject a REJECTED row", "REJECTED", "REJECTED"],
  ])("%s → 409 registrationAlreadyProcessed, no writes", async (_label, current, requested) => {
    mockRegistrationFindUnique.mockResolvedValue(registration({ status: current }));
    const res = await callPatch({ status: requested });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "registrationAlreadyProcessed" });
    expect(mockPlayerCreate).not.toHaveBeenCalled();
    expect(mockRegistrationUpdate).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });
});

describe("body validation", () => {
  it.each([
    ["unknown status value", { status: "MAYBE" }],
    ["lowercase status", { status: "approved" }],
    ["missing status", { rejectionNote: "x" }],
    ["null body (JSON null is client-sendable)", null],
  ])("%s → 400 { error: invalidData, details }", async (_label, body) => {
    mockRegistrationFindUnique.mockResolvedValue(registration());
    const res = await callPatch(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidData");
    expect(res.body.details).toBeDefined();
    expect(mockRegistrationUpdate).not.toHaveBeenCalled();
  });
});

describe("success responses + audit", () => {
  it("approval flips the row to APPROVED with the new playerId and answers { status, playerId }", async () => {
    mockRegistrationFindUnique.mockResolvedValue(registration());
    const res = await callPatch({ status: "APPROVED" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "APPROVED", playerId: "player-new" });
    expect(mockRegistrationUpdate).toHaveBeenCalledWith({
      where: { id: "reg-1" },
      data: { status: "APPROVED", playerId: "player-new" },
    });
    const audit = vi.mocked(logAudit).mock.calls[0]![0] as unknown as Record<string, unknown>;
    expect(audit).toMatchObject({
      tournamentId: "tournament-A",
      type: "REGISTRATION_APPROVED",
      before: { status: "PENDING" },
      after: { status: "APPROVED", playerId: "player-new" },
    });
  });

  it("rejection answers { status: REJECTED } and truncates the audit note to 200 chars", async () => {
    mockRegistrationFindUnique.mockResolvedValue(registration());
    const longNote = "x".repeat(500);
    const res = await callPatch({ status: "REJECTED", rejectionNote: longNote });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "REJECTED" });
    // The row stores the full note; the audit meta stores the 200-char slice.
    expect(mockRegistrationUpdate).toHaveBeenCalledWith({
      where: { id: "reg-1" },
      data: { status: "REJECTED", rejectionNote: longNote, waitlistPosition: null },
    });
    const audit = vi.mocked(logAudit).mock.calls[0]![0] as unknown as {
      type: string;
      meta: { rejectionNote: string };
    };
    expect(audit.type).toBe("REGISTRATION_REJECTED");
    expect(audit.meta.rejectionNote).toHaveLength(200);
  });
});
