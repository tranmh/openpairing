import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * A grouped round-robin stage with uneven groups (grouped-rr.ts): round n of
 * the stage is the union of every group's Berger round n, so a group of 4
 * plays rounds 1-3 and the group of 6 beside it rounds 1-5. One group's table
 * (a scope `{ stageId, entrantIds }`: `loadScoreStandings`, the group
 * standings report, the kiosk's grouped variant) must not count rounds 4-5 —
 * rounds the group never had — as unplayed rounds of its players: Buchholz /
 * Sonneborn-Berger would add a virtual opponent for each, and Koya's 50 %
 * threshold would be read over 5 rounds instead of 3. The same rule as the WAM
 * group tables (wam/standings.ts).
 */

const tournamentFindUnique = vi.fn();
const playerFindMany = vi.fn();
const teamFindMany = vi.fn();
const roundFindMany = vi.fn();
const tiebreakConfigFindMany = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    team: { findMany: (...a: unknown[]) => teamFindMany(...a) },
    round: { findMany: (...a: unknown[]) => roundFindMany(...a) },
    tiebreakConfig: { findMany: (...a: unknown[]) => tiebreakConfigFindMany(...a) },
  },
}));

import { calculateStandings } from "@/lib/tiebreak/calculator";
import { calculateTeamStandings } from "@/lib/tiebreak/team-calculator";

function player(id: string, startingRank: number) {
  return {
    id,
    name: id,
    active: true,
    ratingNational: 1500 + startingRank,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank,
    rankCorrection: null,
    pointsAdd: null,
    dwzIndex: 0,
    kFactor: null,
    birthDate: null,
  };
}

type Pair = [string, string, string];
const round = (roundNumber: number, pairs: Pair[]) => ({
  roundNumber,
  isManual: false,
  stage: { pairingSystem: "ROUND_ROBIN" },
  pairings: pairs.map(([w, b, result]) => ({ whitePlayerId: w, blackPlayerId: b, result })),
});

// Group A (4): a1..a4, rounds 1-3. Group B (6): b1..b6, rounds 1-5.
const groupA: Pair[][] = [
  [["a1", "a4", "WHITE_WIN"], ["a2", "a3", "DRAW"]],
  [["a4", "a3", "BLACK_WIN"], ["a1", "a2", "DRAW"]],
  [["a2", "a4", "WHITE_WIN"], ["a3", "a1", "BLACK_WIN"]],
];
const groupB: Pair[][] = [
  [["b1", "b6", "WHITE_WIN"], ["b2", "b5", "DRAW"], ["b3", "b4", "BLACK_WIN"]],
  [["b6", "b4", "DRAW"], ["b5", "b3", "WHITE_WIN"], ["b1", "b2", "BLACK_WIN"]],
  [["b2", "b6", "WHITE_WIN"], ["b3", "b1", "DRAW"], ["b4", "b5", "WHITE_WIN"]],
  [["b6", "b5", "BLACK_WIN"], ["b1", "b4", "WHITE_WIN"], ["b2", "b3", "DRAW"]],
  [["b3", "b6", "WHITE_WIN"], ["b4", "b2", "DRAW"], ["b5", "b1", "BLACK_WIN"]],
];
const stageRounds = [1, 2, 3, 4, 5].map((n) =>
  round(n, [...(groupA[n - 1] ?? []), ...groupB[n - 1]]),
);
const groupARoundsOnly = [1, 2, 3].map((n) => round(n, groupA[n - 1]));
const groupAPlayers = ["a1", "a2", "a3", "a4"].map((id, i) => player(id, i + 1));

beforeEach(() => {
  vi.clearAllMocks();
  tournamentFindUnique.mockResolvedValue({
    type: "ROUND_ROBIN",
    rrMode: "STANDARD",
    pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    unratedHandling: "BLANKET_DEFAULT",
    unratedDefaultRating: null,
  });
  tiebreakConfigFindMany.mockResolvedValue(
    ["BUCHHOLZ", "SONNEBORN_BERGER", "KOYA", "PROGRESSIVE_SCORE"].map((tiebreakType, i) => ({
      tiebreakType,
      priority: i + 1,
      parameters: {},
    })),
  );
  playerFindMany.mockResolvedValue(groupAPlayers);
  teamFindMany.mockResolvedValue([]);
});

