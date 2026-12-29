/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { TournamentType } from "@/generated/prisma/client";

vi.mock("@/lib/db", () => ({
  db: {
    player: { findMany: vi.fn() },
    round: { findMany: vi.fn() },
    roundSchedule: { findMany: vi.fn() },
    stage: { count: vi.fn() },
  },
}));
vi.mock("@/lib/kiosk/snapshots", () => ({
  getStandingsSnapshot: vi.fn(),
  getPairingsSnapshot: vi.fn(),
  getCrosstableSnapshot: vi.fn(),
  getKoBracketSnapshot: vi.fn(),
  getLatestResultsSnapshot: vi.fn(),
}));
vi.mock("@/lib/dwz/loader", () => ({
  loadPlayerDwzHistory: vi.fn(),
}));

import { db } from "@/lib/db";
import {
  getStandingsSnapshot,
  getPairingsSnapshot,
  getCrosstableSnapshot,
  getKoBracketSnapshot,
} from "@/lib/kiosk/snapshots";
import { loadPlayerDwzHistory } from "@/lib/dwz/loader";
import {
  PUBLIC_JSON_FORMAT,
  PUBLIC_JSON_VERSION,
  wrapEnvelope,
  jsonFilename,
  jsonDownloadHeaders,
  buildInfoSection,
  buildPlayersSection,
  buildScheduleSection,
  buildPlayerSection,
  buildTournamentBundle,
} from "@/lib/export/public-json";

const mockPlayers = vi.mocked(db.player.findMany);
const mockRounds = vi.mocked(db.round.findMany);
const mockSchedules = vi.mocked(db.roundSchedule.findMany);
const mockStandings = vi.mocked(getStandingsSnapshot);
const mockPairings = vi.mocked(getPairingsSnapshot);
const mockCrosstable = vi.mocked(getCrosstableSnapshot);
const mockBracket = vi.mocked(getKoBracketSnapshot);
const mockDwz = vi.mocked(loadPlayerDwzHistory);

const ALL_TYPES: TournamentType[] = [
  "SWISS",
  "ROUND_ROBIN",
  "WAM",
  "KNOCKOUT",
  "SWISS_TEAM",
  "RR_TEAM",
  "KNOCKOUT_TEAM",
];
const KO_TYPES = new Set<TournamentType>(["KNOCKOUT", "KNOCKOUT_TEAM"]);

function fakeTournament(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "t1",
    publicSlug: "spring-open",
    name: "Spring Open",
    type: "SWISS" as TournamentType,
    status: "IN_PROGRESS" as const,
    organizer: "Club X",
    chiefArbiter: "Jane Arbiter",
    director: "Joe Director",
    federation: "GER",
    location: "Berlin",
    timeControl: "90+30",
    timeControlType: "CLASSICAL",
    ratedFide: true,
    ratedNational: false,
    rounds: 5,
    remarks: "# Bring your own set",
    dateFrom: new Date("2026-05-01T00:00:00.000Z"),
    dateTo: new Date("2026-05-05T00:00:00.000Z"),
    descriptionDe: "Hallo",
    descriptionEn: "Hello",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockStandings.mockResolvedValue({ variant: "individual" } as never);
  mockPairings.mockResolvedValue({ variant: "individual" } as never);
  mockCrosstable.mockResolvedValue({ variant: "individual" } as never);
  mockBracket.mockResolvedValue({ tournamentName: "Spring Open" } as never);
  mockPlayers.mockResolvedValue([] as never);
  mockRounds.mockResolvedValue([] as never);
  mockSchedules.mockResolvedValue([] as never);
  // No knockout stage unless a test says so (hasKnockoutBracket).
  vi.mocked(db.stage.count).mockResolvedValue(0 as never);
});

