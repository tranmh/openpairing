/**
 * BUG-022 exposing suite (same class as the check-in route's "Bug B").
 *
 * POST /byes runs a findUnique pre-check then create on the
 * `playerId_roundId` unique key. Two concurrent taps both pass the
 * pre-check; the loser's create rejects with Prisma P2002 — which the
 * route's catch-all turned into 400 invalidRequest, telling the player
 * their perfectly valid double-tap was "invalid" instead of the 409
 * byeAlreadyRequested the pre-check gives. The check-in sibling maps
 * exactly this race to its pre-check's 409.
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

const mockPlayerFindFirst = vi.fn();
const mockRoundFindFirst = vi.fn();
const mockScheduleFindFirst = vi.fn();
const mockExcludedFindUnique = vi.fn();
const mockExcludedCreate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    player: { findFirst: (...args: unknown[]) => mockPlayerFindFirst(...args) },
    round: { findFirst: (...args: unknown[]) => mockRoundFindFirst(...args), upsert: vi.fn() },
    roundSchedule: { findFirst: (...args: unknown[]) => mockScheduleFindFirst(...args) },
    excludedRound: {
      findUnique: (...args: unknown[]) => mockExcludedFindUnique(...args),
      create: (...args: unknown[]) => mockExcludedCreate(...args),
      deleteMany: vi.fn(),
    },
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

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue({
    id: "tournament-A",
    type: "SWISS",
    rounds: 7,
    byeRequestCutoffHours: 24,
  });
  mockGetPortalEmail.mockResolvedValue("player@example.com");
  mockPlayerFindFirst.mockResolvedValue({
    id: "player-1",
    tournamentId: "tournament-A",
    email: "player@example.com",
  });
  mockRoundFindFirst.mockResolvedValue({
    id: "round-4",
    roundNumber: 4,
    status: "PENDING",
    tournamentId: "tournament-A",
  });
  mockScheduleFindFirst.mockResolvedValue(null);
  // Both concurrent taps pass the friendly pre-check…
  mockExcludedFindUnique.mockResolvedValue(null);
});

async function callPost() {
  const { POST } = await import("../route");
  return (await POST(
    { json: async () => ({ playerId: "player-1", roundId: "round-4" }) } as unknown as Request,
    { params: Promise.resolve({ slugOrId: "tournament-A" }) },
  )) as unknown as { status: number; body: { error?: string } };
}

describe("BUG-022: POST /byes concurrent double-tap (P2002)", () => {
  it("409s byeAlreadyRequested when the create loses the race, matching the pre-check", async () => {
    // …and the loser's create hits the playerId_roundId unique constraint.
    mockExcludedCreate.mockRejectedValue({ code: "P2002" });

    const res = await callPost();

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("byeAlreadyRequested");
  });

  it("still 400s invalidRequest on non-P2002 failures (catch-all unchanged)", async () => {
    mockExcludedCreate.mockRejectedValue(new Error("connection lost"));

    const res = await callPost();

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidRequest");
  });
});
