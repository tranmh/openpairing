import { describe, it, expect, vi, beforeEach } from "vitest";
import { calculateTeamStandings } from "../team-calculator";
import { buildTeamContext } from "../team-context";
import { buildTeamProgressTable } from "@/lib/reports/progress";
import type { TeamData, TeamRoundData, TeamTournamentSettings } from "../team-types";
import { db } from "@/lib/db";

/**
 * Team standings as the arbiter reads them: match points first, then the
 * configured team tiebreak chain in priority order, then the seed (starting
 * rank) as the order of last resort — which never splits a shared rank.
 * Plus the one withdrawal rule shared by the standings and the team progress
 * table (tiebreak/CLAUDE.md).
 */

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    team: { findMany: vi.fn() },
    round: { findMany: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
  },
}));

const mockedDb = vi.mocked(db, { partial: true, deep: true });
beforeEach(() => vi.clearAllMocks());

type Scoring = "MATCH_POINTS_2_1_0" | "GAME_POINTS_1_HALF_0" | "GAME_POINTS_3_1_0";

const team = (id: string, startingRank: number, active = true) => ({ id, name: id, shortName: null, startingRank, active, members: [] });
const tp = (home: string, away: string | null, hs: number, as: number, boardPairings: unknown[] = []) => ({
  homeTeamId: home,
  awayTeamId: away,
  homeScore: hs,
  awayScore: as,
  boardPairings,
});

interface Setup {
  type?: string;
  scoring?: Scoring;
  teams: ReturnType<typeof team>[];
  rounds: { roundNumber: number; pairingSystem?: string; teamPairings: ReturnType<typeof tp>[] }[];
  tiebreaks?: string[];
  matchPointsForBye?: number;
  pointsForBye?: number;
  boardCount?: number;
}

function setup(s: Setup) {
  mockedDb.tournament.findUnique.mockResolvedValue({
    type: s.type ?? "RR_TEAM",
    rrMode: null,
    pairingsAccordingTo: s.scoring ?? "MATCH_POINTS_2_1_0",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: s.pointsForBye ?? 1,
    matchPointsForBye: s.matchPointsForBye ?? 2,
    boardCount: s.boardCount ?? 4,
  } as never);
  mockedDb.team.findMany.mockResolvedValue(s.teams as never);
  mockedDb.round.findMany.mockResolvedValue(s.rounds.map((r) => ({ status: "COMPLETED", ...r })) as never);
  mockedDb.tiebreakConfig.findMany.mockResolvedValue(
    (s.tiebreaks ?? []).map((tiebreakType, i) => ({ tiebreakType, priority: i + 1, parameters: null })) as never,
  );
}

type Row = Awaited<ReturnType<typeof calculateTeamStandings>>["rows"][number];
const order = (rows: Row[]) => rows.map((r) => `${r.rank}:${r.teamId}`);
const tb = (row: Row | undefined, type: string) => row?.tiebreaks.find((t) => t.type === type)?.value;

// 4-team single round robin, 4 boards (see team-scoring.arbiter-cases):
// MP 2-1-0: A 4, B 1, C 2, D 5 ; BP A 6.5, B 3.5, C 5.5, D 8.5
const RR4 = [
  { roundNumber: 1, teamPairings: [tp("A", "B", 3, 1), tp("C", "D", 2, 2)] },
  { roundNumber: 2, teamPairings: [tp("A", "C", 2.5, 1.5), tp("B", "D", 0.5, 3.5)] },
  { roundNumber: 3, teamPairings: [tp("A", "D", 1, 3), tp("B", "C", 2, 2)] },
];
const FOUR = [team("A", 1), team("B", 2), team("C", 3), team("D", 4)];

