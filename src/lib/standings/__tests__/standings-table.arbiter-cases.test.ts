import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The standings table an arbiter reads, end to end through the shared loaders
 * (`loadClassicStandings` / `loadScoreStandings`) and the REAL calculators,
 * against an in-memory Prisma double that applies the `where` filters the
 * calculators send (status, `roundNumber.lte`, `stageId`, `id in`). Every
 * expected number below is worked out by hand from the scoring rules (1 / ½ /
 * 0, 2-1-0 / 3-1-0 match points, byes, forfeits) and the shared-rank rule
 * ("tied players share the same rank", calculator step 8).
 */

type Result =
  | "WHITE_WIN"
  | "BLACK_WIN"
  | "DRAW"
  | "WHITE_WIN_FORFEIT"
  | "BLACK_WIN_FORFEIT"
  | "DOUBLE_FORFEIT"
  | "DRAW_FORFEIT"
  | "BYE"
  | "HALF_POINT_BYE"
  | "ZERO_POINT_BYE"
  | "NOT_PLAYED";

interface FakePlayer {
  id: string;
  name: string;
  active: boolean;
  ratingNational: number;
  ratingInternational: number;
  ratingNationalAtStart: number | null;
  ratingInternationalAtStart: number | null;
  startingRank: number;
  rankCorrection: number | null;
  pointsAdd: number | null;
  dwzIndex: number | null;
  kFactor: number | null;
  birthDate: Date | null;
  group: string | null;
}

interface FakeBoard {
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: Result;
  whiteIsHome: boolean | null;
}

interface FakeTeamPairing {
  homeTeamId: string;
  awayTeamId: string | null;
  homeScore: number;
  awayScore: number;
  koBracketSlot?: number | null;
  koMatchNumber?: number | null;
  boardPairings: FakeBoard[];
}

interface FakeRound {
  roundNumber: number;
  status: "PENDING" | "PAIRED" | "IN_PROGRESS" | "COMPLETED";
  stageId: string | null;
  pairingSystem: string | null;
  wamPhase: string | null;
  stage: { pairingSystem: string } | null;
  koBracketType: string | null;
  koRoundIndex: number | null;
  koTiebreakStage: string | null;
  koParentRoundNumber: number | null;
  koManualResolutions: unknown;
  pairings: { whitePlayerId: string; blackPlayerId: string | null; result: Result; koBracketSlot?: number | null; koMatchNumber?: number | null }[];
  teamPairings: FakeTeamPairing[];
}

interface FakeTeam {
  id: string;
  name: string;
  shortName: string | null;
  startingRank: number;
  active: boolean;
  members: { boardNumber: number; player: { ratingNational: number; ratingInternational: number; ratingNationalAtStart: number | null; ratingInternationalAtStart: number | null } }[];
}

const store: {
  tournament: Record<string, unknown> | null;
  players: FakePlayer[];
  teams: FakeTeam[];
  rounds: FakeRound[];
  tiebreaks: string[];
} = { tournament: null, players: [], teams: [], rounds: [], tiebreaks: [] };

function idFilter<T extends { id: string }>(rows: T[], where: { id?: { in: string[] } } | undefined): T[] {
  return where?.id?.in ? rows.filter((r) => where.id!.in.includes(r.id)) : rows;
}

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn(async () => store.tournament) },
    player: { findMany: vi.fn(async (args: { where?: { id?: { in: string[] } } }) => idFilter(store.players, args?.where)) },
    team: { findMany: vi.fn(async (args: { where?: { id?: { in: string[] } } }) => idFilter(store.teams, args?.where)) },
    tiebreakConfig: {
      findMany: vi.fn(async () =>
        store.tiebreaks.map((tiebreakType, i) => ({ id: `tb${i}`, tiebreakType, priority: i + 1, parameters: {} })),
      ),
    },
    round: {
      findMany: vi.fn(
        async (args: { where: { status?: string; roundNumber?: { lte: number }; stageId?: string } }) =>
          store.rounds
            .filter((r) => {
              const w = args.where;
              if (w.status !== undefined && r.status !== w.status) return false;
              if (w.roundNumber?.lte !== undefined && r.roundNumber > w.roundNumber.lte) return false;
              if (w.stageId !== undefined && r.stageId !== w.stageId) return false;
              return true;
            })
            .sort((a, b) => a.roundNumber - b.roundNumber)
            .map((r) => ({
              ...r,
              _count: { pairings: r.pairings.length, teamPairings: r.teamPairings.length },
            })),
      ),
    },
  },
}));

import { loadClassicStandings } from "../classic-standings";
import { loadScoreStandings } from "../score-standings";
import type { StandingsResult } from "@/lib/tiebreak/types";
import type { TeamStandingsResult } from "@/lib/tiebreak/team-types";

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

function tournament(over: Record<string, unknown> = {}) {
  store.tournament = {
    type: "SWISS",
    rrMode: null,
    status: "IN_PROGRESS",
    pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    matchPointsForBye: 2,
    boardCount: 4,
    dateFrom: new Date("2026-06-01"),
    unratedHandling: "ESTIMATE_REQUIRED",
    unratedDefaultRating: null,
    koTotalRounds: null,
    koBracketFormat: "SINGLE_ELIMINATION",
    koGrandFinalMode: null,
    ...over,
  };
}

