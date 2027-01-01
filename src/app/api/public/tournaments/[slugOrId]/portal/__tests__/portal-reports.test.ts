/**
 * The personal-report card of the portal (docs/plans/player-journey-bundle.md,
 * C1): once the tournament is COMPLETED the payload lists the email's players
 * the completion mail goes to — a withdrawn player who played included — with
 * the report link the portal cookie authorizes.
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
    params: Promise.resolve({ slugOrId: "open-a" }),
  })) as unknown as { status: number; body: { reports: Array<{ playerId: string; name: string; href: string }> } };
}

import { completedMailRecipientsWhere } from "@/lib/notify/tournament-completed";

describe("GET /portal — personal reports", () => {
  it("a tournament still running lists no reports", async () => {
    const res = await callGet();
    expect(res.body.reports).toEqual([]);
    expect(mockPlayerFindMany).toHaveBeenCalledTimes(1);
  });

  it("a COMPLETED tournament lists the email's report players with their report links", async () => {
    mockResolve.mockResolvedValue({ ...(await mockResolve()), status: "COMPLETED", publicSlug: "open-a" });
    mockPlayerFindMany.mockImplementation(async (args: { select: Record<string, boolean> }) =>
      "checkIn" in args.select
        ? [{ id: "player-1", name: "P One", ratingNational: 0, ratingInternational: 0 }]
        : [
            { id: "player-1", name: "P One" },
            { id: "player-9", name: "Withdrawn With Games" },
          ],
    );
    const res = await callGet();
    const reportCall = mockPlayerFindMany.mock.calls.find(([a]) => !("checkIn" in a.select))!;
    expect(reportCall[0]).toEqual({
      where: {
        ...completedMailRecipientsWhere("tournament-A"),
        email: { equals: "player@example.com", mode: "insensitive" },
      },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
    expect(res.body.reports).toEqual([
      { playerId: "player-1", name: "P One", href: "/api/public/tournaments/open-a/players/player-1/report.pdf" },
      {
        playerId: "player-9",
        name: "Withdrawn With Games",
        href: "/api/public/tournaments/open-a/players/player-9/report.pdf",
      },
    ]);
  });

  // A withdrawn player who played is a report player; their portal shows
  // their own row (not the "no players" empty state under the report card).
  it("a COMPLETED tournament lists the report players among the email's players, a withdrawn one included", async () => {
    mockResolve.mockResolvedValue({ ...(await mockResolve()), status: "COMPLETED", publicSlug: "open-a" });
    const withdrawn = { id: "player-9", name: "Withdrawn With Games", active: false, ratingNational: 0, ratingInternational: 0 };
    mockPlayerFindMany.mockImplementation(async (args: { select: Record<string, boolean>; where: Record<string, unknown> }) => {
      if (!("checkIn" in args.select)) return [{ id: "player-9", name: "Withdrawn With Games" }];
      const ids = (args.where.OR as Array<{ id?: { in: string[] } }> | undefined)?.flatMap((c) => c.id?.in ?? []) ?? [];
      return ids.includes("player-9") ? [withdrawn] : [];
    });
    const res = (await callGet()) as unknown as { body: { players: Array<{ id: string }> } };
    const playersCall = mockPlayerFindMany.mock.calls.find(([a]) => "checkIn" in a.select)![0];
    expect(playersCall.where).toEqual({
      email: { equals: "player@example.com", mode: "insensitive" },
      tournamentId: "tournament-A",
      OR: [{ active: true }, { id: { in: ["player-9"] } }],
    });
    expect(res.body.players.map((p) => p.id)).toEqual(["player-9"]);
  });

  it("a tournament still running lists active players only", async () => {
    await callGet();
    expect(mockPlayerFindMany.mock.calls[0][0].where).toEqual({
      email: { equals: "player@example.com", mode: "insensitive" },
      tournamentId: "tournament-A",
      active: true,
    });
  });
});