describe("calculateTeamStandings — order and ranks of a decided event", () => {
  it.each([
    ["MATCH_POINTS_2_1_0", ["1:D", "2:A", "3:C", "4:B"], [5, 4, 2, 1]],
    ["GAME_POINTS_3_1_0", ["1:D", "2:A", "3:C", "4:B"], [7, 6, 2, 1]],
    ["GAME_POINTS_1_HALF_0", ["1:D", "2:A", "3:C", "4:B"], [8.5, 6.5, 5.5, 3.5]],
  ] as [Scoring, string[], number[]][])("%s", async (scoring, expected, mp) => {
    setup({ scoring, teams: FOUR, rounds: RR4, tiebreaks: ["TEAM_GAME_POINTS", "TEAM_BUCHHOLZ"] });
    const { rows } = await calculateTeamStandings("t");
    expect(order(rows)).toEqual(expected);
    expect(rows.map((r) => r.matchPoints)).toEqual(mp);
  });

  it("the tiebreak columns come in priority order, with their abbreviations", async () => {
    setup({ teams: FOUR, rounds: RR4, tiebreaks: ["TEAM_SONNEBORN_BERGER", "TEAM_BUCHHOLZ", "TEAM_GAME_POINTS"] });
    const { tiebreakColumns, rows } = await calculateTeamStandings("t");
    expect(tiebreakColumns).toEqual([
      { type: "TEAM_SONNEBORN_BERGER", abbreviation: "SBT" },
      { type: "TEAM_BUCHHOLZ", abbreviation: "BucT" },
      { type: "TEAM_GAME_POINTS", abbreviation: "GP" },
    ]);
    const a = rows.find((r) => r.teamId === "A");
    expect(a?.tiebreaks.map((t) => t.value)).toEqual([3, 8, 6.5]);
  });
});

