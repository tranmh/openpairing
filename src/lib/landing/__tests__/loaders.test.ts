import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { movedOutRowSql } from "@/lib/event/moved-out";

// Pass-through for unstable_cache so we exercise the underlying loader logic
// in unit tests. The real cache only works inside a Next.js request context;
// every wrapper it hands out is remembered with its key parts and options, so
// the caching guard at the bottom of this file can check that each exported
// loader IS such a wrapper.
const cacheWrappers = vi.hoisted(
  () => new Map<unknown, { keyParts: string[]; options: { tags?: string[]; revalidate?: number } }>(),
);
vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: unknown[]) => unknown>(
    fn: T,
    keyParts: string[],
    options: { tags?: string[]; revalidate?: number },
  ): T => {
    const wrapper = ((...args: unknown[]) => fn(...args)) as T;
    cacheWrappers.set(wrapper, { keyParts, options });
    return wrapper;
  },
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
}));

const mockTournamentCount = vi.fn();
const mockPlayerCount = vi.fn();
const mockPairingCount = vi.fn();
const mockTournamentFindFirst = vi.fn();
const mockTournamentGroupBy = vi.fn();
const mockUserFindUnique = vi.fn();
const mockTournamentFindMany = vi.fn();
const mockRoundFindMany = vi.fn();
const mockQueryRaw = vi.fn();
const mockHighlightFindMany = vi.fn();

const mockSnapshot = vi.fn();
vi.mock("@/lib/kiosk/snapshots", () => ({
  getStandingsSnapshot: (...a: unknown[]) => mockSnapshot(...a),
}));

// What is live is decided by src/lib/public/live-status.ts (own tests).
const mockLiveIds = vi.fn(async () => new Set(["t1", "t2"]));
vi.mock("@/lib/public/load-live", () => ({ loadLiveTournamentIds: () => mockLiveIds() }));

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    tournament: {
      count: (...a: unknown[]) => mockTournamentCount(...a),
      findFirst: (...a: unknown[]) => mockTournamentFindFirst(...a),
      groupBy: (...a: unknown[]) => mockTournamentGroupBy(...a),
      findMany: (...a: unknown[]) => mockTournamentFindMany(...a),
    },
    player: { count: (...a: unknown[]) => mockPlayerCount(...a) },
    pairing: { count: (...a: unknown[]) => mockPairingCount(...a) },
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    round: { findMany: (...a: unknown[]) => mockRoundFindMany(...a) },
    highlight: { findMany: (...a: unknown[]) => mockHighlightFindMany(...a) },
    $queryRaw: (...a: unknown[]) => mockQueryRaw(...a),
  },
}));

import {
  loadLandingStats,
  loadLandingActivity,
  loadLandingLeaderboards,
  loadLandingHighlights,
  loadLiveStandings,
  loadTournamentTimeseries,
  LANDING_CACHE_TAGS,
} from "../loaders";

function currentMonthKey(): string {
  return monthKeyBefore(0);
}

/** The UTC month key `monthsBack` months before the current month ("YYYY-MM"). */
function monthKeyBefore(monthsBack: number): string {
  const d = new Date();
  const index = d.getUTCFullYear() * 12 + d.getUTCMonth() - monthsBack;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockTournamentCount.mockResolvedValue(0);
  mockPlayerCount.mockResolvedValue(0);
  mockPairingCount.mockResolvedValue(0);
  mockTournamentFindFirst.mockResolvedValue(null);
  mockTournamentGroupBy.mockResolvedValue([]);
  mockTournamentFindMany.mockResolvedValue([]);
  mockRoundFindMany.mockResolvedValue([]);
  mockQueryRaw.mockResolvedValue([]);
  mockHighlightFindMany.mockResolvedValue([]);
  mockSnapshot.mockReset();
});

describe("loadLandingStats", () => {
  it("issues all five queries", async () => {
    await loadLandingStats();
    expect(mockTournamentCount).toHaveBeenCalledTimes(1);
    expect(mockPlayerCount).toHaveBeenCalledTimes(1);
    expect(mockPairingCount).toHaveBeenCalledTimes(1);
    expect(mockTournamentFindFirst).toHaveBeenCalledTimes(1);
    expect(mockTournamentGroupBy).toHaveBeenCalledTimes(1);
  });

  it("returns the stats shape consumed by the landing page", async () => {
    mockTournamentCount.mockResolvedValue(7);
    mockPlayerCount.mockResolvedValue(11);
    mockPairingCount.mockResolvedValue(99);
    const stats = await loadLandingStats();
    expect(stats.totalTournaments).toBe(7);
    expect(stats.totalPlayers).toBe(11);
    expect(stats.totalGames).toBe(99);
  });
});