describe("wrapEnvelope", () => {
  it("wraps data in the stable public contract envelope", () => {
    const env = wrapEnvelope(fakeTournament(), "standings", { hello: "world" });
    expect(env.format).toBe(PUBLIC_JSON_FORMAT);
    expect(env.version).toBe(PUBLIC_JSON_VERSION);
    expect(env.section).toBe("standings");
    expect(env.data).toEqual({ hello: "world" });
    expect(env.tournament).toEqual({
      id: "t1",
      slug: "spring-open",
      name: "Spring Open",
      type: "SWISS",
      status: "IN_PROGRESS",
    });
    // generatedAt is a valid ISO timestamp
    expect(() => new Date(env.generatedAt).toISOString()).not.toThrow();
    expect(env.generatedAt).toBe(new Date(env.generatedAt).toISOString());
  });

  it("falls back to id when publicSlug is null", () => {
    const env = wrapEnvelope(fakeTournament({ publicSlug: null }), "info", {});
    expect(env.tournament.slug).toBe("t1");
  });
});

describe("jsonFilename / jsonDownloadHeaders", () => {
  it("builds a slugged filename, with round suffix when given", () => {
    expect(jsonFilename("spring-open", "standings")).toBe("spring-open-standings.json");
    expect(jsonFilename("spring-open", "standings", 5)).toBe("spring-open-standings-r5.json");
    expect(jsonFilename("spring-open", "standings", null)).toBe("spring-open-standings.json");
  });

  it("forces a JSON file download (attachment) and no caching", () => {
    const h = jsonDownloadHeaders("spring-open-tournament.json");
    expect(h["Content-Type"]).toMatch(/application\/json/);
    expect(h["Content-Disposition"]).toBe(
      'attachment; filename="spring-open-tournament.json"',
    );
    expect(h["Cache-Control"]).toBe("no-store");
  });
});

describe("buildInfoSection", () => {
  it("projects the public tournament metadata shown on the overview page", () => {
    const info = buildInfoSection(fakeTournament());
    expect(info).toMatchObject({
      name: "Spring Open",
      type: "SWISS",
      status: "IN_PROGRESS",
      organizer: "Club X",
      chiefArbiter: "Jane Arbiter",
      director: "Joe Director",
      federation: "GER",
      location: "Berlin",
      timeControl: "90+30",
      timeControlType: "CLASSICAL",
      ratedFide: true,
      ratedNational: false,
      rounds: 5,
      remarks: "# Bring your own set",
    });
    // dates serialized as ISO strings
    expect(info.dateFrom).toBe("2026-05-01T00:00:00.000Z");
    expect(info.dateTo).toBe("2026-05-05T00:00:00.000Z");
  });

  it("tolerates null dates", () => {
    const info = buildInfoSection(fakeTournament({ dateFrom: null, dateTo: null }));
    expect(info.dateFrom).toBeNull();
    expect(info.dateTo).toBeNull();
  });
});

describe("buildPlayersSection", () => {
  it("returns EVERY registered player ordered by starting rank, flagging deactivated pre-registrations", async () => {
    mockPlayers.mockResolvedValue([
      {
        id: "p1",
        name: "Alice",
        title: "WIM",
        ratingNational: 1900,
        ratingInternational: 2010,
        federation: "GER",
        club: "SC Berlin",
        startingRank: 1,
        active: true,
        publicRemark: "  Arrives in round 2 ",
      },
      {
        id: "p2",
        name: "Bob",
        title: null,
        ratingNational: 0,
        ratingInternational: 0,
        federation: null,
        club: null,
        startingRank: 2,
        active: false, // pre-registered, not yet arrived — stays visible
      },
    ] as never);

    const section = await buildPlayersSection("t1", "Spring Open");
    expect(section.count).toBe(1); // participant count = active
    expect(section.total).toBe(2);
    expect(section.players).toHaveLength(2);
    expect(section.players[0]).toEqual({
      id: "p1",
      startingRank: 1,
      name: "Alice",
      title: "WIM",
      ratingInternational: 2010,
      ratingNational: 1900,
      federation: "GER",
      club: "SC Berlin",
      active: true,
      publicRemark: "Arrives in round 2",
    });
    expect(section.players[1]).toMatchObject({ id: "p2", active: false, publicRemark: null });
    // ALL players (no active filter), ordered by startingRank
    expect(mockPlayers).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tournamentId: "t1" },
        orderBy: { startingRank: "asc" },
      }),
    );
  });
});