describe("calculateTeamStandings — ties", () => {
  const ALL_DRAWN = [
    { roundNumber: 1, teamPairings: [tp("A", "B", 2, 2), tp("C", "D", 2, 2)] },
    { roundNumber: 2, teamPairings: [tp("A", "C", 2, 2), tp("B", "D", 2, 2)] },
    { roundNumber: 3, teamPairings: [tp("A", "D", 2, 2), tp("B", "C", 2, 2)] },
  ];

  it("every match drawn, no tiebreak: all four share rank 1, listed by seed", async () => {
    setup({ teams: [team("C", 3), team("A", 1), team("D", 4), team("B", 2)], rounds: ALL_DRAWN });
    const { rows } = await calculateTeamStandings("t");
    expect(order(rows)).toEqual(["1:A", "1:B", "1:C", "1:D"]);
  });

  it("every match drawn, the whole default RR_TEAM chain: still all rank 1", async () => {
    setup({ teams: FOUR, rounds: ALL_DRAWN, tiebreaks: ["TEAM_GAME_POINTS", "TEAM_DIRECT_ENCOUNTER", "TEAM_SONNEBORN_BERGER"] });
    const { rows } = await calculateTeamStandings("t");
    expect(rows.every((r) => r.rank === 1)).toBe(true);
    expect(rows.every((r) => tb(r, "TEAM_DIRECT_ENCOUNTER") === 0)).toBe(true); // a 4-team group: 0
  });

  it("a shared rank skips the next numbers (1, 1, 3, 3)", async () => {
    // A-B 2-2, C-D 2-2 only: A,B,C,D all 1 MP, BP 2 — tiebreak TEAM_GAME_POINTS equal; add a round where A,B win.
    const rounds = [
      { roundNumber: 1, teamPairings: [tp("A", "C", 3, 1), tp("B", "D", 3, 1)] },
      { roundNumber: 2, teamPairings: [tp("A", "B", 2, 2), tp("C", "D", 2, 2)] },
    ];
    setup({ teams: FOUR, rounds, tiebreaks: ["TEAM_GAME_POINTS"] });
    const { rows } = await calculateTeamStandings("t");
    expect(order(rows)).toEqual(["1:A", "1:B", "3:C", "3:D"]);
  });

  it("two teams tied on MP: the head-to-head winner is placed first even when seeded lower", async () => {
    // B (seed 1) and A (seed 2) both 2 MP; A beat B. C, D below.
    const rounds = [
      { roundNumber: 1, teamPairings: [tp("A", "B", 2.5, 1.5), tp("C", "D", 2, 2)] },
      { roundNumber: 2, teamPairings: [tp("B", "C", 3, 1), tp("D", "A", 3, 1)] },
    ];
    setup({ teams: [team("B", 1), team("A", 2), team("C", 3), team("D", 4)], rounds, tiebreaks: ["TEAM_DIRECT_ENCOUNTER"] });
    const { rows } = await calculateTeamStandings("t");
    // MP: A 2, B 2, C 1, D 3
    expect(order(rows)).toEqual(["1:D", "2:A", "3:B", "4:C"]);
    // A beat B: A is ranked ahead of 1 tied team (C.07 art. 13.3), B of none.
    expect(tb(rows[1], "TEAM_DIRECT_ENCOUNTER")).toBe(1);
    expect(tb(rows[2], "TEAM_DIRECT_ENCOUNTER")).toBe(0);
  });

  it("two tied teams whose head-to-head was drawn keep a shared rank", async () => {
    // R1 A-B 2-2, C-D 4-0; R2 A-D 3-1, B-C 3-1 → MP: A 3, B 3, C 2, D 0
    const tied = [
      { roundNumber: 1, teamPairings: [tp("A", "B", 2, 2), tp("C", "D", 4, 0)] },
      { roundNumber: 2, teamPairings: [tp("A", "D", 3, 1), tp("B", "C", 3, 1)] },
    ];
    setup({ teams: FOUR, rounds: tied, tiebreaks: ["TEAM_DIRECT_ENCOUNTER"] });
    const { rows } = await calculateTeamStandings("t");
    expect(order(rows)).toEqual(["1:A", "1:B", "3:C", "4:D"]);
    // 2-2: equal match and board points, nobody ranked ahead.
    expect(tb(rows[0], "TEAM_DIRECT_ENCOUNTER")).toBe(0);
    expect(tb(rows[1], "TEAM_DIRECT_ENCOUNTER")).toBe(0);
  });

  it("tie pairs left after board points that never met: direct encounter 0, the ranks stay shared", async () => {
    // R1 A-B 1.5-2.5, C-D 2.5-1.5; R2 A-C 3-1, B-D 1-3 → every team 2 MP;
    // BP: A 4.5, D 4.5 (never met) | B 3.5, C 3.5 (never met)
    const r2 = [
      { roundNumber: 1, teamPairings: [tp("A", "B", 1.5, 2.5), tp("C", "D", 2.5, 1.5)] },
      { roundNumber: 2, teamPairings: [tp("A", "C", 3, 1), tp("B", "D", 1, 3)] },
    ];
    setup({ teams: FOUR, rounds: r2, tiebreaks: ["TEAM_GAME_POINTS", "TEAM_DIRECT_ENCOUNTER"] });
    const { rows } = await calculateTeamStandings("t");
    expect(order(rows)).toEqual(["1:A", "1:D", "3:B", "3:C"]);
    expect(rows.map((r) => tb(r, "TEAM_DIRECT_ENCOUNTER"))).toEqual([0, 0, 0, 0]);
  });

  it("B and D tied on MP and board points but they met: direct encounter decides after board points", async () => {
    // R1 A-C 4-0, B-D 2.5-1.5; R2 C-D 1.5-2.5, A-B 2.5-1.5 → A 4, B 2 (BP 4), D 2 (BP 4), C 0
    const r = [
      { roundNumber: 1, teamPairings: [tp("A", "C", 4, 0), tp("B", "D", 2.5, 1.5)] },
      { roundNumber: 2, teamPairings: [tp("C", "D", 1.5, 2.5), tp("A", "B", 2.5, 1.5)] },
    ];
    setup({ teams: [team("A", 1), team("D", 2), team("B", 3), team("C", 4)], rounds: r, tiebreaks: ["TEAM_GAME_POINTS", "TEAM_DIRECT_ENCOUNTER"] });
    const { rows } = await calculateTeamStandings("t");
    expect(order(rows)).toEqual(["1:A", "2:B", "3:D", "4:C"]);
  });

  it("a team tied with nobody gets direct encounter 0 (a group of one)", async () => {
    setup({ teams: FOUR, rounds: RR4, tiebreaks: ["TEAM_DIRECT_ENCOUNTER"] });
    const { rows } = await calculateTeamStandings("t");
    expect(rows.map((r) => tb(r, "TEAM_DIRECT_ENCOUNTER"))).toEqual([0, 0, 0, 0]);
  });

  it("one team only, no rounds: rank 1 with 0 MP", async () => {
    setup({ teams: [team("A", 1)], rounds: [], tiebreaks: ["TEAM_BUCHHOLZ"] });
    const { rows } = await calculateTeamStandings("t");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ rank: 1, matchPoints: 0, gamePoints: 0 });
    expect(tb(rows[0], "TEAM_BUCHHOLZ")).toBe(0);
  });

  it("no round played yet: every team rank 1 at 0 MP, in seed order", async () => {
    setup({ teams: [team("B", 2), team("A", 1)], rounds: [] });
    const { rows } = await calculateTeamStandings("t");
    expect(order(rows)).toEqual(["1:A", "1:B"]);
  });
});

