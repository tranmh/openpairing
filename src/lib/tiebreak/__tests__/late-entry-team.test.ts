import { describe, it, expect, vi, beforeEach } from "vitest";
import { calculateTeamStandings } from "../team-calculator";
import { buildTeamContext } from "../team-context";
import { teamTiebreakRegistry } from "../team-registry";
import type { TeamTournamentSettings } from "../team-types";
import { db } from "@/lib/db";
import type { TiebreakType } from "@/generated/prisma/client";
import { buildTeamProgressTable, formatTeamProgressCell } from "@/lib/reports/progress";

/**
 * Team standings with a late team (docs/plans/arbiter-flexibility.md, Phase 4;
 * the plan's open point "how the team standings calculator scores a
 * `TeamPairing` bye row").
 *
 * The late-entry writer (`applyTeamMissedRounds`, src/lib/late-entry/apply.ts)
 * stores a full missed round as the pairing bye — `TeamPairing { awayTeamId:
 * null, homeScore: boardCount × pointsForBye, awayScore: 0 }` — and a
 * zero-point missed round as NO row at all.
 *
 * How a team bye is scored (verified here, team-context.ts `buildTeamContext`):
 * - match points: `Tournament.matchPointsForBye`;
 * - board (game) points: `pointsForBye × boardCount`;
 * - both read from the TOURNAMENT settings — the stored `homeScore` /
 *   `awayScore` of the bye row are ignored (a row stored with any other
 *   homeScore scores the same);
 * - no opponent: the bye is not in `teamOpponents`, so TEAM_BUCHHOLZ skips it
 *   (adds 0 — the documented RISK-003, team-buchholz-unplayed.test.ts) and
 *   TEAM_SONNEBORN_BERGER counts it as a draw vs a virtual opponent
 *   (0.5 × own match points), exactly like a round with no row.
 * A missed round without a row scores 0 MP / 0 GP and is the same unplayed
 * round for both tiebreaks. The team progress table mirrors the context.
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

const BOARDS = 4;

function makeTeam(id: string, startingRank: number) {
  return {
    id,
    name: id,
    shortName: null,
    startingRank,
    active: true,
    members: [1, 2, 3, 4].map((boardNumber) => ({
      boardNumber,
      player: {
        ratingNational: 2000 - startingRank * 50 - boardNumber * 10,
        ratingInternational: 0,
        ratingNationalAtStart: null,
        ratingInternationalAtStart: null,
      },
    })),
  };
}

const tp = (homeTeamId: string, awayTeamId: string | null, homeScore: number, awayScore: number) => ({
  homeTeamId,
  awayTeamId,
  homeScore,
  awayScore,
  boardPairings: [],
});

type TeamRound = { roundNumber: number; teamPairings: ReturnType<typeof tp>[] };

/**
 * A–D played R1–R2. T joined after R2: R1 missed with zero points (no row),
 * R2 missed with the tournament's bye (the late-entry bye row). R3: T lost to
 * C, B had the regular pairing bye.
 */
function rounds(lateByeHomeScore = BOARDS * 1): TeamRound[] {
  return [
    { roundNumber: 1, teamPairings: [tp("A", "B", 3, 1), tp("C", "D", 2, 2)] },
    {
      roundNumber: 2,
      teamPairings: [tp("A", "C", 2.5, 1.5), tp("B", "D", 3, 1), tp("T", null, lateByeHomeScore, 0)],
    },
    { roundNumber: 3, teamPairings: [tp("A", "D", 2, 2), tp("T", "C", 1, 3), tp("B", null, 4, 0)] },
  ];
}

const SETTINGS: TeamTournamentSettings = {
  pairingsAccordingTo: "MATCH_POINTS_2_1_0",
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
  matchPointsForBye: 2,
  boardCount: BOARDS,
};

function setup(tiebreaks: TiebreakType[], rs: TeamRound[] = rounds(), settings: Partial<TeamTournamentSettings> = {}) {
  mockedDb.tournament.findUnique.mockResolvedValue({ ...SETTINGS, ...settings } as never);
  mockedDb.team.findMany.mockResolvedValue(
    [makeTeam("A", 1), makeTeam("B", 2), makeTeam("C", 3), makeTeam("D", 4), makeTeam("T", 5)] as never,
  );
  mockedDb.round.findMany.mockResolvedValue(rs.map((r) => ({ ...r, status: "COMPLETED" })) as never);
  mockedDb.tiebreakConfig.findMany.mockResolvedValue(
    tiebreaks.map((tiebreakType, i) => ({
      id: `tb${i}`,
      tournamentId: "t1",
      tiebreakType,
      priority: i + 1,
      parameters: {},
    })) as never,
  );
}

const registered = Object.keys(teamTiebreakRegistry) as TiebreakType[];