describe("loadLandingActivity", () => {
  it("caps result at 15 items even when each scan window returns 30", async () => {
    mockTournamentFindMany
      .mockResolvedValueOnce(
        Array.from({ length: 30 }, (_, i) => ({
          id: `t${i}`,
          name: `T${i}`,
          publicSlug: `t${i}`,
          createdAt: new Date(2026, 0, i + 1),
          registrationOpen: false,
          updatedAt: new Date(2026, 0, i + 1),
        })),
      )
      .mockResolvedValueOnce(
        Array.from({ length: 30 }, (_, i) => ({
          id: `c${i}`,
          name: `C${i}`,
          publicSlug: `c${i}`,
          updatedAt: new Date(2026, 1, i + 1),
        })),
      );
    mockRoundFindMany.mockResolvedValue(
      Array.from({ length: 30 }, () => ({
        updatedAt: new Date(),
        roundNumber: 1,
        tournament: { id: "t", name: "T", publicSlug: "t" },
      })),
    );
    const items = await loadLandingActivity();
    expect(items.length).toBeLessThanOrEqual(15);
  });
});

describe("loadLandingActivity — item assembly", () => {
  it("emits both TOURNAMENT_CREATED and REGISTRATION_OPENED for a tournament with registration open", async () => {
    mockTournamentFindMany.mockResolvedValueOnce([
      {
        id: "t1",
        name: "Spring Open",
        publicSlug: "spring-open",
        createdAt: new Date("2026-01-01T00:00:00Z"),
        registrationOpen: true,
        updatedAt: new Date("2026-01-02T00:00:00Z"),
      },
    ]);
    const items = await loadLandingActivity();
    expect(items.map((i) => i.type).sort()).toEqual(
      ["REGISTRATION_OPENED", "TOURNAMENT_CREATED"].sort(),
    );
    const created = items.find((i) => i.type === "TOURNAMENT_CREATED");
    const opened = items.find((i) => i.type === "REGISTRATION_OPENED");
    // TOURNAMENT_CREATED uses createdAt; REGISTRATION_OPENED uses updatedAt —
    // they are NOT the same timestamp for this fixture.
    expect(created?.at).toBe("2026-01-01T00:00:00.000Z");
    expect(opened?.at).toBe("2026-01-02T00:00:00.000Z");
  });

  it("does not emit REGISTRATION_OPENED when registration is closed", async () => {
    mockTournamentFindMany.mockResolvedValueOnce([
      {
        id: "t1",
        name: "Spring Open",
        publicSlug: "spring-open",
        createdAt: new Date("2026-01-01T00:00:00Z"),
        registrationOpen: false,
        updatedAt: new Date("2026-01-02T00:00:00Z"),
      },
    ]);
    const items = await loadLandingActivity();
    expect(items.map((i) => i.type)).toEqual(["TOURNAMENT_CREATED"]);
  });

  it("interleaves items from all three sources newest-first by `at`", async () => {
    mockTournamentFindMany
      .mockResolvedValueOnce([
        {
          id: "created-old",
          name: "Old Created",
          publicSlug: "old-created",
          createdAt: new Date("2026-01-01T00:00:00Z"),
          registrationOpen: false,
          updatedAt: new Date("2026-01-01T00:00:00Z"),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "completed-newest",
          name: "Newest Completed",
          publicSlug: "newest-completed",
          updatedAt: new Date("2026-03-01T00:00:00Z"),
        },
      ]);
    mockRoundFindMany.mockResolvedValue([
      {
        updatedAt: new Date("2026-02-01T00:00:00Z"),
        roundNumber: 3,
        tournament: { id: "round-mid", name: "Mid Round", publicSlug: "mid-round" },
      },
    ]);
    const items = await loadLandingActivity();
    // Newest → oldest across ALL sources, not grouped by source.
    expect(items.map((i) => i.tournamentName)).toEqual([
      "Newest Completed",
      "Mid Round",
      "Old Created",
    ]);
  });
});

describe("loadLandingLeaderboards", () => {
  it("issues exactly one $queryRaw call", async () => {
    await loadLandingLeaderboards();
    expect(mockQueryRaw).toHaveBeenCalledTimes(1);
  });

  it("events: a player moved within an event (A's withdrawn row + B's row) counts that event once", async () => {
    await loadLandingLeaderboards();
    const [strings, ...values] = mockQueryRaw.mock.calls[0] as [TemplateStringsArray, ...never[]];
    const text = Prisma.sql(strings, ...values).sql;
    const nameEvents = text.slice(text.indexOf("name_events AS"));
    // The moved-out rule (src/lib/event/moved-out.ts), its other row in a published tournament too.
    const movedOut = movedOutRowSql({
      player: "pl",
      tournament: "t",
      otherTournamentFilter: `mo_t."visibility" = 'PUBLISHED'`,
    }).sql;
    expect(nameEvents).toContain(`AND NOT ${movedOut}`);
  });
});