describe("calculateTeamStandings — withdrawn teams", () => {
  // RR_TEAM, 3 teams + W (4 boards → 2 per test), odd field? Use 3 teams (A, B, W): one bye per round.
  // R1: A-W 2-2 (played), B bye
  // R2: W bye, A-B 3-1   — W has withdrawn after R1
  // R3: B-W 4-0 (W absent, forfeits), A bye
  const forfeitBoards = [
    { boardNumber: 1, whitePlayerId: "b1", blackPlayerId: "w1", result: "WHITE_WIN_FORFEIT", whiteIsHome: true },
    { boardNumber: 2, whitePlayerId: "w2", blackPlayerId: "b2", result: "BLACK_WIN_FORFEIT", whiteIsHome: false },
  ];
  const playedBoard = [{ boardNumber: 1, whitePlayerId: "a1", blackPlayerId: "w1", result: "DRAW", whiteIsHome: true }];
  const rounds = (system: string) => [
    { roundNumber: 1, pairingSystem: system, teamPairings: [tp("A", "W", 2, 2, playedBoard), tp("B", null, 4, 0)] },
    { roundNumber: 2, pairingSystem: system, teamPairings: [tp("W", null, 4, 0), tp("A", "B", 3, 1, playedBoard)] },
    { roundNumber: 3, pairingSystem: system, teamPairings: [tp("B", "W", 4, 0, forfeitBoards), tp("A", null, 4, 0)] },
  ];

  it("RR_TEAM: W keeps its R1 draw (1 MP, 2 BP); its R2 bye after the withdrawal credits nothing", async () => {
    setup({ type: "RR_TEAM", teams: [team("A", 1), team("B", 2), team("W", 3, false)], rounds: rounds("RR_TEAM") });
    const { rows } = await calculateTeamStandings("t");
    const w = rows.find((r) => r.teamId === "W");
    expect(w).toMatchObject({ matchPoints: 1, gamePoints: 2, withdrawn: true });
    // A: draw 1 + win 2 + bye 2 = 5 ; B: bye 2 + loss 0 + forfeit win 2 = 4
    expect(order(rows)).toEqual(["1:A", "2:B", "3:W"]);
  });

  it("SWISS_TEAM: the same rows are read as paired one at a time — W keeps the bye (3 MP)", async () => {
    setup({ type: "SWISS_TEAM", teams: [team("A", 1), team("B", 2), team("W", 3, false)], rounds: rounds("SWISS_TEAM") });
    const { rows } = await calculateTeamStandings("t");
    expect(rows.find((r) => r.teamId === "W")).toMatchObject({ matchPoints: 3, gamePoints: 6 });
  });

  it("RR_TEAM: B's Buchholz reads W's credited 1 MP (A 5 + W 1 = 6)", async () => {
    setup({ type: "RR_TEAM", teams: [team("A", 1), team("B", 2), team("W", 3, false)], rounds: rounds("RR_TEAM"), tiebreaks: ["TEAM_BUCHHOLZ"] });
    const { rows } = await calculateTeamStandings("t");
    expect(tb(rows.find((r) => r.teamId === "B"), "TEAM_BUCHHOLZ")).toBe(6);
  });

  it("a withdrawn team with more points than an active one is still ranked by its points, and marked", async () => {
    // W beat A and B in rounds 1-2, then withdrew; round 3 W bye (no credit).
    const r = [
      { roundNumber: 1, pairingSystem: "RR_TEAM", teamPairings: [tp("W", "A", 3, 1, playedBoard), tp("B", null, 4, 0)] },
      { roundNumber: 2, pairingSystem: "RR_TEAM", teamPairings: [tp("B", "W", 1, 3, playedBoard), tp("A", null, 4, 0)] },
      { roundNumber: 3, pairingSystem: "RR_TEAM", teamPairings: [tp("A", "B", 2, 2, playedBoard), tp("W", null, 4, 0)] },
    ];
    setup({ type: "RR_TEAM", teams: [team("A", 1), team("B", 2), team("W", 3, false)], rounds: r });
    const { rows } = await calculateTeamStandings("t");
    // W 4 (bye not credited), A 0 + 2 + 1 = 3, B 2 + 0 + 1 = 3
    expect(order(rows)).toEqual(["1:W", "2:A", "2:B"]);
    expect(rows[0].withdrawn).toBe(true);
    expect(rows[1].withdrawn).toBeUndefined();
  });

  it("standings after round 1: W's R1 bye stays when it appears in round 2 (read over all completed rounds)", async () => {
    const r = [
      { roundNumber: 1, pairingSystem: "RR_TEAM", teamPairings: [tp("W", null, 4, 0), tp("A", "B", 2, 2, playedBoard)] },
      { roundNumber: 2, pairingSystem: "RR_TEAM", teamPairings: [tp("A", "W", 1, 3, playedBoard), tp("B", null, 4, 0)] },
    ];
    setup({ type: "RR_TEAM", teams: [team("A", 1), team("B", 2), team("W", 3, false)], rounds: [] });
    mockedDb.round.findMany
      .mockResolvedValueOnce([{ status: "COMPLETED", ...r[0] }] as never) // the folded rounds (≤ 1)
      .mockResolvedValueOnce(r as never); // every completed round, for the cutoff
    const { rows } = await calculateTeamStandings("t", 1);
    expect(rows.find((x) => x.teamId === "W")).toMatchObject({ matchPoints: 2, gamePoints: 4 });
    expect(mockedDb.round.findMany).toHaveBeenCalledTimes(2);
  });

  it("standings after round 1 when W never appears again: the R1 bye is cut", async () => {
    const r = [
      { roundNumber: 1, pairingSystem: "RR_TEAM", teamPairings: [tp("W", null, 4, 0), tp("A", "B", 2, 2, playedBoard)] },
      { roundNumber: 2, pairingSystem: "RR_TEAM", teamPairings: [tp("A", "W", 4, 0, forfeitBoards), tp("B", null, 4, 0)] },
    ];
    setup({ type: "RR_TEAM", teams: [team("A", 1), team("B", 2), team("W", 3, false)], rounds: [] });
    mockedDb.round.findMany
      .mockResolvedValueOnce([{ status: "COMPLETED", ...r[0] }] as never)
      .mockResolvedValueOnce(r as never);
    const { rows } = await calculateTeamStandings("t", 1);
    expect(rows.find((x) => x.teamId === "W")).toMatchObject({ matchPoints: 0, gamePoints: 0 });
  });

  it("every team withdrawn: the table still ranks them, all marked", async () => {
    setup({ type: "SWISS_TEAM", teams: [team("A", 1, false), team("B", 2, false)], rounds: [{ roundNumber: 1, teamPairings: [tp("A", "B", 3, 1)] }] });
    const { rows } = await calculateTeamStandings("t");
    expect(order(rows)).toEqual(["1:A", "2:B"]);
    expect(rows.every((r) => r.withdrawn)).toBe(true);
  });
});