async function groupATable(rounds: unknown[]) {
  roundFindMany.mockResolvedValue(rounds);
  const result = await calculateStandings("t1", undefined, {
    stageId: "s1",
    entrantIds: ["a1", "a2", "a3", "a4"],
  });
  return result.rows.map((row) => ({ id: row.playerId, score: row.score, tb: row.tiebreaks }));
}

describe("grouped round-robin stage, uneven groups — one group's table", () => {
  test("the rounds only the larger group played change nothing in the smaller group's table", async () => {
    const own = await groupATable(groupARoundsOnly);
    const merged = await groupATable(stageRounds);
    expect(merged).toEqual(own);
  });

  test("Buchholz of a1 is the sum of its three opponents' scores, no virtual opponent", async () => {
    const merged = await groupATable(stageRounds);
    const a1 = merged.find((r) => r.id === "a1")!;
    // a1 met a4 (0), a2 (2), a3 (1.5) → 3.5; with two virtual rounds (own 2.5) it would be 8.5.
    expect(a1.tb[0].value).toBe(3.5);
  });

  test("a group of 4 in a field that is all one group is unchanged (no round dropped)", async () => {
    const own = await groupATable(groupARoundsOnly);
    expect(own.find((r) => r.id === "a1")!.score).toBe(2.5);
  });
});

// Team twin: RR_TEAM grouped stage, teams T1..T4 in rounds 1-3, the other
// group's matches in rounds 1-5. Team Sonneborn-Berger reads unpaired rounds
// as a virtual draw (team-tiebreaks.ts), so the same defect would show there.
describe("grouped RR_TEAM stage, uneven groups — one group's table", () => {
  const tm = (home: string, away: string, homeScore: number, awayScore: number) => ({
    homeTeamId: home,
    awayTeamId: away,
    homeScore,
    awayScore,
    isManual: false,
    boardPairings: [],
  });
  const teamRound = (roundNumber: number, matches: ReturnType<typeof tm>[]) => ({
    roundNumber,
    isManual: false,
    stage: { pairingSystem: "ROUND_ROBIN_TEAM" },
    teamPairings: matches,
  });
  const a = [
    [tm("t1", "t4", 3, 1), tm("t2", "t3", 2, 2)],
    [tm("t4", "t3", 1, 3), tm("t1", "t2", 2, 2)],
    [tm("t2", "t4", 3, 1), tm("t3", "t1", 1, 3)],
  ];
  const b = [1, 2, 3, 4, 5].map(() => [tm("u1", "u2", 2, 2)]);
  const team = (id: string, i: number) => ({ id, name: id, shortName: null, startingRank: i + 1, active: true, members: [] });

  async function table(rounds: unknown[]) {
    tournamentFindUnique.mockResolvedValue({
      type: "RR_TEAM",
      rrMode: "STANDARD",
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      sortingDisplay: "NATIONAL_RATING",
      pointsForBye: 1,
      matchPointsForBye: 2,
      boardCount: 4,
      dateFrom: new Date("2026-01-01"),
      unratedHandling: "BLANKET_DEFAULT",
      unratedDefaultRating: null,
      teamScoring: "MATCH_POINTS",
    });
    tiebreakConfigFindMany.mockResolvedValue(
      ["TEAM_SONNEBORN_BERGER", "TEAM_BUCHHOLZ"].map((tiebreakType, i) => ({ tiebreakType, priority: i + 1, parameters: {} })),
    );
    teamFindMany.mockResolvedValue(["t1", "t2", "t3", "t4"].map(team));
    roundFindMany.mockResolvedValue(rounds);
    const result = await calculateTeamStandings("t", undefined, { stageId: "s1", entrantIds: ["t1", "t2", "t3", "t4"] });
    return result.rows.map((row) => JSON.stringify(row));
  }

  test("the rounds only the larger group played change nothing", async () => {
    const own = await table([1, 2, 3].map((n) => teamRound(n, a[n - 1])));
    const merged = await table([1, 2, 3, 4, 5].map((n) => teamRound(n, [...(a[n - 1] ?? []), ...b[n - 1]])));
    expect(merged).toEqual(own);
  });
});
