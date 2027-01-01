/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * loadChromeData had NO test coverage at all before this suite. It backs the
 * hero band / status pill / tabs shared across every public tournament page
 * (see the file's own docstring), so a regression here is visible on every
 * public tournament view.
 */

const mockResolvePublicTournament = vi.fn();
vi.mock("@/lib/score-sheets/store", () => ({ hasPublishedGames: async () => false }));
vi.mock("@/lib/public/resolve-tournament", () => ({
  resolvePublicTournament: (...a: unknown[]) => mockResolvePublicTournament(...a),
}));

const mockAuth = vi.fn();
vi.mock("@/lib/auth", () => ({
  auth: (...a: unknown[]) => mockAuth(...a),
}));

const mockGetTournamentAccess = vi.fn();
vi.mock("@/lib/tournament-access", () => ({
  getTournamentAccess: (...a: unknown[]) => mockGetTournamentAccess(...a),
}));

const mockEventFindUnique = vi.fn();
const mockPlayerCount = vi.fn();
const mockRoundFindFirst = vi.fn();
const mockRoundCount = vi.fn();
const mockBroadcastGameCount = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    event: { findUnique: (...a: unknown[]) => mockEventFindUnique(...a) },
    player: { count: (...a: unknown[]) => mockPlayerCount(...a) },
    round: {
      findFirst: (...a: unknown[]) => mockRoundFindFirst(...a),
      count: (...a: unknown[]) => mockRoundCount(...a),
    },
    broadcastGame: { count: (...a: unknown[]) => mockBroadcastGameCount(...a) },
  },
}));

import { loadChromeData } from "../chrome-data";

const baseTournament = {
  id: "t1",
  publicSlug: "spring-open",
  createdById: "creator-1",
  eventId: null as string | null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockResolvePublicTournament.mockResolvedValue(baseTournament);
  mockAuth.mockResolvedValue(null);
  mockGetTournamentAccess.mockResolvedValue(null);
  mockEventFindUnique.mockResolvedValue(null);
  mockPlayerCount.mockResolvedValue(0);
  mockRoundFindFirst.mockResolvedValue(null);
  mockRoundCount.mockResolvedValue(0);
  mockBroadcastGameCount.mockResolvedValue(0);
});

describe("loadChromeData — basePath", () => {
  it("uses the publicSlug when present", async () => {
    const data = await loadChromeData("spring-open");
    expect(data.basePath).toBe("/public/tournaments/spring-open");
  });

  it("falls back to the id when publicSlug is null", async () => {
    mockResolvePublicTournament.mockResolvedValue({ ...baseTournament, publicSlug: null });
    const data = await loadChromeData("t1");
    expect(data.basePath).toBe("/public/tournaments/t1");
  });
});

describe("loadChromeData — editHref", () => {
  it("is undefined when unauthenticated — access helper not even consulted", async () => {
    mockAuth.mockResolvedValue(null);
    const data = await loadChromeData("spring-open");
    expect(data.editHref).toBeUndefined();
    expect(mockGetTournamentAccess).not.toHaveBeenCalled();
  });

  it("is set for OWNER access (owner / admins)", async () => {
    mockAuth.mockResolvedValue({ user: { id: "creator-1", role: "ARBITER" } });
    mockGetTournamentAccess.mockResolvedValue({ access: "OWNER", readOnly: false });
    const data = await loadChromeData("spring-open");
    expect(data.editHref).toBe("/tournaments/t1");
    expect(mockGetTournamentAccess).toHaveBeenCalledWith("t1");
  });

  it("is set for a FULL collaborator (previously hidden — owner/admin-only check)", async () => {
    mockAuth.mockResolvedValue({ user: { id: "collab-1", role: "ARBITER" } });
    mockGetTournamentAccess.mockResolvedValue({ access: "FULL", readOnly: false });
    const data = await loadChromeData("spring-open");
    expect(data.editHref).toBe("/tournaments/t1");
  });

  it("is undefined for READ_ONLY access (foreign arbiter)", async () => {
    mockAuth.mockResolvedValue({ user: { id: "someone-else", role: "ARBITER" } });
    mockGetTournamentAccess.mockResolvedValue({ access: "READ_ONLY", readOnly: true });
    const data = await loadChromeData("spring-open");
    expect(data.editHref).toBeUndefined();
  });

  it("is undefined when the access helper denies (no access at all)", async () => {
    mockAuth.mockResolvedValue({ user: { id: "someone-else", role: "PLAYER" } });
    mockGetTournamentAccess.mockResolvedValue(null);
    const data = await loadChromeData("spring-open");
    expect(data.editHref).toBeUndefined();
  });
});

