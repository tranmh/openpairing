/**
 * BUG-021 exposing suite.
 *
 * POST /disputes had no rate limit and no duplicate guard: every call from
 * a portal-authed player creates a ResultDispute row AND an audit event,
 * without any per-pairing bound (the results routes bound their writes via
 * duplicate pre-checks; disputes deliberately allows repeat filings). A
 * player could flood the arbiter's dispute queue and the audit log without
 * limit. The sibling portal write surface (images POST) rate-limits the
 * exact same actor class (tournament + portal email, 10/min).
 *
 * Contract: consume `dispute-file:<tournamentId>:<email>` before the body
 * is parsed; deny answers 429 tooManyRequests + Retry-After with no
 * dispute row and no audit event.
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

const mockPlayerFindFirst = vi.fn();
const mockPairingFindUnique = vi.fn();
const mockSubmissionFindFirst = vi.fn();
const mockDisputeCreate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    player: { findFirst: (...args: unknown[]) => mockPlayerFindFirst(...args) },
    pairing: { findUnique: (...args: unknown[]) => mockPairingFindUnique(...args) },
    boardPairing: { findUnique: vi.fn() },
    resultSubmission: {
      findFirst: (...args: unknown[]) => mockSubmissionFindFirst(...args),
    },
    resultDispute: { create: (...args: unknown[]) => mockDisputeCreate(...args) },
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
  portalActor: vi.fn(() => ({ kind: "PORTAL", emailHash: "x" })),
}));

const mockConsumeRateLimit = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: (...args: unknown[]) => mockConsumeRateLimit(...args),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

const body = {
  pairingId: "pairing-1",
  raisedByPlayerId: "player-1",
  claimedResult: "WHITE_WIN",
  reason: "Wrong result recorded",
};

beforeEach(() => {
  vi.clearAllMocks();
  mockConsumeRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  mockResolve.mockResolvedValue({
    id: "tournament-A",
    status: "IN_PROGRESS",
    disputeWindowMinutes: 30,
  });
  mockGetPortalEmail.mockResolvedValue("raiser@example.com");
  mockPlayerFindFirst.mockResolvedValue({
    id: "player-1",
    tournamentId: "tournament-A",
    email: "raiser@example.com",
  });
  mockPairingFindUnique.mockResolvedValue({
    id: "pairing-1",
    whitePlayerId: "player-1",
    blackPlayerId: "player-2",
    updatedAt: new Date(),
    round: {
      tournamentId: "tournament-A",
      status: "IN_PROGRESS",
      updatedAt: new Date(),
    },
  });
  mockSubmissionFindFirst.mockResolvedValue(null);
  mockDisputeCreate.mockResolvedValue({ id: "dispute-1" });
});

async function callRoute() {
  const { POST } = await import("../route");
  return (await POST({ json: async () => body } as unknown as Request, {
    params: Promise.resolve({ slugOrId: "tournament-A" }),
  })) as unknown as { status: number; body: { error?: string } };
}

describe("BUG-021: POST /disputes must be rate-limited per tournament+email", () => {
  it("429s when the limiter denies — no dispute row, no audit event", async () => {
    mockConsumeRateLimit.mockResolvedValue({
      allowed: false,
      retryAfterMs: 42_000,
    });

    const res = await callRoute();

    expect(res.status).toBe(429);
    expect(res.body.error).toBe("tooManyRequests");
    expect(mockDisputeCreate).not.toHaveBeenCalled();
    expect(mockLogAudit).not.toHaveBeenCalled();
  });

  it("scopes the limiter key to tournament + portal email", async () => {
    const res = await callRoute();

    expect(res.status).toBe(201);
    expect(mockConsumeRateLimit).toHaveBeenCalledTimes(1);
    const [key] = mockConsumeRateLimit.mock.calls[0] as [string];
    expect(key).toContain("tournament-A");
    expect(key).toContain("raiser@example.com");
  });

  it("still files the dispute when the limiter allows (regression)", async () => {
    const res = await callRoute();

    expect(res.status).toBe(201);
    expect(mockDisputeCreate).toHaveBeenCalledTimes(1);
    expect(mockLogAudit).toHaveBeenCalledTimes(1);
  });
});
