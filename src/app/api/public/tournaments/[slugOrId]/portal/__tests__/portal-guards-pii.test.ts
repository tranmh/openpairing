/**
 * Outer guards + PII discipline for GET /portal — the sibling
 * portal-byes-data.test.ts owns the round-padding payload.
 *
 * The portal response is scoped to ONE authenticated email, but the
 * pairings block embeds the OPPONENT's player row and the tournament block
 * re-serializes resolver fields — both places where a widened select/spread
 * would leak third-party PII (BUG-009/013 class).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

const mockRegistrationFindMany = vi.fn();
const mockPlayerFindMany = vi.fn();
const mockRoundFindFirst = vi.fn();
const mockRoundFindMany = vi.fn();
const mockPairingFindMany = vi.fn();

vi.mock("@/lib/fees/load", () => ({ loadOwnFees: async () => new Map() }));
vi.mock("@/lib/db", () => ({
  db: {
    registration: { findMany: (...a: unknown[]) => mockRegistrationFindMany(...a) },
    player: { findMany: (...a: unknown[]) => mockPlayerFindMany(...a) },
    round: {
      findFirst: (...a: unknown[]) => mockRoundFindFirst(...a),
      findMany: (...a: unknown[]) => mockRoundFindMany(...a),
    },
    pairing: { findMany: (...a: unknown[]) => mockPairingFindMany(...a) },
    roundSchedule: { findMany: vi.fn(async () => []) },
    prizeConfig: { findMany: vi.fn(async () => []) },
    categoryConfig: { findMany: vi.fn(async () => []) },
    excludedRound: { findMany: vi.fn(async () => []) },
    highlight: { findMany: vi.fn(async () => []) },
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

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/dwz/loader", () => ({
  loadPlayerDwzHistory: vi.fn(async () => null),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue({
    id: "tournament-A",
    name: "Open A",
    type: "SWISS",
    rounds: 2,
    registrationOpen: true,
    registrationDeadline: null,
    checkInEnabled: true,
    resultEntryMode: "BOTH_CONFIRM",
    status: "IN_PROGRESS",
    rulesText: null,
    rulesUrl: null,
    rulesVersion: null,
    privacyVersion: null,
    entryFeeAmount: null,
    prizeCurrency: "EUR",
    byeRequestCutoffHours: 24,
    // Fields the resolver returns but the portal must NOT re-serialize:
    registrationToken: "SECRET-invite-token",
    databaseKey: "SECRET-db-key",
    createdById: "user-arbiter-1",
    contactEmail: "arbiter-private@example.com",
  });
  mockGetPortalEmail.mockResolvedValue("alice@example.com");
  mockRegistrationFindMany.mockResolvedValue([]);
  mockPlayerFindMany.mockResolvedValue([
    { id: "p1", name: "Alice", ratingNational: 0, ratingInternational: 0 },
  ]);
  mockRoundFindFirst.mockResolvedValue({
    id: "round-1",
    roundNumber: 1,
    status: "IN_PROGRESS",
  });
  mockRoundFindMany.mockResolvedValue([
    { id: "round-1", roundNumber: 1, status: "IN_PROGRESS" },
  ]);
  mockPairingFindMany.mockResolvedValue([]);
});

async function callGet() {
  const { GET } = await import("../route");
  return (await GET({} as Request, {
    params: Promise.resolve({ slugOrId: "tournament-A" }),
  })) as unknown as {
    status: number;
    body: Record<string, unknown> & { error?: string };
  };
}

describe("GET /portal — outer guards", () => {
  it("404s for an unknown tournament before the cookie is read", async () => {
    mockResolve.mockResolvedValue(null);

    const res = await callGet();

    expect(res.status).toBe(404);
    expect(mockGetPortalEmail).not.toHaveBeenCalled();
  });

  it("401s notAuthenticated without a portal cookie — no data queried", async () => {
    mockGetPortalEmail.mockResolvedValue(null);

    const res = await callGet();

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("notAuthenticated");
    expect(mockPlayerFindMany).not.toHaveBeenCalled();
    expect(mockRegistrationFindMany).not.toHaveBeenCalled();
  });
});

describe("GET /portal — PII discipline", () => {
  it("player select never requests email/claimCode/birthDate columns", async () => {
    await callGet();

    const select = (
      mockPlayerFindMany.mock.calls[0][0] as { select: Record<string, true> }
    ).select;
    expect(select).not.toHaveProperty("email");
    expect(select).not.toHaveProperty("claimCode");
    expect(select).not.toHaveProperty("birthDate");
    expect(select).not.toHaveProperty("registeredBy");
    // The fields the portal UI actually needs stay requested.
    expect(select).toMatchObject({ id: true, name: true, checkIn: true });
  });

  it("opponent rows in pairings carry only id + name; submissions carry no submitter email", async () => {
    await callGet();

    const include = (
      mockPairingFindMany.mock.calls[0][0] as {
        include: {
          whitePlayer: { select: Record<string, true> };
          blackPlayer: { select: Record<string, true> };
          resultSubmissions: { select: Record<string, true> };
        };
      }
    ).include;
    expect(include.whitePlayer.select).toEqual({ id: true, name: true });
    expect(include.blackPlayer.select).toEqual({ id: true, name: true });
    expect(include.resultSubmissions.select).not.toHaveProperty(
      "submittedByEmail",
    );
  });

  it("re-serialized tournament block leaks none of the resolver's secret columns", async () => {
    const res = await callGet();

    expect(res.status).toBe(200);
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("SECRET-invite-token");
    expect(serialized).not.toContain("SECRET-db-key");
    expect(serialized).not.toContain("user-arbiter-1");
    expect(serialized).not.toContain("arbiter-private@example.com");
    // Own email is the portal's identity echo — allowed by design.
    expect(res.body.email).toBe("alice@example.com");
  });

  it("scopes registrations and players to the cookie email (case-insensitively) AND the resolved tournament", async () => {
    await callGet();

    expect(mockRegistrationFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: { equals: "alice@example.com", mode: "insensitive" }, tournamentId: "tournament-A" },
      }),
    );
    expect(mockPlayerFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          email: { equals: "alice@example.com", mode: "insensitive" },
          tournamentId: "tournament-A",
          active: true,
        },
      }),
    );
  });
});
