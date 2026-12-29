import { describe, it, expect, vi, beforeEach } from "vitest";
import { calculateStandings } from "../calculator";
import { db } from "@/lib/db";
import type { GameResult, SortingDisplay } from "@/generated/prisma/client";

/**
 * Direct coverage for calculateStandings orchestration (calculator.ts) —
 * previously only exercised indirectly via the DIRECT_ENCOUNTER grouping
 * suite. Mock pattern mirrors direct-encounter-grouping.test.ts.
 */

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    player: { findMany: vi.fn() },
    round: { findMany: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
  },
}));

const mockedDb = vi.mocked(db, { partial: true, deep: true });

interface PlayerOverrides {
  active?: boolean;
  ratingNational?: number;
  ratingInternational?: number;
  rankCorrection?: number | null;
  pointsAdd?: number | null;
}

function makePlayer(id: string, startingRank: number, o: PlayerOverrides = {}) {
  return {
    id,
    name: `Player ${startingRank}`,
    active: o.active ?? true,
    ratingNational: o.ratingNational ?? 2100 - startingRank * 50,
    ratingInternational: o.ratingInternational ?? 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank,
    rankCorrection: o.rankCorrection ?? null,
    pointsAdd: o.pointsAdd ?? null,
    dwzIndex: null,
    kFactor: null,
    birthDate: null,
  };
}

function pairing(
  whitePlayerId: string,
  blackPlayerId: string | null,
  result: GameResult,
) {
  return { whitePlayerId, blackPlayerId, result };
}

interface SetupOptions {
  players?: ReturnType<typeof makePlayer>[];
  rounds?: { roundNumber: number; pairings: ReturnType<typeof pairing>[] }[];
  tiebreakConfigs?: { tiebreakType: string; priority: number }[];
  sortingDisplay?: SortingDisplay;
  unratedHandling?: "ESTIMATE_REQUIRED" | "SORT_TO_END" | "BLANKET_DEFAULT";
  unratedDefaultRating?: number | null;
}

function setupDb(opts: SetupOptions = {}) {
  mockedDb.tournament.findUnique.mockResolvedValue({
    pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
    sortingDisplay: opts.sortingDisplay ?? "NATIONAL_RATING",
    pointsForBye: 1,
    dateFrom: new Date("2026-01-01"),
    unratedHandling: opts.unratedHandling ?? "ESTIMATE_REQUIRED",
    unratedDefaultRating: opts.unratedDefaultRating ?? null,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
  mockedDb.player.findMany.mockResolvedValue(
    (opts.players ??
      [makePlayer("p1", 1), makePlayer("p2", 2)]) as unknown as never[],
  );
  mockedDb.round.findMany.mockResolvedValue(
    (opts.rounds ?? []).map((r) => ({
      ...r,
      status: "COMPLETED",
    })) as unknown as never[],
  );
  mockedDb.tiebreakConfig.findMany.mockResolvedValue(
    (opts.tiebreakConfigs ?? []).map((c, i) => ({
      id: `tb${i}`,
      tournamentId: "t1",
      tiebreakType: c.tiebreakType,
      priority: c.priority,
      parameters: {},
    })) as unknown as never[],
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("calculateStandings — guards and basic shape", () => {
  it("throws 'Tournament not found' when the tournament does not exist", async () => {
    mockedDb.tournament.findUnique.mockResolvedValue(null);
    await expect(calculateStandings("missing")).rejects.toThrow(
      "Tournament not found",
    );
  });

  it("returns empty rows and columns for an empty tournament", async () => {
    setupDb({ players: [], rounds: [], tiebreakConfigs: [] });
    const result = await calculateStandings("t1");
    expect(result.rows).toEqual([]);
    expect(result.tiebreakColumns).toEqual([]);
    expect(result.droppedTiebreaks).toBeUndefined();
  });

  it("includes pointsAdd in the initial score", async () => {
    setupDb({
      players: [makePlayer("p1", 1, { pointsAdd: 1.5 }), makePlayer("p2", 2)],
      rounds: [
        { roundNumber: 1, pairings: [pairing("p1", "p2", "WHITE_WIN")] },
      ],
    });
    const result = await calculateStandings("t1");
    const p1 = result.rows.find((r) => r.playerId === "p1")!;
    expect(p1.score).toBe(2.5); // 1.5 carried over + 1 win
    expect(result.rows[0].playerId).toBe("p1");
  });

  it("marks inactive players with withdrawn: true and leaves active rows unflagged", async () => {
    setupDb({
      players: [makePlayer("p1", 1), makePlayer("p2", 2, { active: false })],
      rounds: [{ roundNumber: 1, pairings: [pairing("p1", "p2", "DRAW")] }],
    });
    const result = await calculateStandings("t1");
    const p1 = result.rows.find((r) => r.playerId === "p1")!;
    const p2 = result.rows.find((r) => r.playerId === "p2")!;
    expect(p1.withdrawn).toBeUndefined();
    expect(p2.withdrawn).toBe(true);
  });

  it("passes upToRound as a lte filter on roundNumber", async () => {
    setupDb();
    await calculateStandings("t1", 3);
    expect(mockedDb.round.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ roundNumber: { lte: 3 } }),
      }),
    );
  });

  it("omits the roundNumber filter when upToRound is not given", async () => {
    setupDb();
    await calculateStandings("t1");
    const arg = mockedDb.round.findMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(arg.where).not.toHaveProperty("roundNumber");
  });
});