describe("buildScheduleSection", () => {
  it("merges round status with scheduled date/time and fills gaps up to total rounds", async () => {
    mockRounds.mockResolvedValue([
      { roundNumber: 1, status: "COMPLETED" },
      { roundNumber: 2, status: "PAIRED" },
    ] as never);
    mockSchedules.mockResolvedValue([
      { roundNumber: 1, dateTime: new Date("2026-05-01T15:00:00.000Z") },
      { roundNumber: 3, dateTime: new Date("2026-05-03T15:00:00.000Z") },
    ] as never);

    const section = await buildScheduleSection("t1", 3, "Spring Open");
    expect(section.rounds).toEqual([
      { roundNumber: 1, status: "COMPLETED", dateTime: "2026-05-01T15:00:00.000Z" },
      { roundNumber: 2, status: "PAIRED", dateTime: null },
      { roundNumber: 3, status: "PENDING", dateTime: "2026-05-03T15:00:00.000Z" },
    ]);
  });
});

describe("buildPlayerSection", () => {
  it("delegates to the DWZ history loader", async () => {
    mockDwz.mockResolvedValue({ player: { id: "p1" } } as never);
    const result = await buildPlayerSection("t1", "p1");
    // Public: held captain results are left out (team leagues, Phase 6 item 7).
    expect(mockDwz).toHaveBeenCalledWith("t1", "p1", { publicView: true });
    expect(result).toEqual({ player: { id: "p1" } });
  });

  it("returns null when the player is not found", async () => {
    mockDwz.mockResolvedValue(null);
    expect(await buildPlayerSection("t1", "missing")).toBeNull();
  });
});

describe("buildTournamentBundle", () => {
  it("always includes info, players, schedule, standings and pairings", async () => {
    const bundle = await buildTournamentBundle(fakeTournament());
    expect(bundle.info).toBeDefined();
    expect(bundle.players).toBeDefined();
    expect(bundle.schedule).toBeDefined();
    expect(bundle.standings).toBeDefined();
    expect(bundle.pairings).toBeDefined();
  });

  it.each(ALL_TYPES)("includes bracket XOR crosstable per type: %s", async (type) => {
    const bundle = await buildTournamentBundle(fakeTournament({ type }));
    if (KO_TYPES.has(type)) {
      expect(bundle.bracket).toBeDefined();
      expect(bundle.crosstable).toBeUndefined();
      expect(mockBracket).toHaveBeenCalledWith("t1");
      expect(mockCrosstable).not.toHaveBeenCalled();
    } else {
      expect(bundle.crosstable).toBeDefined();
      expect(bundle.bracket).toBeUndefined();
      expect(mockCrosstable).toHaveBeenCalledWith("t1");
      expect(mockBracket).not.toHaveBeenCalled();
    }
  });

  // Phase 3 (docs/plans/arbiter-flexibility.md): a conversion to knockout mid-event
  // (or any Swiss → KO pipeline) keeps `type` = stage 0's system. The bundle carries
  // the score stage's crosstable AND the knockout stage's bracket, as the public
  // pages show both.
  it.each(ALL_TYPES.filter((type) => !KO_TYPES.has(type)))(
    "a %s with a knockout stage carries crosstable and bracket",
    async (type) => {
      vi.mocked(db.stage.count).mockResolvedValue(1 as never);
      const bundle = await buildTournamentBundle(fakeTournament({ type }));
      expect(bundle.crosstable).toBeDefined();
      expect(bundle.bracket).toBeDefined();
      expect(mockCrosstable).toHaveBeenCalledWith("t1");
      expect(mockBracket).toHaveBeenCalledWith("t1");
    },
  );
});
