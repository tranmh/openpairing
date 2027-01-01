/**
 * Portal GET must feed the bye-request UI with EVERY requestable round,
 * not just the Round rows that happen to exist. Normal generation creates
 * rounds lazily (only when paired), so future rounds have no Round row —
 * the payload pads `rounds` out to the tournament's announced round count
 * with synthetic { id: null, status: "FUTURE" } entries (incl. schedule),
 * and exposes tournament.type so the client can gate byes to SWISS.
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
const mockScheduleFindMany = vi.fn();
const mockPrizeFindMany = vi.fn();
const mockExcludedFindMany = vi.fn();
const mockHighlightFindMany = vi.fn();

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
    roundSchedule: { findMany: (...a: unknown[]) => mockScheduleFindMany(...a) },
    prizeConfig: { findMany: (...a: unknown[]) => mockPrizeFindMany(...a) },
    categoryConfig: { findMany: vi.fn(async () => []) },
    excludedRound: { findMany: (...a: unknown[]) => mockExcludedFindMany(...a) },
    highlight: { findMany: (...a: unknown[]) => mockHighlightFindMany(...a) },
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

const R2_DATE = new Date("2026-07-04T10:00:00.000Z");
const R5_DATE = new Date("2026-07-05T10:00:00.000Z");

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue({
    id: "tournament-A",
    name: "Open A",
    type: "SWISS",
    rounds: 5,
    registrationOpen: true,
    registrationDeadline: null,
    checkInEnabled: false,
    resultEntryMode: "ARBITER_ONLY",
    status: "IN_PROGRESS",
    rulesText: null,
    rulesUrl: null,
    rulesVersion: null,
    privacyVersion: null,
    entryFeeAmount: null,
    prizeCurrency: "EUR",
    byeRequestCutoffHours: 24,
  });
  mockGetPortalEmail.mockResolvedValue("player@example.com");
  mockRegistrationFindMany.mockResolvedValue([]);
  mockPlayerFindMany.mockResolvedValue([
    { id: "player-1", name: "P One", ratingNational: 0, ratingInternational: 0 },
  ]);
  mockRoundFindFirst.mockResolvedValue(null);
  // Only rounds 1 (completed) and 2 (paired) exist as Round rows; the
  // tournament announces 5 rounds.
  mockRoundFindMany.mockResolvedValue([
    { id: "round-1", roundNumber: 1, status: "COMPLETED" },
    { id: "round-2", roundNumber: 2, status: "PAIRED" },
  ]);
  mockPairingFindMany.mockResolvedValue([]);
  mockScheduleFindMany.mockResolvedValue([
    { roundNumber: 2, dateTime: R2_DATE },
    { roundNumber: 5, dateTime: R5_DATE },
  ]);
  mockPrizeFindMany.mockResolvedValue([]);
  mockExcludedFindMany.mockResolvedValue([]);
  mockHighlightFindMany.mockResolvedValue([]);
});

async function callGet() {
  const { GET } = await import("../route");
  return (await GET({} as Request, {
    params: Promise.resolve({ slugOrId: "tournament-A" }),
  })) as unknown as {
    status: number;
    body: {
      tournament: { type?: string; rounds: number };
      rounds: Array<{
        id: string | null;
        roundNumber: number;
        status: string;
        scheduledFor: string | null;
      }>;
    };
  };
}

describe("GET /portal — bye-request round data", () => {
  it("pads rounds out to the announced round count with FUTURE placeholders", async () => {
    const res = await callGet();

    expect(res.status).toBe(200);
    expect(res.body.rounds).toHaveLength(5);
    expect(res.body.rounds.map((r) => r.roundNumber)).toEqual([1, 2, 3, 4, 5]);

    // Existing Round rows keep id + real status
    expect(res.body.rounds[0]).toMatchObject({
      id: "round-1",
      status: "COMPLETED",
    });
    expect(res.body.rounds[1]).toMatchObject({ id: "round-2", status: "PAIRED" });

    // Rounds without a Round row become synthetic FUTURE entries
    for (const n of [3, 4, 5]) {
      const r = res.body.rounds[n - 1];
      expect(r.id).toBeNull();
      expect(r.status).toBe("FUTURE");
    }
  });

  it("attaches the schedule to synthetic FUTURE rounds too", async () => {
    const res = await callGet();

    expect(res.body.rounds[1].scheduledFor).toBe(R2_DATE.toISOString());
    expect(res.body.rounds[4].scheduledFor).toBe(R5_DATE.toISOString());
    expect(res.body.rounds[2].scheduledFor).toBeNull();
  });

  it("exposes tournament.type so the client can gate bye requests to SWISS", async () => {
    const res = await callGet();

    expect(res.body.tournament.type).toBe("SWISS");
  });

  it("keeps Round rows whose roundNumber exceeds the announced count", async () => {
    mockRoundFindMany.mockResolvedValue([
      { id: "round-1", roundNumber: 1, status: "COMPLETED" },
      { id: "round-6", roundNumber: 6, status: "PAIRED" },
    ]);

    const res = await callGet();

    const numbers = res.body.rounds.map((r) => r.roundNumber);
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6]);
    expect(res.body.rounds[5]).toMatchObject({ id: "round-6", status: "PAIRED" });
  });
});