describe("calculateStandings — tiebreak columns", () => {
  it("emits configured columns with their abbreviations", async () => {
    setupDb({
      tiebreakConfigs: [
        { tiebreakType: "BUCHHOLZ", priority: 1 },
        { tiebreakType: "SONNEBORN_BERGER", priority: 2 },
      ],
    });
    const result = await calculateStandings("t1");
    expect(result.tiebreakColumns).toEqual([
      { type: "BUCHHOLZ", abbreviation: "Buc" },
      { type: "SONNEBORN_BERGER", abbreviation: "SB" },
    ]);
  });

  it("silently skips tiebreak types with no registered function (team types)", async () => {
    setupDb({
      tiebreakConfigs: [
        { tiebreakType: "TEAM_MATCH_POINTS", priority: 1 },
        { tiebreakType: "BUCHHOLZ", priority: 2 },
      ],
    });
    const result = await calculateStandings("t1");
    expect(result.tiebreakColumns.map((c) => c.type)).toEqual(["BUCHHOLZ"]);
    for (const row of result.rows) {
      expect(row.tiebreaks.map((t) => t.type)).toEqual(["BUCHHOLZ"]);
    }
  });

  it("MANUALLY_INPUT orders tied players by rankCorrection", async () => {
    setupDb({
      players: [
        makePlayer("p1", 1, { rankCorrection: null }),
        makePlayer("p2", 2, { rankCorrection: 5 }),
      ],
      rounds: [{ roundNumber: 1, pairings: [pairing("p1", "p2", "DRAW")] }],
      tiebreakConfigs: [{ tiebreakType: "MANUALLY_INPUT", priority: 1 }],
    });
    const result = await calculateStandings("t1");
    // Tied 0.5–0.5; p2's manual correction (5 > 0) lifts it above p1
    // despite the seed fallback preferring p1.
    expect(result.rows.map((r) => r.playerId)).toEqual(["p2", "p1"]);
    expect(result.rows[0].rank).toBe(1);
    expect(result.rows[1].rank).toBe(2);
  });
});