describe("loadChromeData — event linkage", () => {
  it("is null and skips the query when the tournament has no eventId", async () => {
    const data = await loadChromeData("spring-open");
    expect(data.event).toBeNull();
    expect(mockEventFindUnique).not.toHaveBeenCalled();
  });

  it("populates siblings and currentTournamentId when eventId is set", async () => {
    mockResolvePublicTournament.mockResolvedValue({ ...baseTournament, eventId: "ev1" });
    mockEventFindUnique.mockResolvedValue({
      id: "ev1",
      name: "Summer Series",
      publicSlug: "summer-series",
      tournaments: [
        { id: "t1", name: "Spring Open", publicSlug: "spring-open" },
        { id: "t2", name: "Autumn Cup", publicSlug: "autumn-cup" },
      ],
    });
    const data = await loadChromeData("spring-open");
    expect(data.event).toEqual({
      name: "Summer Series",
      slug: "summer-series",
      siblings: [
        { id: "t1", name: "Spring Open", publicSlug: "spring-open" },
        { id: "t2", name: "Autumn Cup", publicSlug: "autumn-cup" },
      ],
      currentTournamentId: "t1",
    });
    expect(mockEventFindUnique.mock.calls[0][0].where).toEqual({ id: "ev1" });
  });

  it("falls back to the event id when its publicSlug is null", async () => {
    mockResolvePublicTournament.mockResolvedValue({ ...baseTournament, eventId: "ev1" });
    mockEventFindUnique.mockResolvedValue({
      id: "ev1",
      name: "Summer Series",
      publicSlug: null,
      tournaments: [],
    });
    const data = await loadChromeData("spring-open");
    expect(data.event?.slug).toBe("ev1");
  });
});

describe("loadChromeData — currentRound", () => {
  it("prefers the first paired round still being played over a COMPLETED one", async () => {
    mockRoundFindFirst.mockImplementation(async ({ where }: { where: { status: unknown } }) =>
      where.status !== "COMPLETED" ? { roundNumber: 5 } : { roundNumber: 4 },
    );
    const data = await loadChromeData("spring-open");
    expect(data.currentRound).toBe(5);
    // A round robin pairs all its rounds at once: the first one, not the last.
    expect(mockRoundFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tournamentId: "t1", status: { in: ["PAIRED", "IN_PROGRESS"] } },
        orderBy: { roundNumber: "asc" },
      }),
    );
  });

  it("falls back to the most recent COMPLETED round when no round is being played", async () => {
    mockRoundFindFirst.mockImplementation(async ({ where }: { where: { status: unknown } }) =>
      where.status !== "COMPLETED" ? null : { roundNumber: 3 },
    );
    const data = await loadChromeData("spring-open");
    expect(data.currentRound).toBe(3);
  });

  it("is undefined when there is no paired and no COMPLETED round", async () => {
    mockRoundFindFirst.mockResolvedValue(null);
    const data = await loadChromeData("spring-open");
    expect(data.currentRound).toBeUndefined();
  });
});

describe("loadChromeData — counters", () => {
  it("counts only active players", async () => {
    mockPlayerCount.mockResolvedValue(42);
    const data = await loadChromeData("spring-open");
    expect(data.playerCount).toBe(42);
    expect(mockPlayerCount).toHaveBeenCalledWith({
      where: { tournamentId: "t1", active: true },
    });
  });

  it("roundsPlayed reflects the COMPLETED round count, independent of currentRound", async () => {
    mockRoundCount.mockResolvedValue(6);
    const data = await loadChromeData("spring-open");
    expect(data.roundsPlayed).toBe(6);
    expect(mockRoundCount).toHaveBeenCalledWith({
      where: { tournamentId: "t1", status: "COMPLETED" },
    });
  });

  it("hasBroadcastGames is true only when the count is > 0", async () => {
    mockBroadcastGameCount.mockResolvedValue(0);
    expect((await loadChromeData("spring-open")).hasBroadcastGames).toBe(false);
    mockBroadcastGameCount.mockResolvedValue(1);
    expect((await loadChromeData("spring-open")).hasBroadcastGames).toBe(true);
  });
});