function players(n: number, over: Partial<FakePlayer>[] = []): FakePlayer[] {
  store.players = Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Spieler ${i + 1}`,
    active: true,
    ratingNational: 2000 - i * 100,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank: i + 1,
    rankCorrection: null,
    pointsAdd: null,
    dwzIndex: null,
    kFactor: null,
    birthDate: null,
    group: null,
    ...(over[i] ?? {}),
  }));
  return store.players;
}

function round(
  roundNumber: number,
  pairings: [string, string | null, Result][],
  over: Partial<FakeRound> = {},
): FakeRound {
  return {
    roundNumber,
    status: "COMPLETED",
    stageId: null,
    pairingSystem: null,
    wamPhase: null,
    stage: null,
    koBracketType: null,
    koRoundIndex: null,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    koManualResolutions: null,
    pairings: pairings.map(([whitePlayerId, blackPlayerId, result]) => ({ whitePlayerId, blackPlayerId, result })),
    teamPairings: [],
    ...over,
  };
}

function teams(n: number, over: Partial<FakeTeam>[] = []): FakeTeam[] {
  store.teams = Array.from({ length: n }, (_, i) => ({
    id: `T${i + 1}`,
    name: `Team ${String.fromCharCode(65 + i)}`,
    shortName: null,
    startingRank: i + 1,
    active: true,
    members: [1, 2, 3, 4].map((boardNumber) => ({
      boardNumber,
      player: { ratingNational: 2000 - i * 100, ratingInternational: 0, ratingNationalAtStart: null, ratingInternationalAtStart: null },
    })),
    ...(over[i] ?? {}),
  }));
  return store.teams;
}

/** A team match whose board results add up to home:away. */
function match(home: string, away: string | null, homeScore: number, awayScore: number): FakeTeamPairing {
  return { homeTeamId: home, awayTeamId: away, homeScore, awayScore, boardPairings: [] };
}

function teamRound(roundNumber: number, matches: FakeTeamPairing[], over: Partial<FakeRound> = {}): FakeRound {
  return { ...round(roundNumber, []), teamPairings: matches, ...over };
}

async function individual(type = "SWISS", roundNo?: number): Promise<StandingsResult> {
  const out = await loadClassicStandings("t1", type, roundNo === undefined ? {} : { round: roundNo });
  if (out.category !== "individual") throw new Error(`expected individual, got ${out.category}`);
  return out.standings;
}

async function team(type = "SWISS_TEAM", roundNo?: number): Promise<TeamStandingsResult> {
  const out = await loadClassicStandings("t1", type, roundNo === undefined ? {} : { round: roundNo });
  if (out.category !== "team") throw new Error(`expected team, got ${out.category}`);
  return out.standings;
}

const table = (s: StandingsResult) => s.rows.map((r) => [r.playerId, r.score, r.rank]);
const teamTable = (s: TeamStandingsResult) => s.rows.map((r) => [r.teamId, r.matchPoints, r.gamePoints, r.rank]);

beforeEach(() => {
  store.tournament = null;
  store.players = [];
  store.teams = [];
  store.rounds = [];
  store.tiebreaks = [];
  tournament();
});

// ---------------------------------------------------------------------------
// Individual: SWISS and ROUND_ROBIN
// ---------------------------------------------------------------------------

describe.each(["SWISS", "ROUND_ROBIN"])("%s — individual standings the arbiter reads", (type) => {
  beforeEach(() => tournament({ type }));

  it("before round 1: everybody on 0, sharing rank 1, listed by starting rank", async () => {
    players(5);
    const s = await individual(type);
    expect(table(s)).toEqual([
      ["p1", 0, 1],
      ["p2", 0, 1],
      ["p3", 0, 1],
      ["p4", 0, 1],
      ["p5", 0, 1],
    ]);
  });

  it("an empty roster: an empty table, no tiebreak column dropped", async () => {
    players(0);
    store.tiebreaks = ["BUCHHOLZ"];
    const s = await individual(type);
    expect(s.rows).toEqual([]);
    expect(s.tiebreakColumns.map((c) => c.type)).toEqual(["BUCHHOLZ"]);
    expect(s.droppedTiebreaks).toBeUndefined();
  });

  it("a single player: rank 1 alone", async () => {
    players(1);
    expect(table(await individual(type))).toEqual([["p1", 0, 1]]);
  });

  it("one decisive round of 4: winners share rank 1, losers rank 3", async () => {
    players(4);
    store.rounds = [round(1, [["p1", "p3", "WHITE_WIN"], ["p4", "p2", "BLACK_WIN"]])];
    expect(table(await individual(type))).toEqual([
      ["p1", 1, 1],
      ["p2", 1, 1],
      ["p3", 0, 3],
      ["p4", 0, 3],
    ]);
  });

  it("a round still IN_PROGRESS (results half entered) is not counted", async () => {
    players(4);
    store.rounds = [
      round(1, [["p1", "p3", "WHITE_WIN"], ["p4", "p2", "BLACK_WIN"]]),
      round(2, [["p2", "p1", "WHITE_WIN"], ["p3", "p4", "NOT_PLAYED"]], { status: "IN_PROGRESS" }),
    ];
    const s = await individual(type);
    expect(s.rows.find((r) => r.playerId === "p2")?.score).toBe(1);
    expect(s.rows.find((r) => r.playerId === "p1")?.score).toBe(1);
  });

  it("a PAIRED round without results is not counted either", async () => {
    players(2);
    store.rounds = [round(1, [["p1", "p2", "DRAW"]]), round(2, [["p2", "p1", "NOT_PLAYED"]], { status: "PAIRED" })];
    expect(table(await individual(type))).toEqual([
      ["p1", 0.5, 1],
      ["p2", 0.5, 1],
    ]);
  });

  it("'after round 1' ignores the later completed round", async () => {
    players(4);
    store.rounds = [
      round(1, [["p1", "p3", "WHITE_WIN"], ["p4", "p2", "BLACK_WIN"]]),
      round(2, [["p2", "p1", "WHITE_WIN"], ["p3", "p4", "DRAW"]]),
    ];
    const after1 = await individual(type, 1);
    expect(after1.rows.find((r) => r.playerId === "p1")?.score).toBe(1);
    const full = await individual(type);
    expect(table(full)).toEqual([
      ["p2", 2, 1],
      ["p1", 1, 2],
      ["p3", 0.5, 3],
      ["p4", 0.5, 3],
    ]);
  });

  it("'after round 0' is the table before round 1", async () => {
    players(2);
    store.rounds = [round(1, [["p1", "p2", "WHITE_WIN"]])];
    expect(table(await individual(type, 0))).toEqual([
      ["p1", 0, 1],
      ["p2", 0, 1],
    ]);
  });

  it("'after round 9' of a 2-round event is the full table", async () => {
    players(2);
    store.rounds = [round(1, [["p1", "p2", "WHITE_WIN"]]), round(2, [["p2", "p1", "DRAW"]])];
    expect(table(await individual(type, 9))).toEqual([
      ["p1", 1.5, 1],
      ["p2", 0.5, 2],
    ]);
  });

  it("Buchholz splits a tie on points (p1 met the stronger field)", async () => {
    // R1 p1-p2 1-0, p3-p4 1-0; R2 p1-p3 ½-½, p2-p4 1-0 →
    // p1 1.5 (BH: p2 1 + p3 1.5 = 2.5), p3 1.5 (BH: p4 0 + p1 1.5 = 1.5),
    // p2 1 (BH: p1 1.5 + p4 0), p4 0 (BH: p3 1.5 + p2 1).
    players(4);
    store.tiebreaks = ["BUCHHOLZ"];
    store.rounds = [
      round(1, [["p1", "p2", "WHITE_WIN"], ["p3", "p4", "WHITE_WIN"]]),
      round(2, [["p1", "p3", "DRAW"], ["p2", "p4", "WHITE_WIN"]]),
    ];
    const s = await individual(type);
    expect(s.rows.map((r) => [r.playerId, r.score, r.tiebreaks[0].value, r.rank])).toEqual([
      ["p1", 1.5, 2.5, 1],
      ["p3", 1.5, 1.5, 2],
      ["p2", 1, 1.5, 3],
      ["p4", 0, 2.5, 4],
    ]);
    expect(s.tiebreakColumns).toEqual([{ type: "BUCHHOLZ", abbreviation: expect.any(String) }]);
  });

  it("the same games without a tiebreak: p1 and p3 share rank 1", async () => {
    players(4);
    store.rounds = [
      round(1, [["p1", "p2", "WHITE_WIN"], ["p3", "p4", "WHITE_WIN"]]),
      round(2, [["p1", "p3", "DRAW"], ["p2", "p4", "WHITE_WIN"]]),
    ];
    expect(table(await individual(type)).map((r) => r[2])).toEqual([1, 1, 3, 4]);
  });

  it("all draws: everybody shares rank 1 on the same score", async () => {
    players(4);
    store.rounds = [
      round(1, [["p1", "p2", "DRAW"], ["p3", "p4", "DRAW"]]),
      round(2, [["p1", "p3", "DRAW"], ["p2", "p4", "DRAW"]]),
      round(3, [["p1", "p4", "DRAW"], ["p2", "p3", "DRAW"]]),
    ];
    const s = await individual(type);
    expect(s.rows.every((r) => r.score === 1.5 && r.rank === 1)).toBe(true);
    expect(s.rows.map((r) => r.playerId)).toEqual(["p1", "p2", "p3", "p4"]);
  });

  it("a three-way tie in the middle: ranks 1, 2, 2, 2, 5", async () => {
    players(5);
    // p1 3, p2/p3/p4 1 each, p5 0 — built from single games and byes.
    store.rounds = [
      round(1, [["p1", "p2", "WHITE_WIN"], ["p3", "p4", "WHITE_WIN"], ["p5", null, "ZERO_POINT_BYE"]]),
      round(2, [["p1", "p3", "WHITE_WIN"], ["p4", "p5", "WHITE_WIN"], ["p2", null, "BYE"]]),
      round(3, [["p1", "p5", "WHITE_WIN"], ["p2", "p4", "NOT_PLAYED"], ["p3", null, "ZERO_POINT_BYE"]]),
    ];
    expect(table(await individual(type))).toEqual([
      ["p1", 3, 1],
      ["p2", 1, 2],
      ["p3", 1, 2],
      ["p4", 1, 2],
      ["p5", 0, 5],
    ]);
  });

  describe("byes and forfeits", () => {
    it.each([
      ["BYE", 1],
      ["HALF_POINT_BYE", 0.5],
      ["ZERO_POINT_BYE", 0],
    ] as const)("a %s scores %s", async (result, points) => {
      players(1);
      store.rounds = [round(1, [["p1", null, result]])];
      expect((await individual(type)).rows[0].score).toBe(points);
    });

    it.each([
      ["WHITE_WIN_FORFEIT", 1, 0],
      ["BLACK_WIN_FORFEIT", 0, 1],
      ["DOUBLE_FORFEIT", 0, 0],
      ["DRAW_FORFEIT", 0.5, 0.5],
      ["NOT_PLAYED", 0, 0],
    ] as const)("%s → white %s, black %s", async (result, white, black) => {
      players(2);
      store.rounds = [round(1, [["p1", "p2", result]])];
      const s = await individual(type);
      expect(s.rows.find((r) => r.playerId === "p1")?.score).toBe(white);
      expect(s.rows.find((r) => r.playerId === "p2")?.score).toBe(black);
    });

    it("a double forfeit leaves both on 0 and sharing the bottom rank", async () => {
      players(4);
      store.rounds = [round(1, [["p1", "p2", "WHITE_WIN"], ["p3", "p4", "DOUBLE_FORFEIT"]])];
      expect(table(await individual(type))).toEqual([
        ["p1", 1, 1],
        ["p2", 0, 2],
        ["p3", 0, 2],
        ["p4", 0, 2],
      ]);
    });
  });

  describe("scoring systems", () => {
    it.each([
      ["MATCH_POINTS_2_1_0", 2, 1, 0],
      ["GAME_POINTS_3_1_0", 3, 1, 0],
      ["GAME_POINTS_1_HALF_0", 1, 0.5, 0],
    ] as const)("%s: win %s, draw %s, loss %s", async (system, win, draw, loss) => {
      tournament({ type, pairingsAccordingTo: system });
      players(4);
      store.rounds = [round(1, [["p1", "p2", "WHITE_WIN"], ["p3", "p4", "DRAW"]])];
      const s = await individual(type);
      const score = (id: string) => s.rows.find((r) => r.playerId === id)?.score;
      expect([score("p1"), score("p3"), score("p4"), score("p2")]).toEqual([win, draw, draw, loss]);
    });

    it("3-1-0: two draws (2) rank behind one win and one loss (3)", async () => {
      tournament({ type, pairingsAccordingTo: "GAME_POINTS_3_1_0" });
      players(4);
      store.rounds = [
        round(1, [["p1", "p2", "WHITE_WIN"], ["p3", "p4", "DRAW"]]),
        round(2, [["p1", "p3", "BLACK_WIN"], ["p2", "p4", "DRAW"]]),
      ];
      // p1 W L = 3, p3 D W = 4, p4 D D = 2, p2 L D = 1.
      expect(table(await individual(type))).toEqual([
        ["p3", 4, 1],
        ["p1", 3, 2],
        ["p4", 2, 3],
        ["p2", 1, 4],
      ]);
    });
  });

  it("a manual points adjustment (pointsAdd) counts before any round", async () => {
    players(3, [{}, { pointsAdd: 1.5 }]);
    expect(table(await individual(type))).toEqual([
      ["p2", 1.5, 1],
      ["p1", 0, 2],
      ["p3", 0, 2],
    ]);
  });

  it("a negative adjustment (penalty) can push a player below 0", async () => {
    players(2, [{ pointsAdd: -1 }]);
    store.rounds = [round(1, [["p1", "p2", "WHITE_WIN"]])];
    expect(table(await individual(type))).toEqual([
      ["p1", 0, 1],
      ["p2", 0, 1],
    ]);
  });

  describe("withdrawn players stay in the table, marked", () => {
    it("withdrawn after round 1: keeps the win, marked withdrawn, ranked by points", async () => {
      players(4, [{}, {}, { active: false }]);
      store.rounds = [
        round(1, [["p3", "p1", "WHITE_WIN"], ["p2", "p4", "DRAW"]]),
        round(2, [["p1", "p2", "WHITE_WIN"], ["p4", null, "BYE"]]),
      ];
      const s = await individual(type);
      expect(table(s)).toEqual([
        ["p4", 1.5, 1],
        ["p1", 1, 2],
        ["p3", 1, 2],
        ["p2", 0.5, 4],
      ]);
      expect(s.rows.filter((r) => r.withdrawn).map((r) => r.playerId)).toEqual(["p3"]);
      expect(s.rows.find((r) => r.playerId === "p1")).not.toHaveProperty("withdrawn");
    });

    it("everybody withdrawn: all rows marked, the table still ranks them", async () => {
      players(2, [{ active: false }, { active: false }]);
      store.rounds = [round(1, [["p1", "p2", "WHITE_WIN"]])];
      const s = await individual(type);
      expect(table(s)).toEqual([
        ["p1", 1, 1],
        ["p2", 0, 2],
      ]);
      expect(s.rows.every((r) => r.withdrawn === true)).toBe(true);
    });
  });

  it("an unrated player in the field drops a rating-based tiebreak and says so", async () => {
    players(2, [{}, { ratingNational: 0 }]);
    store.tiebreaks = ["RATING_AVG_OPPONENTS", "BUCHHOLZ"];
    store.rounds = [round(1, [["p1", "p2", "DRAW"]])];
    const s = await individual(type);
    expect(s.droppedTiebreaks).toEqual(["RATING_AVG_OPPONENTS"]);
    expect(s.tiebreakColumns.map((c) => c.type)).toEqual(["BUCHHOLZ"]);
  });

  it("names with umlauts, RTL text and 200 characters come through unchanged", async () => {
    const long = "Ä".repeat(200);
    players(3, [{ name: "Jürgen Öztürk-Weiß" }, { name: "مُحَمَّد" }, { name: long }]);
    const s = await individual(type);
    expect(s.rows.map((r) => r.name)).toEqual(["Jürgen Öztürk-Weiß", "مُحَمَّد", long]);
  });
});

// ---------------------------------------------------------------------------
// Invariants over seeded random tournaments
// ---------------------------------------------------------------------------

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("invariants of the individual table (seeded random events)", () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])("seed %i: points sum, ranks 1..n, order, shared ranks", async (seed) => {
    const rnd = mulberry32(seed);
    const n = 3 + Math.floor(rnd() * 12);
    players(n);
    store.tiebreaks = seed % 2 ? ["BUCHHOLZ", "SONNEBORN_BERGER"] : [];
    const results: Result[] = ["WHITE_WIN", "BLACK_WIN", "DRAW"];
    const roundCount = 1 + Math.floor(rnd() * 5);
    let expectedTotal = 0;
    store.rounds = Array.from({ length: roundCount }, (_, r) => {
      const ids = store.players.map((p) => p.id).sort(() => rnd() - 0.5);
      const pairings: [string, string | null, Result][] = [];
      for (let i = 0; i + 1 < ids.length; i += 2) {
        pairings.push([ids[i], ids[i + 1], results[Math.floor(rnd() * 3)]]);
        expectedTotal += 1;
      }
      if (ids.length % 2) {
        pairings.push([ids[ids.length - 1], null, "BYE"]);
        expectedTotal += 1;
      }
      return round(r + 1, pairings);
    });

    const s = await individual("SWISS");
    // Every player listed exactly once.
    expect(s.rows).toHaveLength(n);
    expect(new Set(s.rows.map((r) => r.playerId)).size).toBe(n);
    // Points: one per game, one per full bye.
    expect(s.rows.reduce((sum, r) => sum + r.score, 0)).toBeCloseTo(expectedTotal, 9);
    // Sorted by score, then the tiebreaks.
    for (let i = 1; i < s.rows.length; i++) {
      const a = s.rows[i - 1];
      const b = s.rows[i];
      expect(a.score).toBeGreaterThanOrEqual(b.score);
      const tied = a.score === b.score && a.tiebreaks.every((t, k) => t.value === b.tiebreaks[k].value);
      // Competition ranking: a tie shares the rank, otherwise rank = position.
      expect(b.rank).toBe(tied ? a.rank : i + 1);
      if (tied) expect(a.startingRank).toBeLessThan(b.startingRank);
    }
    expect(s.rows[0].rank).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Stage scope on the score table
// ---------------------------------------------------------------------------

describe("a stage's score table (loadScoreStandings with a scope)", () => {
  beforeEach(() => {
    players(6);
    store.rounds = [
      round(1, [["p1", "p2", "WHITE_WIN"], ["p3", "p4", "WHITE_WIN"], ["p5", "p6", "WHITE_WIN"]], { stageId: "sw" }),
      round(2, [["p1", "p3", "WHITE_WIN"], ["p5", "p2", "WHITE_WIN"], ["p4", "p6", "WHITE_WIN"]], { stageId: "sw" }),
      round(3, [["p1", "p5", "DRAW"]], { stageId: "fin" }),
      round(4, [["p5", "p1", "BLACK_WIN"]], { stageId: "fin", status: "IN_PROGRESS" }),
    ];
  });

  it("the final's table: its two qualifiers only, its completed round only", async () => {
    const s = await loadScoreStandings("t1", false, undefined, { stageId: "fin", entrantIds: ["p1", "p5"] });
    expect(table(s)).toEqual([
      ["p1", 0.5, 1],
      ["p5", 0.5, 1],
    ]);
  });

  it("the qualifier's table: rounds 1–2 only, the whole field", async () => {
    const s = await loadScoreStandings("t1", false, undefined, { stageId: "sw" });
    expect(table(s)).toEqual([
      ["p1", 2, 1],
      ["p5", 2, 1],
      ["p3", 1, 3],
      ["p4", 1, 3],
      ["p2", 0, 5],
      ["p6", 0, 5],
    ]);
  });

  it("an empty roster list means the whole field (no filter)", async () => {
    const s = await loadScoreStandings("t1", false, undefined, { stageId: "fin", entrantIds: [] });
    expect(s.rows).toHaveLength(6);
  });

  it("without a scope the whole tournament is folded (classic)", async () => {
    const s = await loadScoreStandings("t1", false);
    expect(s.rows.find((r) => r.playerId === "p1")?.score).toBe(2.5);
  });

  it("'after round 3' inside the final stage", async () => {
    const s = await loadScoreStandings("t1", false, 3, { stageId: "fin", entrantIds: ["p1", "p5"] });
    expect(s.rows.map((r) => r.score)).toEqual([0.5, 0.5]);
  });
});

// ---------------------------------------------------------------------------
// Teams: SWISS_TEAM and RR_TEAM
// ---------------------------------------------------------------------------

describe.each(["SWISS_TEAM", "RR_TEAM"])("%s — team standings", (type) => {
  beforeEach(() => tournament({ type, pairingsAccordingTo: "MATCH_POINTS_2_1_0", boardCount: 4 }));

  it("before round 1: all teams on 0, sharing rank 1, by starting rank", async () => {
    teams(3);
    expect(teamTable(await team(type))).toEqual([
      ["T1", 0, 0, 1],
      ["T2", 0, 0, 1],
      ["T3", 0, 0, 1],
    ]);
  });

  it("no team at all: an empty table", async () => {
    teams(0);
    expect((await team(type)).rows).toEqual([]);
  });

  it("a win 3–1 and a bye: both on 2 match points; the bye is worth 4 board points", async () => {
    teams(3);
    store.rounds = [teamRound(1, [match("T1", "T2", 3, 1), match("T3", null, 0, 0)])];
    expect(teamTable(await team(type))).toEqual([
      ["T1", 2, 3, 1],
      ["T3", 2, 4, 1],
      ["T2", 0, 1, 3],
    ]);
  });

  it("board points break the tie when configured as a tiebreak", async () => {
    teams(3);
    store.tiebreaks = ["TEAM_GAME_POINTS"];
    store.rounds = [teamRound(1, [match("T1", "T2", 3, 1), match("T3", null, 0, 0)])];
    expect(teamTable(await team(type))).toEqual([
      ["T3", 2, 4, 1],
      ["T1", 2, 3, 2],
      ["T2", 0, 1, 3],
    ]);
  });

  it("a 2–2 match is a draw: one match point each", async () => {
    teams(2);
    store.rounds = [teamRound(1, [match("T1", "T2", 2, 2)])];
    expect(teamTable(await team(type))).toEqual([
      ["T1", 1, 2, 1],
      ["T2", 1, 2, 1],
    ]);
  });

  it("a match point system of 3-1-0", async () => {
    tournament({ type, pairingsAccordingTo: "GAME_POINTS_3_1_0", boardCount: 4 });
    teams(4);
    store.rounds = [teamRound(1, [match("T1", "T2", 2.5, 1.5), match("T3", "T4", 2, 2)])];
    expect(teamTable(await team(type))).toEqual([
      ["T1", 3, 2.5, 1],
      ["T3", 1, 2, 2],
      ["T4", 1, 2, 2],
      ["T2", 0, 1.5, 4],
    ]);
  });

  it("board points as the primary score (GAME_POINTS_1_HALF_0)", async () => {
    tournament({ type, pairingsAccordingTo: "GAME_POINTS_1_HALF_0", boardCount: 4 });
    teams(2);
    store.rounds = [teamRound(1, [match("T1", "T2", 3.5, 0.5)])];
    expect(teamTable(await team(type))).toEqual([
      ["T1", 3.5, 3.5, 1],
      ["T2", 0.5, 0.5, 2],
    ]);
  });

  it("a round in progress is not counted", async () => {
    teams(2);
    store.rounds = [
      teamRound(1, [match("T1", "T2", 3, 1)]),
      teamRound(2, [match("T2", "T1", 4, 0)], { status: "IN_PROGRESS" }),
    ];
    expect(teamTable(await team(type))).toEqual([
      ["T1", 2, 3, 1],
      ["T2", 0, 1, 2],
    ]);
  });

  it("'after round 1' of two", async () => {
    teams(2);
    store.rounds = [teamRound(1, [match("T1", "T2", 3, 1)]), teamRound(2, [match("T2", "T1", 4, 0)])];
    expect(teamTable(await team(type, 1))).toEqual([
      ["T1", 2, 3, 1],
      ["T2", 0, 1, 2],
    ]);
    expect(teamTable(await team(type))).toEqual([
      ["T2", 2, 5, 1],
      ["T1", 2, 3, 1],
    ].sort((a, b) => (a[0] as string).localeCompare(b[0] as string)));
  });

  it("a withdrawn team stays listed, marked, with the match it played", async () => {
    teams(3, [{}, { active: false }]);
    store.rounds = [teamRound(1, [match("T1", "T3", 2, 2), match("T2", null, 0, 0)])];
    const s = await team(type);
    // T2's bye came before any withdrawal round of its own: it keeps it.
    expect(s.rows.find((r) => r.teamId === "T2")).toMatchObject({ withdrawn: true });
    expect(s.rows.filter((r) => r.withdrawn)).toHaveLength(1);
    if (type === "SWISS_TEAM") {
      // Swiss: paired one round at a time, every row counts (tiebreak/CLAUDE.md).
      expect(teamTable(s)).toEqual([
        ["T2", 2, 4, 1],
        ["T1", 1, 2, 2],
        ["T3", 1, 2, 2],
      ]);
    }
  });

  it("the average rating only counts the boards in play (board count 2 of 4 members)", async () => {
    tournament({ type, pairingsAccordingTo: "MATCH_POINTS_2_1_0", boardCount: 2 });
    teams(1, [
      {
        members: [2400, 2200, 1000, 1000].map((r, i) => ({
          boardNumber: i + 1,
          player: { ratingNational: r, ratingInternational: 0, ratingNationalAtStart: null, ratingInternationalAtStart: null },
        })),
      },
    ]);
    expect((await team(type)).rows[0].averageRating).toBe(2300);
  });

  it("a team without members has average rating 0", async () => {
    teams(1, [{ members: [] }]);
    expect((await team(type)).rows[0].averageRating).toBe(0);
  });

  it("a stage scope restricts the teams and the rounds", async () => {
    teams(4);
    store.rounds = [
      teamRound(1, [match("T1", "T2", 3, 1), match("T3", "T4", 3, 1)], { stageId: "q" }),
      teamRound(2, [match("T1", "T3", 1, 3)], { stageId: "f" }),
    ];
    const s = await loadScoreStandings("t1", true, undefined, { stageId: "f", entrantIds: ["T1", "T3"] });
    expect(teamTable(s)).toEqual([
      ["T3", 2, 3, 1],
      ["T1", 0, 1, 2],
    ]);
  });
});

// ---------------------------------------------------------------------------
// WAM
// ---------------------------------------------------------------------------

describe("WAM — one table per group", () => {
  beforeEach(() => tournament({ type: "WAM" }));

  it("groups ordered numerically (2 before 10), each ranked on its own games", async () => {
    players(4, [{ group: "10" }, { group: "2" }, { group: "10" }, { group: "2" }]);
    store.rounds = [round(1, [["p1", "p3", "WHITE_WIN"], ["p2", "p4", "DRAW"]])];
    const out = await loadClassicStandings("t1", "WAM");
    if (out.category !== "wam") throw new Error("expected wam");
    expect(out.standings.groups.map((g) => g.groupName)).toEqual(["2", "10"]);
    const g2 = out.standings.groups[0];
    expect(g2.standings.rows.map((r) => [r.playerId, r.score, r.rank])).toEqual([
      ["p2", 0.5, 1],
      ["p4", 0.5, 1],
    ]);
    const g10 = out.standings.groups[1];
    expect(g10.standings.rows.map((r) => [r.playerId, r.score, r.rank])).toEqual([
      ["p1", 1, 1],
      ["p3", 0, 2],
    ]);
  });

  it("a group of 2 plays 1 round, a group of 3 plays 3 (one bye each round)", async () => {
    players(5, [{ group: "A" }, { group: "A" }, { group: "B" }, { group: "B" }, { group: "B" }]);
    const out = await loadClassicStandings("t1", "WAM");
    if (out.category !== "wam") throw new Error("expected wam");
    expect(out.standings.groups.map((g) => [g.groupName, g.playerCount, g.totalRounds, g.completedRounds])).toEqual([
      ["A", 2, 1, 0],
      ["B", 3, 3, 0],
    ]);
  });

  it("a cross-group game counts in neither table", async () => {
    players(4, [{ group: "A" }, { group: "A" }, { group: "B" }, { group: "B" }]);
    store.rounds = [round(1, [["p1", "p3", "WHITE_WIN"]])];
    const out = await loadClassicStandings("t1", "WAM");
    if (out.category !== "wam") throw new Error("expected wam");
    for (const g of out.standings.groups) {
      expect(g.completedRounds).toBe(0);
      expect(g.standings.rows.every((r) => r.score === 0)).toBe(true);
    }
  });

  it("players without a group are in no table but listed as ungrouped, by starting rank", async () => {
    players(3, [{ group: "A", startingRank: 1 }, { group: null, startingRank: 3 }, { group: null, startingRank: 2, active: false }]);
    const out = await loadClassicStandings("t1", "WAM");
    if (out.category !== "wam") throw new Error("expected wam");
    expect(out.standings.groups).toHaveLength(1);
    expect(out.standings.ungrouped).toEqual([
      { playerId: "p3", active: false },
      { playerId: "p2", active: true },
    ]);
  });

  it("no group drawn yet: no table at all", async () => {
    players(3);
    const out = await loadClassicStandings("t1", "WAM");
    if (out.category !== "wam") throw new Error("expected wam");
    expect(out.standings.groups).toEqual([]);
    expect(out.standings.ungrouped).toHaveLength(3);
  });

  it("a knockout round appended to a WAM does not change the group table", async () => {
    players(2, [{ group: "A" }, { group: "A" }]);
    store.rounds = [
      round(1, [["p1", "p2", "DRAW"]]),
      round(2, [["p1", "p2", "WHITE_WIN"]], { pairingSystem: "KNOCKOUT" }),
    ];
    const out = await loadClassicStandings("t1", "WAM");
    if (out.category !== "wam") throw new Error("expected wam");
    expect(out.standings.groups[0].standings.rows.map((r) => r.score)).toEqual([0.5, 0.5]);
  });

  it("a withdrawn group member stays in the group table, marked", async () => {
    players(2, [{ group: "A" }, { group: "A", active: false }]);
    store.rounds = [round(1, [["p1", "p2", "BLACK_WIN"]])];
    const out = await loadClassicStandings("t1", "WAM");
    if (out.category !== "wam") throw new Error("expected wam");
    const rows = out.standings.groups[0].standings.rows;
    expect(rows.map((r) => [r.playerId, r.score, r.withdrawn ?? false])).toEqual([
      ["p2", 1, true],
      ["p1", 0, false],
    ]);
  });
});

// ---------------------------------------------------------------------------
// KNOCKOUT and KNOCKOUT_TEAM
// ---------------------------------------------------------------------------

function koRound(roundNumber: number, index: number, games: [string, string | null, Result][], over: Partial<FakeRound> = {}) {
  return round(roundNumber, games, { koBracketType: "WINNER", koRoundIndex: index, ...over });
}

describe("KNOCKOUT — the bracket ranking and the score table", () => {
  beforeEach(() => tournament({ type: "KNOCKOUT", koTotalRounds: 2 }));

  it("4 players, both rounds played: champion 1, finalist 2, semi-final losers share 3", async () => {
    players(4);
    store.rounds = [
      koRound(1, 0, [["p1", "p4", "WHITE_WIN"], ["p2", "p3", "BLACK_WIN"]]),
      koRound(2, 1, [["p1", "p3", "BLACK_WIN"]]),
    ];
    store.rounds[0].pairings.forEach((p, i) => Object.assign(p, { koBracketSlot: i, koMatchNumber: i + 1 }));
    store.rounds[1].pairings.forEach((p, i) => Object.assign(p, { koBracketSlot: i, koMatchNumber: i + 1 }));
    const out = await loadClassicStandings("t1", "KNOCKOUT");
    if (out.category !== "ko") throw new Error("expected ko");
    const rank = new Map(out.standings.entries.map((e) => [e.playerId, e.rank]));
    expect(Object.fromEntries(rank)).toEqual({ p3: 1, p1: 2, p4: 3, p2: 3 });
    expect(out.standings.entries.find((e) => e.playerId === "p3")?.playerName).toBe("Spieler 3");
    expect(out.standings.isComplete).toBe(false);
  });

  it("before any game: every entrant of round 1 shares rank 1", async () => {
    players(4);
    store.rounds = [koRound(1, 0, [["p1", "p4", "NOT_PLAYED"], ["p2", "p3", "NOT_PLAYED"]], { status: "PAIRED" })];
    const out = await loadClassicStandings("t1", "KNOCKOUT");
    if (out.category !== "ko") throw new Error("expected ko");
    expect(out.standings.entries.map((e) => e.rank)).toEqual([1, 1, 1, 1]);
  });

  it("a COMPLETED tournament is reported complete", async () => {
    tournament({ type: "KNOCKOUT", koTotalRounds: 1, status: "COMPLETED" });
    players(2);
    store.rounds = [koRound(1, 0, [["p1", "p2", "WHITE_WIN"]])];
    const out = await loadClassicStandings("t1", "KNOCKOUT");
    if (out.category !== "ko") throw new Error("expected ko");
    expect(out.standings.isComplete).toBe(true);
    expect(out.standings.entries.map((e) => [e.playerId, e.rank])).toEqual([
      ["p1", 1],
      ["p2", 2],
    ]);
  });

  it("the public score table of a knockout is the Swiss-style table (points, completed rounds only)", async () => {
    players(4);
    store.rounds = [
      koRound(1, 0, [["p1", "p4", "WHITE_WIN"], ["p2", "p3", "BLACK_WIN"]]),
      koRound(2, 1, [["p1", "p3", "BLACK_WIN"]], { status: "IN_PROGRESS" }),
    ];
    const s = await loadScoreStandings("t1", false);
    expect(table(s)).toEqual([
      ["p1", 1, 1],
      ["p3", 1, 1],
      ["p2", 0, 3],
      ["p4", 0, 3],
    ]);
  });
});

describe("KNOCKOUT_TEAM — the bracket ranking", () => {
  beforeEach(() => tournament({ type: "KNOCKOUT_TEAM", koTotalRounds: 1, boardCount: 4 }));

  it("a decided final: winner 1, loser 2", async () => {
    teams(2);
    store.rounds = [
      teamRound(1, [{ ...match("T1", "T2", 1.5, 2.5), koBracketSlot: 0, koMatchNumber: 1 }], {
        koBracketType: "WINNER",
        koRoundIndex: 0,
      }),
    ];
    const out = await loadClassicStandings("t1", "KNOCKOUT_TEAM");
    if (out.category !== "ko-team") throw new Error("expected ko-team");
    expect(out.standings.entries.map((e) => [e.playerId, e.playerName, e.rank])).toEqual([
      ["T2", "Team B", 1],
      ["T1", "Team A", 2],
    ]);
  });

  it("the score table of a team knockout counts match points", async () => {
    tournament({ type: "KNOCKOUT_TEAM", koTotalRounds: 1, boardCount: 4, pairingsAccordingTo: "MATCH_POINTS_2_1_0" });
    teams(2);
    store.rounds = [teamRound(1, [match("T1", "T2", 1.5, 2.5)], { koBracketType: "WINNER", koRoundIndex: 0 })];
    const s = await loadScoreStandings("t1", true);
    expect(teamTable(s)).toEqual([
      ["T2", 2, 2.5, 1],
      ["T1", 0, 1.5, 2],
    ]);
  });
});

describe("a missing tournament", () => {
  it.each(["SWISS", "ROUND_ROBIN", "SWISS_TEAM", "RR_TEAM", "WAM"])("%s: the score calculators refuse loudly", async (type) => {
    store.tournament = null;
    await expect(loadClassicStandings("gone", type)).rejects.toThrow("Tournament not found");
  });
});

// ---------------------------------------------------------------------------
// The whole tiebreak chain on degenerate tables
// ---------------------------------------------------------------------------

const ALL_INDIVIDUAL_TIEBREAKS = [
  "BUCHHOLZ",
  "BUCHHOLZ_CUT1",
  "SONNEBORN_BERGER",
  "PROGRESSIVE_SCORE",
  "DIRECT_ENCOUNTER",
  "PERFORMANCE",
  "GREATER_NUMBER_OF_VICTORIES",
  "MOST_GAMES_AS_BLACK",
  "RATING_SUM_OPPONENTS",
  "RATING_AVG_OPPONENTS",
  "KOYA",
  "SUM_BUCHHOLZ_VARIABLE",
  "AVG_RECURSIVE_PERFORMANCE",
];

describe("every tiebreak configured, on degenerate tables", () => {
  it.each(ALL_INDIVIDUAL_TIEBREAKS)("%s before round 1: finite values, everybody shares rank 1", async (tb) => {
    players(4);
    store.tiebreaks = [tb];
    const s = await individual("SWISS");
    for (const row of s.rows) {
      expect(Number.isFinite(row.tiebreaks[0].value)).toBe(true);
      expect(row.rank).toBe(1);
    }
    expect(s.rows.map((r) => r.playerId)).toEqual(["p1", "p2", "p3", "p4"]);
  });

  it.each(ALL_INDIVIDUAL_TIEBREAKS)("%s with only byes and double forfeits played: finite values", async (tb) => {
    players(3);
    store.tiebreaks = [tb];
    store.rounds = [round(1, [["p1", "p2", "DOUBLE_FORFEIT"], ["p3", null, "BYE"]])];
    const s = await individual("SWISS");
    for (const row of s.rows) expect(Number.isFinite(row.tiebreaks[0].value)).toBe(true);
    expect(s.rows[0].playerId).toBe("p3");
    expect(s.rows.map((r) => r.rank)[0]).toBe(1);
  });

  it("the full chain at once, after one round: ranks are a valid competition ranking", async () => {
    players(5);
    store.tiebreaks = ALL_INDIVIDUAL_TIEBREAKS;
    store.rounds = [round(1, [["p1", "p2", "WHITE_WIN"], ["p3", "p4", "DRAW"], ["p5", null, "HALF_POINT_BYE"]])];
    const s = await individual("SWISS");
    expect(s.rows[0].rank).toBe(1);
    for (let i = 1; i < s.rows.length; i++) {
      expect([s.rows[i - 1].rank, i + 1]).toContain(s.rows[i].rank);
      for (const tb of s.rows[i].tiebreaks) expect(Number.isFinite(tb.value)).toBe(true);
    }
  });

  it.each(["TEAM_MATCH_POINTS", "TEAM_GAME_POINTS", "TEAM_BUCHHOLZ", "TEAM_SONNEBORN_BERGER", "TEAM_DIRECT_ENCOUNTER"])(
    "team %s before round 1: finite values, every team shares rank 1",
    async (tb) => {
      tournament({ type: "SWISS_TEAM", pairingsAccordingTo: "MATCH_POINTS_2_1_0" });
      teams(3);
      store.tiebreaks = [tb];
      const s = await team("SWISS_TEAM");
      for (const row of s.rows) {
        expect(Number.isFinite(row.tiebreaks[0].value)).toBe(true);
        expect(row.rank).toBe(1);
      }
    },
  );

  it("an unknown tiebreak type in the config is skipped, not shown as a column", async () => {
    players(2);
    store.tiebreaks = ["NOT_A_TIEBREAK", "BUCHHOLZ"];
    const s = await individual("SWISS");
    expect(s.tiebreakColumns.map((c) => c.type)).toEqual(["BUCHHOLZ"]);
    expect(s.rows[0].tiebreaks).toHaveLength(1);
  });
});