type Result = Awaited<ReturnType<typeof calculateTeamStandings>>;
const row = (r: Result, id: string) => r.rows.find((x) => x.teamId === id)!;
const value = (r: Result, id: string, type: TiebreakType) =>
  row(r, id).tiebreaks.find((t) => t.type === type)!.value;

beforeEach(() => vi.clearAllMocks());

describe("team standings with a late team", () => {
  it("the bye row scores matchPointsForBye and pointsForBye × boards; the row-less missed round 0 / 0", async () => {
    setup(registered);
    const result = await calculateTeamStandings("t1");
    const mp = Object.fromEntries(result.rows.map((r) => [r.teamId, r.matchPoints]));
    const gp = Object.fromEntries(result.rows.map((r) => [r.teamId, r.gamePoints]));
    // T: R1 nothing, R2 bye (2 MP, 4 GP), R3 lost 1–3.
    expect(mp).toEqual({ A: 5, B: 4, C: 3, D: 2, T: 2 });
    expect(gp).toEqual({ A: 7.5, B: 8, C: 6.5, D: 5, T: 5 });
  });

  it("the stored homeScore of the bye row is not read", async () => {
    setup(registered, rounds(0));
    const zero = await calculateTeamStandings("t1");
    setup(registered, rounds(99));
    const odd = await calculateTeamStandings("t1");
    setup(registered, rounds());
    const stored = await calculateTeamStandings("t1");
    const strip = (r: Result) => r.rows.map((x) => ({ id: x.teamId, mp: x.matchPoints, gp: x.gamePoints, tb: x.tiebreaks }));
    expect(strip(zero)).toEqual(strip(stored));
    expect(strip(odd)).toEqual(strip(stored));
  });

  it("follows the tournament's bye settings (matchPointsForBye 1, pointsForBye 0.5)", async () => {
    setup([], rounds(BOARDS * 0.5), { matchPointsForBye: 1, pointsForBye: 0.5 });
    const result = await calculateTeamStandings("t1");
    expect(row(result, "T").matchPoints).toBe(1);
    expect(row(result, "T").gamePoints).toBe(0.5 * BOARDS + 1);
  });

  it.each(registered)("%s: a finite value for every team", async (type) => {
    setup([type]);
    const { rows } = await calculateTeamStandings("t1");
    expect(rows).toHaveLength(5);
    for (const r of rows) {
      const v = r.tiebreaks.find((t) => t.type === type)?.value;
      expect(v, `${type} ${r.teamId}`).toBeDefined();
      expect(Number.isFinite(v), `${type} ${r.teamId}`).toBe(true);
    }
  });

  it("Buchholz and Sonneborn-Berger read the bye and the row-less round the same way: a dummy (C.07 art. 16.4)", async () => {
    setup(registered);
    const result = await calculateTeamStandings("t1");
    // R1 (no row: a zero-point bye) and R2 (full bye): a dummy with T's own
    // 2 MP each (at most draw 1 × 3 rounds); R3 C's 3 MP → 2 + 2 + 3.
    expect(value(result, "T", "TEAM_BUCHHOLZ")).toBe(7);
    // Sonneborn-Berger: R1 lost vs the dummy (0), R2 won (2 × 1), R3 lost to C (0).
    expect(value(result, "T", "TEAM_SONNEBORN_BERGER")).toBe(0 + 2 + 0);
    // The bye is no opponent for anybody.
    const ctx = buildTeamContext(
      [makeTeam("A", 1), makeTeam("B", 2), makeTeam("C", 3), makeTeam("D", 4), makeTeam("T", 5)].map((t) => ({
        id: t.id,
        name: t.name,
        shortName: null,
        startingRank: t.startingRank,
        averageRating: 0,
      })),
      rounds(),
      SETTINGS,
    );
    expect(ctx.teamOpponents.get("T")!.map((o) => `${o.roundNumber}:${o.opponentId}`)).toEqual(["3:C"]);
    expect(ctx.teamOpponents.get("C")!.map((o) => `${o.roundNumber}:${o.opponentId}`)).toEqual(["1:D", "2:A", "3:T"]);
  });

  it("the team progress table shows the row-less round absent, the bye '+', and the running totals", () => {
    const table = buildTeamProgressTable(
      [{ teamId: "T", name: "T", rank: 5, matchPoints: 2, gamePoints: 5 }],
      rounds(),
      { pairingsAccordingTo: "MATCH_POINTS_2_1_0", matchPointsForBye: 2, pointsForBye: 1, boardCount: BOARDS },
    );
    const cells = table.rows[0].cells;
    expect(cells.map((c) => c.kind)).toEqual(["absent", "bye", "match"]);
    // C is not in this one-row table: no opponent position, the board points only.
    expect(cells.map(formatTeamProgressCell)).toEqual(["", "+", "1"]);
    expect(cells.map((c) => [c.cumulativeMatchPoints, c.cumulativeGamePoints])).toEqual([
      [0, 0],
      [2, 4],
      [2, 5],
    ]);
  });
});
