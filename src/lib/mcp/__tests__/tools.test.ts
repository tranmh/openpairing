/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

const mockLegacyPersonFindMany = vi.fn();
const mockClubFindMany = vi.fn();
const mockClubFindUnique = vi.fn();
const mockRankingEntryFindMany = vi.fn();
const mockRankingEntryCount = vi.fn();
const mockLegacyDwzTournamentFindMany = vi.fn();
const mockLegacyDwzTournamentFindUnique = vi.fn();
const mockLegacyDwzTournamentCount = vi.fn();
const mockLegacyDwzEvaluationFindMany = vi.fn();
const mockRatingListCount = vi.fn();
const mockRateLimitEntryFindUnique = vi.fn();
const mockRateLimitEntryUpsert = vi.fn();
const mockRateLimitEntryUpdate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    legacyPerson: { findMany: (...a: unknown[]) => mockLegacyPersonFindMany(...a) },
    club: {
      findMany: (...a: unknown[]) => mockClubFindMany(...a),
      findUnique: (...a: unknown[]) => mockClubFindUnique(...a),
    },
    rankingEntry: {
      findMany: (...a: unknown[]) => mockRankingEntryFindMany(...a),
      count: (...a: unknown[]) => mockRankingEntryCount(...a),
    },
    legacyDwzTournament: {
      findMany: (...a: unknown[]) => mockLegacyDwzTournamentFindMany(...a),
      findUnique: (...a: unknown[]) => mockLegacyDwzTournamentFindUnique(...a),
      count: (...a: unknown[]) => mockLegacyDwzTournamentCount(...a),
    },
    legacyDwzEvaluation: {
      findMany: (...a: unknown[]) => mockLegacyDwzEvaluationFindMany(...a),
    },
    ratingList: { count: (...a: unknown[]) => mockRatingListCount(...a) },
    // Finding 99: the limiter counts with one atomic statement; a returned row = counted.
    $queryRaw: async () => [{ count: 1 }],
    rateLimitEntry: {
      findUnique: (...a: unknown[]) => mockRateLimitEntryFindUnique(...a),
      upsert: (...a: unknown[]) => mockRateLimitEntryUpsert(...a),
      update: (...a: unknown[]) => mockRateLimitEntryUpdate(...a),
    },
  },
}));

const mockSearchDwzLocal = vi.fn();
vi.mock("@/lib/rating-lists/dwz-search", () => ({
  searchDwzLocal: (...a: unknown[]) => mockSearchDwzLocal(...a),
}));

const mockLoadRatingHistory = vi.fn();
vi.mock("@/lib/profile/rating-history", () => ({
  loadRatingHistory: (...a: unknown[]) => mockLoadRatingHistory(...a),
}));

import {
  searchPlayers,
  getPlayerRatingHistory,
  searchClubs,
  getClubProfile,
  searchLegacyTournaments,
  getLegacyTournament,
  getHealth,
  enforceMcpRateLimit,
  McpRateLimitError,
} from "../tools";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("searchPlayers", () => {
  it("rejects a query shorter than 2 characters", async () => {
    await expect(searchPlayers({ query: "a" })).rejects.toThrow();
  });

  it("returns current results without a legacy fallback when the current search fills the limit", async () => {
    mockSearchDwzLocal.mockResolvedValue({
      players: [
        {
          id: "e1",
          name: "Mueller, Max",
          dwz: 1800,
          club: "SC Test",
          fideId: "123",
          nationalId: null,
          birthDate: null,
          federation: "GER",
          sex: "m",
          pkz: "P1",
          dwzIndex: 5,
          membershipActive: true,
        },
      ],
      total: 1,
    });

    const result = await searchPlayers({ query: "Mueller", limit: 1 });

    expect(mockSearchDwzLocal).toHaveBeenCalledWith("Mueller", { limit: 1, offset: 0 });
    expect(mockLegacyPersonFindMany).not.toHaveBeenCalled();
    expect(result).toEqual({
      players: [
        {
          source: "current",
          id: "e1",
          name: "Mueller, Max",
          pkz: "P1",
          fideId: "123",
          dwz: 1800,
          club: "SC Test",
        },
      ],
      total: 1,
      legacyFallbackUsed: false,
    });
  });

  it("falls back to a LegacyPerson name search when current hits are thin", async () => {
    mockSearchDwzLocal.mockResolvedValue({ players: [], total: 0 });
    mockLegacyPersonFindMany.mockResolvedValue([
      { id: "lp1", pkz: "P9", name: "Mueller, Old", vorname: null, birthYear: null, sex: null, title: null, nation: null, fideId: null },
    ]);

    const result = await searchPlayers({ query: "Mueller", limit: 10 });

    expect(mockLegacyPersonFindMany).toHaveBeenCalledWith({
      where: { name: { contains: "Mueller", mode: "insensitive" } },
      take: 10,
      orderBy: { name: "asc" },
    });
    expect(result.legacyFallbackUsed).toBe(true);
    expect(result.players).toEqual([
      { source: "legacy", id: "lp1", name: "Mueller, Old", pkz: "P9", fideId: null, dwz: null, club: null },
    ]);
  });

  it("rejects a limit above 50 (the input schema itself caps it)", async () => {
    await expect(searchPlayers({ query: "Mueller", limit: 999 })).rejects.toThrow();
  });

  it("defaults the limit to 10 when omitted", async () => {
    mockSearchDwzLocal.mockResolvedValue({ players: [], total: 0 });
    mockLegacyPersonFindMany.mockResolvedValue([]);

    await searchPlayers({ query: "Mueller" });
    expect(mockSearchDwzLocal).toHaveBeenLastCalledWith("Mueller", { limit: 10, offset: 0 });
  });

  it("strips a leading wildcard before running the legacy fallback term", async () => {
    mockSearchDwzLocal.mockResolvedValue({ players: [], total: 0 });
    mockLegacyPersonFindMany.mockResolvedValue([]);

    await searchPlayers({ query: "*ueller", limit: 5 });
    expect(mockLegacyPersonFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { name: { contains: "ueller", mode: "insensitive" } } }),
    );
  });
});