describe("loadLandingHighlights", () => {
  it("excludes dismissed + revoked highlights, takes 8, newest first", async () => {
    await loadLandingHighlights();
    expect(mockHighlightFindMany).toHaveBeenCalledTimes(1);
    const args = mockHighlightFindMany.mock.calls[0]![0]!;
    expect(args.where).toEqual({
      dismissedAt: null,
      revokedAt: null,
      player: { tournament: { visibility: "PUBLISHED", isTestCopy: false } },
    });
    expect(args.take).toBe(8);
    expect(args.orderBy).toEqual({ createdAt: "desc" });
  });

  it("flattens the player/tournament relation into the wire shape", async () => {
    mockHighlightFindMany.mockResolvedValue([
      {
        id: "h1",
        type: "GIANT_SLAYER",
        payload: { playerRating: 1500, opponentRating: 1700 },
        createdAt: new Date("2026-06-01T10:00:00Z"),
        player: {
          name: "Alice",
          tournament: { name: "Spring Open", publicSlug: "spring-open" },
        },
      },
    ]);
    const items = await loadLandingHighlights();
    expect(items).toHaveLength(1);
    expect(items[0]).toEqual({
      id: "h1",
      type: "GIANT_SLAYER",
      payload: { playerRating: 1500, opponentRating: 1700 },
      playerName: "Alice",
      tournamentName: "Spring Open",
      publicSlug: "spring-open",
      at: "2026-06-01T10:00:00.000Z",
    });
  });

  it("returns [] when there are no highlights", async () => {
    const items = await loadLandingHighlights();
    expect(items).toEqual([]);
  });
});

describe("loadLiveStandings", () => {
  it("queries the live tournaments ordered by player count, take 3", async () => {
    mockTournamentFindMany.mockResolvedValue([]);
    await loadLiveStandings();
    expect(mockTournamentFindMany).toHaveBeenCalledTimes(1);
    const args = mockTournamentFindMany.mock.calls[0]![0]! as Record<string, unknown>;
    expect(args.where).toEqual({ visibility: "PUBLISHED", isTestCopy: false, id: { in: ["t1", "t2"] }, status: "IN_PROGRESS" });
    expect(args.orderBy).toEqual({ players: { _count: "desc" } });
    expect(args.take).toBe(3);
  });

  it("asks for no standings while nothing is live", async () => {
    mockLiveIds.mockResolvedValueOnce(new Set());
    expect(await loadLiveStandings()).toEqual([]);
    expect(mockTournamentFindMany).not.toHaveBeenCalled();
  });

  it("maps an individual snapshot using score and caps top3 at 3", async () => {
    mockTournamentFindMany.mockResolvedValue([
      { id: "t1", name: "Spring Open", publicSlug: "spring-open" },
    ]);
    mockSnapshot.mockResolvedValue({
      variant: "individual",
      round: 4,
      rows: Array.from({ length: 5 }, (_, i) => ({
        rank: i + 1,
        name: `P${i + 1}`,
        score: 5 - i,
      })),
    });
    const items = await loadLiveStandings();
    expect(items).toHaveLength(1);
    expect(items[0]!.variant).toBe("individual");
    expect(items[0]!.currentRound).toBe(4);
    expect(items[0]!.top3).toHaveLength(3);
    expect(items[0]!.top3[0]).toEqual({ rank: 1, name: "P1", score: 5 });
  });

  it("maps a team snapshot using matchPoints as score", async () => {
    mockTournamentFindMany.mockResolvedValue([
      { id: "t1", name: "Team Cup", publicSlug: "team-cup" },
    ]);
    mockSnapshot.mockResolvedValue({
      variant: "team",
      round: 2,
      rows: [
        { rank: 1, name: "Team A", matchPoints: 4, gamePoints: 9 },
        { rank: 2, name: "Team B", matchPoints: 3, gamePoints: 7 },
      ],
    });
    const items = await loadLiveStandings();
    expect(items[0]!.variant).toBe("team");
    expect(items[0]!.top3[0]).toEqual({ rank: 1, name: "Team A", score: 4 });
  });

  it("omits wam tournaments from the results", async () => {
    mockTournamentFindMany.mockResolvedValue([
      { id: "t1", name: "WAM Event", publicSlug: "wam-event" },
      { id: "t2", name: "Spring Open", publicSlug: "spring-open" },
    ]);
    mockSnapshot.mockImplementation((id: string) =>
      id === "t1"
        ? Promise.resolve({ variant: "wam", groups: [] })
        : Promise.resolve({
            variant: "individual",
            round: 1,
            rows: [{ rank: 1, name: "P1", score: 1 }],
          }),
    );
    const items = await loadLiveStandings();
    expect(items).toHaveLength(1);
    expect(items[0]!.tournamentName).toBe("Spring Open");
  });

  it("treats round null as currentRound 0 and empty rows as empty top3", async () => {
    mockTournamentFindMany.mockResolvedValue([
      { id: "t1", name: "Fresh", publicSlug: "fresh" },
    ]);
    mockSnapshot.mockResolvedValue({ variant: "individual", round: null, rows: [] });
    const items = await loadLiveStandings();
    expect(items[0]!.currentRound).toBe(0);
    expect(items[0]!.top3).toEqual([]);
  });
});