// ── One rule for the standings and the team progress table ───────────────────
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A random team round robin (n teams, 2 boards) where some teams withdraw
 * after a random round: from then on they do not come (the opponent wins
 * both boards by forfeit, a double no-show between two of them) and their
 * byes stay in the schedule.
 */
function randomEventWithWithdrawals(n: number, seed: number, scheduled: boolean) {
  const rnd = mulberry32(seed);
  const ids = Array.from({ length: n }, (_, i) => `T${i + 1}`);
  const withdrawnAfter = new Map<string, number>();
  for (const id of ids) if (rnd() < 0.35) withdrawnAfter.set(id, Math.floor(rnd() * n));
  const absent = (id: string, r: number) => withdrawnAfter.has(id) && r > (withdrawnAfter.get(id) as number);
  const ring: (string | null)[] = n % 2 === 0 ? [...ids] : [...ids, null];
  const m = ring.length;
  const rounds: TeamRoundData[] = [];
  for (let r = 1; r < m; r++) {
    const pairs: TeamRoundData["teamPairings"] = [];
    for (let i = 0; i < m / 2; i++) {
      const x = ring[i];
      const y = ring[m - 1 - i];
      if (x === null || y === null) {
        const t = (x ?? y) as string;
        pairs.push({ homeTeamId: t, awayTeamId: null, homeScore: 2, awayScore: 0, boardPairings: [{ boardNumber: 1, whitePlayerId: `${t}1`, blackPlayerId: null, result: "BYE" }] });
        continue;
      }
      const ax = absent(x, r);
      const ay = absent(y, r);
      const board = (bn: number, result: string, whiteIsHome: boolean) => ({ boardNumber: bn, whitePlayerId: "p", blackPlayerId: "q", result: result as never, whiteIsHome });
      if (ax && ay) {
        pairs.push({ homeTeamId: x, awayTeamId: y, homeScore: 0, awayScore: 0, boardPairings: [board(1, "DOUBLE_FORFEIT", true), board(2, "DOUBLE_FORFEIT", false)] });
      } else if (ax || ay) {
        // the present side wins both boards by forfeit (board 1: white = home, board 2: white = away)
        const homeWins = !ax;
        pairs.push({
          homeTeamId: x,
          awayTeamId: y,
          homeScore: homeWins ? 2 : 0,
          awayScore: homeWins ? 0 : 2,
          boardPairings: [
            board(1, homeWins ? "WHITE_WIN_FORFEIT" : "BLACK_WIN_FORFEIT", true),
            board(2, homeWins ? "BLACK_WIN_FORFEIT" : "WHITE_WIN_FORFEIT", false),
          ],
        });
      } else {
        const r1 = ["WHITE_WIN", "DRAW", "BLACK_WIN"][Math.floor(rnd() * 3)];
        const r2 = ["WHITE_WIN", "DRAW", "BLACK_WIN"][Math.floor(rnd() * 3)];
        const pts = (res: string, homeIsWhite: boolean) => (res === "DRAW" ? 0.5 : (res === "WHITE_WIN") === homeIsWhite ? 1 : 0);
        const hs = pts(r1, true) + pts(r2, false);
        pairs.push({ homeTeamId: x, awayTeamId: y, homeScore: hs, awayScore: 2 - hs, boardPairings: [board(1, r1, true), board(2, r2, false)] });
      }
    }
    rounds.push({ roundNumber: r, scheduled, teamPairings: pairs });
    ring.splice(1, 0, ring.pop() as string | null);
  }
  const teams: TeamData[] = ids.map((id, i) => ({
    id,
    name: id,
    shortName: null,
    startingRank: i + 1,
    averageRating: 0,
    ...(withdrawnAfter.has(id) ? { withdrawn: true } : {}),
  }));
  return { teams, rounds, withdrawnAfter };
}