describe("getPlayerRatingHistory", () => {
  it("rejects input with neither pkz nor fideId", async () => {
    await expect(getPlayerRatingHistory({})).rejects.toThrow();
  });

  it("merges DWZ and FIDE series into one chronological list tagged with ratingType", async () => {
    mockLoadRatingHistory.mockResolvedValue({
      DWZ: [
        { observedAt: new Date("2020-06-01"), rating: 1700, dwzIndex: 3, delta: 0, cumulativeDelta: 0, start: 1700, validityPeriod: "202023" },
      ],
      FIDE_STANDARD: [
        { observedAt: new Date("2019-01-01"), rating: 1650, dwzIndex: null, delta: 0, cumulativeDelta: 0, start: 1650, validityPeriod: "2019-01" },
      ],
      FIDE_RAPID: [],
      FIDE_BLITZ: [],
    });

    const result = await getPlayerRatingHistory({ pkz: "P1", fideId: "F1" });

    expect(mockLoadRatingHistory).toHaveBeenCalledWith({ pkz: "P1", fideId: "F1" });
    expect(result).toEqual([
      { observedAt: new Date("2019-01-01"), rating: 1650, dwzIndex: null, ratingType: "FIDE_STANDARD" },
      { observedAt: new Date("2020-06-01"), rating: 1700, dwzIndex: 3, ratingType: "DWZ" },
    ]);
  });
});

describe("searchClubs", () => {
  it("rejects a query shorter than 2 characters", async () => {
    await expect(searchClubs({ query: "a" })).rejects.toThrow();
  });

  it("queries by name OR clubKey, case-insensitive, capped at the limit", async () => {
    mockClubFindMany.mockResolvedValue([]);
    await searchClubs({ query: "Test", limit: 5 });

    expect(mockClubFindMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { name: { contains: "Test", mode: "insensitive" } },
          { clubKey: { contains: "Test", mode: "insensitive" } },
        ],
      },
      orderBy: { name: "asc" },
      take: 5,
      select: {
        name: true,
        clubKey: true,
        zps: true,
        lvCode: true,
        avgDwz: true,
        topDwz: true,
        memberCount: true,
      },
    });
  });
});

describe("getClubProfile", () => {
  it("returns null when the club doesn't exist", async () => {
    mockClubFindUnique.mockResolvedValue(null);
    const result = await getClubProfile({ clubKey: "vkz:9999" });
    expect(result).toBeNull();
    expect(mockRankingEntryFindMany).not.toHaveBeenCalled();
  });

  it("looks up top active players by the club's slug", async () => {
    mockClubFindUnique.mockResolvedValue({
      slug: "sc-test",
      name: "SC Test",
      clubKey: "vkz:123",
      federation: "GER",
      city: "Berlin",
      state: "BE",
      zps: "12345",
      lvCode: "C00",
      avgDwz: 1500,
      topDwz: 2000,
      memberCount: 42,
    });
    mockRankingEntryFindMany.mockResolvedValue([
      { name: "Top Player", fideId: "1", pkz: "P1", dwz: 2000 },
    ]);

    const result = await getClubProfile({ clubKey: "vkz:123" });

    expect(mockRankingEntryFindMany).toHaveBeenCalledWith({
      where: { clubSlug: "sc-test", active: true },
      orderBy: { dwz: { sort: "desc", nulls: "last" } },
      take: 10,
      select: { name: true, fideId: true, pkz: true, dwz: true },
    });
    expect(result?.topPlayers).toEqual([{ name: "Top Player", fideId: "1", pkz: "P1", dwz: 2000 }]);
    expect(result?.club.clubKey).toBe("vkz:123");
  });
});