describe("calculateStandings — unrated-player drop (FIDE C.07 Art. 10)", () => {
  const configs = [
    { tiebreakType: "BUCHHOLZ", priority: 1 },
    { tiebreakType: "PERFORMANCE", priority: 2 },
    { tiebreakType: "RATING_SUM_OPPONENTS", priority: 3 },
  ];

  it("drops rating-based columns when a player's rating is exactly 0 (boundary)", async () => {
    setupDb({
      players: [
        makePlayer("p1", 1),
        makePlayer("p2", 2, { ratingNational: 0 }), // unrated: exactly 0
      ],
      rounds: [{ roundNumber: 1, pairings: [pairing("p1", "p2", "DRAW")] }],
      tiebreakConfigs: configs,
      unratedHandling: "ESTIMATE_REQUIRED",
    });
    const result = await calculateStandings("t1");
    expect(result.droppedTiebreaks).toEqual([
      "PERFORMANCE",
      "RATING_SUM_OPPONENTS",
    ]);
    expect(result.tiebreakColumns.map((c) => c.type)).toEqual(["BUCHHOLZ"]);
    for (const row of result.rows) {
      expect(row.tiebreaks.map((t) => t.type)).toEqual(["BUCHHOLZ"]);
    }
  });

  it("keeps rating-based columns under BLANKET_DEFAULT with substitution", async () => {
    setupDb({
      players: [
        makePlayer("p1", 1, { ratingNational: 1800 }),
        makePlayer("p2", 2, { ratingNational: 0 }),
      ],
      rounds: [{ roundNumber: 1, pairings: [pairing("p1", "p2", "DRAW")] }],
      tiebreakConfigs: configs,
      unratedHandling: "BLANKET_DEFAULT",
      unratedDefaultRating: 800,
    });
    const result = await calculateStandings("t1");
    expect(result.droppedTiebreaks).toBeUndefined();
    expect(result.tiebreakColumns.map((c) => c.type)).toEqual([
      "BUCHHOLZ",
      "PERFORMANCE",
      "RATING_SUM_OPPONENTS",
    ]);
    const p1 = result.rows.find((r) => r.playerId === "p1")!;
    // p1 drew the unrated player: substituted 800 → TPR 800, sum 800.
    expect(p1.tiebreaks.find((t) => t.type === "PERFORMANCE")!.value).toBe(800);
    expect(
      p1.tiebreaks.find((t) => t.type === "RATING_SUM_OPPONENTS")!.value,
    ).toBe(800);
  });

  it("keeps rating-based columns when every player is rated", async () => {
    setupDb({
      players: [makePlayer("p1", 1), makePlayer("p2", 2)],
      rounds: [{ roundNumber: 1, pairings: [pairing("p1", "p2", "DRAW")] }],
      tiebreakConfigs: configs,
      unratedHandling: "ESTIMATE_REQUIRED",
    });
    const result = await calculateStandings("t1");
    expect(result.droppedTiebreaks).toBeUndefined();
    expect(result.tiebreakColumns).toHaveLength(3);
  });
});

describe("calculateStandings — ratingPreviewOrder (eloLeadingDisplay)", () => {
  const cases: Array<[SortingDisplay, "ELO_FIRST" | "DWZ_FIRST"]> = [
    ["INTERNATIONAL_RATING", "ELO_FIRST"],
    ["INTERNATIONAL_RATING_ONLY", "ELO_FIRST"],
    ["INT_THEN_NAT_RATING", "ELO_FIRST"],
    ["NATIONAL_RATING", "DWZ_FIRST"],
    ["NATIONAL_RATING_ONLY", "DWZ_FIRST"],
    ["NAT_THEN_INT_RATING", "DWZ_FIRST"],
    ["RATING_MAX", "DWZ_FIRST"],
  ];

  for (const [display, expected] of cases) {
    it(`${display} → ${expected}`, async () => {
      setupDb({
        sortingDisplay: display,
        players: [
          makePlayer("p1", 1, { ratingNational: 2000, ratingInternational: 2000 }),
        ],
      });
      const result = await calculateStandings("t1");
      expect(result.ratingPreviewOrder).toBe(expected);
    });
  }
});