describe.each([
  [5, 101, true, "MATCH_POINTS_2_1_0"],
  [6, 108, true, "GAME_POINTS_3_1_0"],
  [7, 103, true, "GAME_POINTS_1_HALF_0"],
  [8, 104, true, "MATCH_POINTS_2_1_0"],
  [9, 105, true, "GAME_POINTS_3_1_0"],
  [5, 106, false, "MATCH_POINTS_2_1_0"],
  [7, 107, false, "GAME_POINTS_1_HALF_0"],
] as [number, number, boolean, Scoring][])("seeded event: %s teams (seed %s, scheduled %s, %s)", (n, seed, scheduled, scoring) => {
  const { teams, rounds, withdrawnAfter } = randomEventWithWithdrawals(n, seed, scheduled);
  const settings: TeamTournamentSettings = {
    pairingsAccordingTo: scoring,
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    matchPointsForBye: 2,
    boardCount: 2,
  };
  const ctx = buildTeamContext(teams, rounds, settings);
  const progress = buildTeamProgressTable(
    teams.map((t) => ({ teamId: t.id, name: t.name, rank: 0, matchPoints: 0, gamePoints: 0, withdrawn: t.withdrawn })),
    rounds,
    settings,
  );

  it("the seed withdraws at least one team and keeps at least one active (the cases below are not vacuous)", () => {
    expect(withdrawnAfter.size).toBeGreaterThan(0);
    expect(withdrawnAfter.size).toBeLessThan(n);
  });

  it("the progress table's final running totals equal the standings' totals, team by team", () => {
    for (const row of progress.rows) {
      const last = row.cells[row.cells.length - 1];
      expect([row.teamId, last.cumulativeMatchPoints, last.cumulativeGamePoints]).toEqual([
        row.teamId,
        ctx.teamMatchPoints.get(row.teamId),
        ctx.teamGamePoints.get(row.teamId),
      ]);
    }
  });

  it("an active team scores exactly what it would score with nobody marked withdrawn", () => {
    const allActive = buildTeamContext(teams.map((t) => ({ ...t, withdrawn: false })), rounds, settings);
    for (const t of teams.filter((x) => !x.withdrawn)) {
      expect(ctx.teamMatchPoints.get(t.id)).toBe(allActive.teamMatchPoints.get(t.id));
      expect(ctx.teamGamePoints.get(t.id)).toBe(allActive.teamGamePoints.get(t.id));
    }
  });

  it(scheduled
    ? "a withdrawn team is credited no bye after its withdrawal round"
    : "paired one at a time: a withdrawn team keeps every bye", () => {
    const allActive = buildTeamContext(teams.map((t) => ({ ...t, withdrawn: false })), rounds, settings);
    // a 0-0 double no-show is lost by both teams (teamMatchOutcome): 0 MP under every scoring
    for (const [id, after] of withdrawnAfter) {
      // the last round the team came to: a match (not a bye) in a round up to its withdrawal
      const lastAppearance = Math.max(
        0,
        ...rounds
          .filter((r) => r.roundNumber <= after && r.teamPairings.some((p) => p.awayTeamId !== null && (p.homeTeamId === id || p.awayTeamId === id)))
          .map((r) => r.roundNumber),
      );
      const after_ = rounds.filter((r) => r.roundNumber > lastAppearance);
      const byes = after_.filter((r) => r.teamPairings.some((p) => p.homeTeamId === id && p.awayTeamId === null)).length;
      const lostMp = scheduled ? byes * settings.matchPointsForBye : 0;
      const lostBp = scheduled ? byes * settings.pointsForBye * settings.boardCount : 0;
      expect([id, allActive.teamMatchPoints.get(id)! - ctx.teamMatchPoints.get(id)!]).toEqual([id, lostMp]);
      expect([id, allActive.teamGamePoints.get(id)! - ctx.teamGamePoints.get(id)!]).toEqual([id, lostBp]);
    }
  });
});