describe("loadTournamentTimeseries", () => {
  it("gap-fills to exactly 12 contiguous months ending at the current month", async () => {
    const cur = currentMonthKey();
    mockQueryRaw.mockResolvedValue([
      { month: "2026-03-01T00:00:00.000Z", count: BigInt(2) },
    ]);
    const points = await loadTournamentTimeseries();

    expect(points).toHaveLength(12);
    // Oldest→newest, contiguous, ending at the current month.
    expect(points[11]!.month).toBe(cur);
    for (let i = 1; i < points.length; i++) {
      const [py, pm] = points[i - 1]!.month.split("-").map(Number);
      const [cy, cm] = points[i]!.month.split("-").map(Number);
      const prevIdx = py! * 12 + (pm! - 1);
      const curIdx = cy! * 12 + (cm! - 1);
      expect(curIdx - prevIdx).toBe(1);
    }
  });

  /** A DB row three months back (inside the 12-month window whatever today is) lands there, coerced. */
  async function expectCountOnPopulatedMonth() {
    const populated = monthKeyBefore(3);
    mockQueryRaw.mockResolvedValue([
      { month: `${populated}-01T00:00:00.000Z`, count: BigInt(2) },
    ]);
    const points = await loadTournamentTimeseries();
    const month = points.find((p) => p.month === populated);
    expect(month?.count).toBe(2);
    expect(typeof month?.count).toBe("number");
    const others = points.filter((p) => p.month !== populated);
    expect(others).toHaveLength(11);
    for (const p of others) expect(p.count).toBe(0);
  }

  it("places the DB count (bigint→number) on the matching month and 0 elsewhere", async () => {
    await expectCountOnPopulatedMonth();
  });

  it("still checks the populated month's count in another year (June 2027)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-06-15T12:00:00Z"));
    try {
      await expectCountOnPopulatedMonth();
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns 12 months all zero when the DB has no rows", async () => {
    mockQueryRaw.mockResolvedValue([]);
    const points = await loadTournamentTimeseries();
    expect(points).toHaveLength(12);
    for (const p of points) expect(p.count).toBe(0);
  });
});

describe("landing loaders — caching guard", () => {
  // Under massive reader traffic the landing page is already dynamic (it
  // depends on searchParams), but the static parts (stats, activity,
  // leaderboards, …) must be cached or every reader hits Postgres.
  // unstable_cache from next/cache is the correct primitive.
  it.each([
    ["stats", loadLandingStats],
    ["activity", loadLandingActivity],
    ["leaderboards", loadLandingLeaderboards],
    ["highlights", loadLandingHighlights],
    ["live", loadLiveStandings],
    ["timeseries", loadTournamentTimeseries],
  ] as const)("the %s loader is an unstable_cache wrapper with its tag and a revalidate", (key, loader) => {
    const entry = cacheWrappers.get(loader);
    expect(entry, `${key} is not wrapped in unstable_cache`).toBeDefined();
    expect(entry!.keyParts).toHaveLength(1);
    expect(entry!.options.tags).toEqual([LANDING_CACHE_TAGS[key]]);
    expect(entry!.options.revalidate).toBeGreaterThan(0);
  });

  it("buckets the timeseries query by UTC month via date_trunc + AT TIME ZONE", async () => {
    await loadTournamentTimeseries();
    expect(mockQueryRaw).toHaveBeenCalledTimes(1);
    const sql = (mockQueryRaw.mock.calls[0][0] as TemplateStringsArray).join("?").replace(/\s+/g, " ");
    expect(sql).toContain(`date_trunc('month', "createdAt" AT TIME ZONE 'UTC') AS month`);
    expect(sql).toContain(`"createdAt" >= date_trunc('month', now() AT TIME ZONE 'UTC') - interval '11 months'`);
  });
});