describe("searchLegacyTournaments", () => {
  it("builds a where clause only from provided filters", async () => {
    mockLegacyDwzTournamentFindMany.mockResolvedValue([]);

    await searchLegacyTournaments({ query: "Open", vkz: "C00", year: 2015, limit: 20 });

    expect(mockLegacyDwzTournamentFindMany).toHaveBeenCalledWith({
      where: {
        name: { contains: "Open", mode: "insensitive" },
        organisationVkz: "C00",
        finishedOn: {
          gte: new Date(Date.UTC(2015, 0, 1)),
          lt: new Date(Date.UTC(2016, 0, 1)),
        },
      },
      orderBy: { finishedOn: { sort: "desc", nulls: "last" } },
      take: 20,
      select: {
        legacyId: true,
        tcode: true,
        name: true,
        organisationVkz: true,
        rounds: true,
        finishedOn: true,
        computedOn: true,
      },
    });
  });

  it("omits filters entirely when no arguments are given", async () => {
    mockLegacyDwzTournamentFindMany.mockResolvedValue([]);
    await searchLegacyTournaments({});
    expect(mockLegacyDwzTournamentFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {} }),
    );
  });
});

describe("getLegacyTournament", () => {
  it("returns null when the tournament doesn't exist", async () => {
    mockLegacyDwzTournamentFindUnique.mockResolvedValue(null);
    const result = await getLegacyTournament({ legacyId: 404 });
    expect(result).toBeNull();
    expect(mockLegacyDwzEvaluationFindMany).not.toHaveBeenCalled();
  });

  it("caps evaluations at 500 and reports truncation", async () => {
    mockLegacyDwzTournamentFindUnique.mockResolvedValue({
      legacyId: 1,
      tcode: "T1",
      name: "Old Open",
      organisationVkz: "C00",
      rounds: 9,
      finishedOn: new Date("2015-05-01"),
      computedOn: new Date("2015-05-10"),
    });
    const rows = Array.from({ length: 501 }, (_, i) => ({
      pkz: `P${i}`,
      dwzOld: 1500,
      dwzNew: 1510,
      games: 9,
      points: 5,
    }));
    mockLegacyDwzEvaluationFindMany.mockResolvedValue(rows);

    const result = await getLegacyTournament({ legacyId: 1 });

    expect(mockLegacyDwzEvaluationFindMany).toHaveBeenCalledWith({
      where: { tournament: { legacyId: 1 } },
      orderBy: { pkz: "asc" },
      take: 501,
      select: { pkz: true, dwzOld: true, dwzNew: true, games: true, points: true },
    });
    expect(result?.evaluationsTruncated).toBe(true);
    expect(result?.evaluations).toHaveLength(500);
  });

  it("reports no truncation when at or under the cap", async () => {
    mockLegacyDwzTournamentFindUnique.mockResolvedValue({
      legacyId: 2,
      tcode: null,
      name: "Small Open",
      organisationVkz: null,
      rounds: 5,
      finishedOn: null,
      computedOn: null,
    });
    mockLegacyDwzEvaluationFindMany.mockResolvedValue([
      { pkz: "P1", dwzOld: 1500, dwzNew: 1505, games: 5, points: 3 },
    ]);

    const result = await getLegacyTournament({ legacyId: 2 });
    expect(result?.evaluationsTruncated).toBe(false);
    expect(result?.evaluations).toHaveLength(1);
  });
});

describe("getHealth", () => {
  it("returns ok:true, an ISO time, and the three counts", async () => {
    mockRatingListCount.mockResolvedValue(3);
    mockRankingEntryCount.mockResolvedValue(1234);
    mockLegacyDwzTournamentCount.mockResolvedValue(56789);

    const result = await getHealth();

    expect(result.ok).toBe(true);
    expect(() => new Date(result.time).toISOString()).not.toThrow();
    expect(result.counts).toEqual({
      ratingLists: 3,
      rankingEntries: 1234,
      legacyTournaments: 56789,
    });
  });
});

describe("enforceMcpRateLimit", () => {
  it("allows the call through when under budget", async () => {
    mockRateLimitEntryFindUnique.mockResolvedValue(null);
    mockRateLimitEntryUpsert.mockResolvedValue({});

    await expect(
      enforceMcpRateLimit("search_players", { "x-forwarded-for": "1.2.3.4" }),
    ).resolves.toBeUndefined();
    expect(mockRateLimitEntryFindUnique).toHaveBeenCalledWith({
      where: { key: "mcp:search_players:1.2.3.4" },
    });
  });

  it("throws McpRateLimitError once the window's max is exceeded", async () => {
    mockRateLimitEntryFindUnique.mockResolvedValue({
      key: "mcp:search_players:1.2.3.4",
      count: 30,
      windowStart: new Date(),
    });

    await expect(
      enforceMcpRateLimit("search_players", { "x-forwarded-for": "1.2.3.4" }),
    ).rejects.toBeInstanceOf(McpRateLimitError);
  });

  it("falls back to 'unknown' when no IP header is present", async () => {
    mockRateLimitEntryFindUnique.mockResolvedValue(null);
    mockRateLimitEntryUpsert.mockResolvedValue({});

    await enforceMcpRateLimit("get_health", undefined);
    expect(mockRateLimitEntryFindUnique).toHaveBeenCalledWith({
      where: { key: "mcp:get_health:unknown" },
    });
  });
});
