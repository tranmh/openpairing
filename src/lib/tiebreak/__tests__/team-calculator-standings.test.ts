import { describe, it, expect, vi, beforeEach } from "vitest";
import { calculateTeamStandings } from "../team-calculator";
import { db } from "@/lib/db";

/**
 * Direct coverage for calculateTeamStandings orchestration (team-calculator.ts)
 * — previously only exercised via the TEAM_DIRECT_ENCOUNTER grouping suite.
 * Mock pattern mirrors team-direct-encounter-grouping.test.ts and the
 * individual-side calculator-standings.test.ts.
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

interface MemberSpec {
  boardNumber: number;
  ratingNational: number;
  ratingInternational?: number;
  ratingNationalAtStart?: number | null;
  ratingInternationalAtStart?: number | null;
}

function makeTeam(id: string, startingRank: number, members: MemberSpec[] = []) {
  return {
    id,
    name: `Team ${startingRank}`,
    shortName: null,
    startingRank,
    members: members.map((m) => ({
      boardNumber: m.boardNumber,
      player: {
        ratingNational: m.ratingNational,
        ratingInternational: m.ratingInternational ?? 0,
        ratingNationalAtStart: m.ratingNationalAtStart ?? null,
        ratingInternationalAtStart: m.ratingInternationalAtStart ?? null,
      },
    })),
  };
}

function teamPairing(
  homeTeamId: string,
  awayTeamId: string | null,
  homeScore: number,
  awayScore: number,
) {
  return { homeTeamId, awayTeamId, homeScore, awayScore, boardPairings: [] };
}

interface SetupOptions {
  teams?: ReturnType<typeof makeTeam>[];
  rounds?: {
    roundNumber: number;
    teamPairings: ReturnType<typeof teamPairing>[];
  }[];
  tiebreakConfigs?: { tiebreakType: string; priority: number }[];
  pointsForBye?: number;
  matchPointsForBye?: number;
  boardCount?: number;
}

function setupDb(opts: SetupOptions = {}) {
  mockedDb.tournament.findUnique.mockResolvedValue({
    pairingsAccordingTo: "MATCH_POINTS_2_1_0",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: opts.pointsForBye ?? 1,
    matchPointsForBye: opts.matchPointsForBye ?? 2,
    boardCount: opts.boardCount ?? 4,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
  mockedDb.team.findMany.mockResolvedValue(
    (opts.teams ?? [makeTeam("t1", 1), makeTeam("t2", 2)]) as unknown as never[],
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

describe("calculateTeamStandings — guards and basic shape", () => {
  it("throws 'Tournament not found' when the tournament does not exist", async () => {
    mockedDb.tournament.findUnique.mockResolvedValue(null);
    await expect(calculateTeamStandings("missing")).rejects.toThrow(
      "Tournament not found",
    );
  });

  it("returns empty rows and columns for a tournament with no teams", async () => {
    setupDb({ teams: [], rounds: [], tiebreakConfigs: [] });
    const result = await calculateTeamStandings("t1");
    expect(result.rows).toEqual([]);
    expect(result.tiebreakColumns).toEqual([]);
  });

  it("passes upToRound as a lte filter on roundNumber", async () => {
    setupDb();
    await calculateTeamStandings("t1", 3);
    expect(mockedDb.round.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ roundNumber: { lte: 3 } }),
      }),
    );
  });

  it("omits the roundNumber filter when upToRound is not given", async () => {
    setupDb();
    await calculateTeamStandings("t1");
    const arg = mockedDb.round.findMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(arg.where).not.toHaveProperty("roundNumber");
  });
});

describe("calculateTeamStandings — average rating", () => {
  it("averages only members within boardCount (boundary: boardNumber == boardCount included)", async () => {
    setupDb({
      boardCount: 4,
      teams: [
        makeTeam("t1", 1, [
          { boardNumber: 1, ratingNational: 2000 },
          { boardNumber: 2, ratingNational: 1900 },
          { boardNumber: 3, ratingNational: 1800 },
          { boardNumber: 4, ratingNational: 1700 }, // == boardCount → included
          { boardNumber: 5, ratingNational: 1000 }, // reserve → excluded
        ]),
      ],
    });
    const result = await calculateTeamStandings("t1");
    // (2000 + 1900 + 1800 + 1700) / 4 = 1850. Including board 5 would give
    // 1680; excluding board 4 (a `<` mutant) would give 1900.
    expect(result.rows[0].averageRating).toBe(1850);
  });

  it("rounds the average to the nearest integer", async () => {
    setupDb({
      boardCount: 2,
      teams: [
        makeTeam("t1", 1, [
          { boardNumber: 1, ratingNational: 2001 },
          { boardNumber: 2, ratingNational: 2000 },
        ]),
      ],
    });
    const result = await calculateTeamStandings("t1");
    expect(result.rows[0].averageRating).toBe(2001); // 2000.5 → 2001
  });

  it("prefers the tournament-start rating snapshot over the live rating", async () => {
    setupDb({
      boardCount: 1,
      teams: [
        makeTeam("t1", 1, [
          { boardNumber: 1, ratingNational: 1500, ratingNationalAtStart: 2200 },
        ]),
      ],
    });
    const result = await calculateTeamStandings("t1");
    expect(result.rows[0].averageRating).toBe(2200);
  });

  it("teams with no members get averageRating 0", async () => {
    setupDb({ teams: [makeTeam("t1", 1, [])] });
    const result = await calculateTeamStandings("t1");
    expect(result.rows[0].averageRating).toBe(0);
  });
});

describe("calculateTeamStandings — tiebreak columns", () => {
  it("emits configured team columns with their abbreviations", async () => {
    setupDb({
      tiebreakConfigs: [
        { tiebreakType: "TEAM_MATCH_POINTS", priority: 1 },
        { tiebreakType: "TEAM_GAME_POINTS", priority: 2 },
        { tiebreakType: "TEAM_BUCHHOLZ", priority: 3 },
        { tiebreakType: "TEAM_SONNEBORN_BERGER", priority: 4 },
      ],
    });
    const result = await calculateTeamStandings("t1");
    expect(result.tiebreakColumns).toEqual([
      { type: "TEAM_MATCH_POINTS", abbreviation: "MP" },
      { type: "TEAM_GAME_POINTS", abbreviation: "GP" },
      { type: "TEAM_BUCHHOLZ", abbreviation: "BucT" },
      { type: "TEAM_SONNEBORN_BERGER", abbreviation: "SBT" },
    ]);
  });

  it("silently skips tiebreak types with no registered team function (individual types)", async () => {
    setupDb({
      tiebreakConfigs: [
        { tiebreakType: "BUCHHOLZ", priority: 1 }, // individual-only
        { tiebreakType: "TEAM_BUCHHOLZ", priority: 2 },
      ],
    });
    const result = await calculateTeamStandings("t1");
    expect(result.tiebreakColumns.map((c) => c.type)).toEqual(["TEAM_BUCHHOLZ"]);
    for (const row of result.rows) {
      expect(row.tiebreaks.map((t) => t.type)).toEqual(["TEAM_BUCHHOLZ"]);
    }
  });
});

describe("calculateTeamStandings — ordering and ranks", () => {
  it("breaks a match-point tie by TEAM_BUCHHOLZ, overriding the seed fallback; ties share rank", async () => {
    // MATCH_POINTS_2_1_0, 6 teams, 2 rounds. Seeds: a=1, b=2, t3=3 … t6=6.
    //   R1: b beats t3 (3-1), a beats t4 (3-1), t5 beats t6 (2.5-1.5)
    //   R2: b beats t5 (3-1), a beats t6 (3-1), t3 draws t4 (2-2)
    // MP: a=4, b=4, t3=1, t4=1, t5=2, t6=0.
    // Buchholz: b → MP(t3)+MP(t5) = 1+2 = 3; a → MP(t4)+MP(t6) = 1+0 = 1
    //   → b must rank above a despite the worse seed.
    // t3/t4: Buc = MP(b)+MP(t4) = 5 and MP(a)+MP(t3) = 5 → true tie, shared
    //   rank 4, next team (t6) gets rank 6 (jump).
    setupDb({
      teams: [
        makeTeam("a", 1),
        makeTeam("b", 2),
        makeTeam("t3", 3),
        makeTeam("t4", 4),
        makeTeam("t5", 5),
        makeTeam("t6", 6),
      ],
      rounds: [
        {
          roundNumber: 1,
          teamPairings: [
            teamPairing("b", "t3", 3, 1),
            teamPairing("a", "t4", 3, 1),
            teamPairing("t5", "t6", 2.5, 1.5),
          ],
        },
        {
          roundNumber: 2,
          teamPairings: [
            teamPairing("b", "t5", 3, 1),
            teamPairing("a", "t6", 3, 1),
            teamPairing("t3", "t4", 2, 2),
          ],
        },
      ],
      tiebreakConfigs: [{ tiebreakType: "TEAM_BUCHHOLZ", priority: 1 }],
    });

    const result = await calculateTeamStandings("t1");
    expect(result.rows.map((r) => r.teamId)).toEqual([
      "b", "a", "t5", "t3", "t4", "t6",
    ]);

    const byId = new Map(result.rows.map((r) => [r.teamId, r]));
    expect(byId.get("b")!.matchPoints).toBe(4);
    expect(byId.get("a")!.matchPoints).toBe(4);
    expect(byId.get("b")!.tiebreaks[0].value).toBe(3);
    expect(byId.get("a")!.tiebreaks[0].value).toBe(1);

    expect(result.rows.map((r) => r.rank)).toEqual([1, 2, 3, 4, 4, 6]);
  });

  it("game points do NOT affect order or rank unless configured as a tiebreak", async () => {
    // a beats b 4-0 (R1), b beats a 2.5-1.5 (R2): both 2 MP.
    // GP: a = 5.5, b = 2.5 — but with no tiebreak configs the teams are a
    // true tie (shared rank 1); display order falls back to seed.
    setupDb({
      teams: [makeTeam("a", 1), makeTeam("b", 2)],
      rounds: [
        { roundNumber: 1, teamPairings: [teamPairing("a", "b", 4, 0)] },
        { roundNumber: 2, teamPairings: [teamPairing("b", "a", 2.5, 1.5)] },
      ],
    });
    const result = await calculateTeamStandings("t1");
    expect(result.rows.map((r) => r.teamId)).toEqual(["a", "b"]);
    expect(result.rows[0].gamePoints).toBe(5.5);
    expect(result.rows[1].gamePoints).toBe(2.5);
    expect(result.rows[0].rank).toBe(1);
    expect(result.rows[1].rank).toBe(1);
  });

  it("a bye awards matchPointsForBye and pointsForBye × boardCount game points", async () => {
    setupDb({
      matchPointsForBye: 2,
      pointsForBye: 0.5,
      boardCount: 4,
      teams: [makeTeam("a", 1), makeTeam("b", 2), makeTeam("c", 3)],
      rounds: [
        {
          roundNumber: 1,
          teamPairings: [
            teamPairing("a", "b", 3, 1),
            teamPairing("c", null, 0, 0),
          ],
        },
      ],
    });
    const result = await calculateTeamStandings("t1");
    const c = result.rows.find((r) => r.teamId === "c")!;
    expect(c.matchPoints).toBe(2);
    expect(c.gamePoints).toBe(2); // 0.5 × 4 boards — not a bare 0.5
  });

  it("TEAM_DIRECT_ENCOUNTER over a 3-team tie group yields 0 for all and the tie stands", async () => {
    // One round, 6 teams: a, b, c all win → tied on 2 MP, never met.
    setupDb({
      teams: [
        makeTeam("a", 1),
        makeTeam("b", 2),
        makeTeam("c", 3),
        makeTeam("d", 4),
        makeTeam("e", 5),
        makeTeam("f", 6),
      ],
      rounds: [
        {
          roundNumber: 1,
          teamPairings: [
            teamPairing("a", "d", 3, 1),
            teamPairing("b", "e", 3, 1),
            teamPairing("c", "f", 3, 1),
          ],
        },
      ],
      tiebreakConfigs: [{ tiebreakType: "TEAM_DIRECT_ENCOUNTER", priority: 1 }],
    });
    const result = await calculateTeamStandings("t1");
    expect(result.rows.map((r) => r.teamId)).toEqual([
      "a", "b", "c", "d", "e", "f",
    ]);
    for (const id of ["a", "b", "c"]) {
      const row = result.rows.find((r) => r.teamId === id)!;
      expect(row.tiebreaks[0].value).toBe(0);
      expect(row.rank).toBe(1);
    }
    expect(result.rows.find((r) => r.teamId === "d")!.rank).toBe(4);
  });
});

describe("calculateTeamStandings — a league round robin counts what is played (team leagues, Phase 3, part C)", () => {
  function board(result: string) {
    return { boardNumber: 1, whitePlayerId: "w", blackPlayerId: "b", result, whiteIsHome: true };
  }

  it("a league RR_TEAM reads rounds not completed and counts their decided matches only", async () => {
    setupDb({ teams: [makeTeam("t1", 1), makeTeam("t2", 2), makeTeam("t3", 3), makeTeam("t4", 4)] });
    mockedDb.tournament.findUnique.mockResolvedValue({
      type: "RR_TEAM",
      event: { kind: "LEAGUE_SEASON" },
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      sortingDisplay: "NATIONAL_RATING",
      pointsForBye: 1,
      matchPointsForBye: 2,
      boardCount: 1,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    mockedDb.round.findMany.mockResolvedValue([
      {
        roundNumber: 1,
        status: "IN_PROGRESS",
        teamPairings: [
          // Played: t1 beats t2.
          { homeTeamId: "t1", awayTeamId: "t2", homeScore: 1, awayScore: 0, boardPairings: [board("WHITE_WIN")] },
          // Postponed, still open: does not count.
          { homeTeamId: "t3", awayTeamId: "t4", homeScore: 0, awayScore: 0, boardPairings: [board("NOT_PLAYED")] },
        ],
      },
      {
        roundNumber: 2,
        status: "PAIRED",
        teamPairings: [
          // Round 2 played while round 1 waits: t3 beats t1.
          { homeTeamId: "t3", awayTeamId: "t1", homeScore: 1, awayScore: 0, boardPairings: [board("WHITE_WIN")] },
          { homeTeamId: "t2", awayTeamId: "t4", homeScore: 0, awayScore: 0, boardPairings: [board("NOT_PLAYED")] },
        ],
      },
    ] as unknown as never[]);
    const result = await calculateTeamStandings("t1");
    const where = (mockedDb.round.findMany.mock.calls[0][0] as { where: Record<string, unknown> }).where;
    expect(where.status).toEqual({ in: ["PAIRED", "IN_PROGRESS", "COMPLETED"] });
    const byTeam = Object.fromEntries(result.rows.map((r) => [r.teamId, r.matchPoints]));
    expect(byTeam).toEqual({ t1: 2, t2: 0, t3: 2, t4: 0 });
  });

  function leagueTournament(type: string, extra: Record<string, unknown> = {}) {
    mockedDb.tournament.findUnique.mockResolvedValue({
      type,
      event: { kind: "LEAGUE_SEASON" },
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      sortingDisplay: "NATIONAL_RATING",
      pointsForBye: 1,
      matchPointsForBye: 2,
      boardCount: 1,
      ...extra,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
  }
  const openRound = (stage: { pairingSystem: string } | null = null) => ({
    roundNumber: 1,
    status: "IN_PROGRESS",
    stage,
    teamPairings: [{ homeTeamId: "t1", awayTeamId: "t2", homeScore: 1, awayScore: 0, boardPairings: [board("WHITE_WIN")] }],
  });

  it.each(["SWISS_TEAM", "KNOCKOUT_TEAM"] as const)("a league %s keeps counting completed rounds only", async (type) => {
    setupDb();
    leagueTournament(type);
    mockedDb.round.findMany.mockResolvedValue([openRound()] as unknown as never[]);
    const result = await calculateTeamStandings("t1");
    expect(result.rows.every((r) => r.matchPoints === 0)).toBe(true);
  });

  it("keyed on the round's stage system (review finding 13): a knockout stage of a league round robin counts completed rounds only", async () => {
    setupDb();
    leagueTournament("RR_TEAM");
    mockedDb.round.findMany.mockResolvedValue([openRound({ pairingSystem: "KNOCKOUT_TEAM" })] as unknown as never[]);
    expect((await calculateTeamStandings("t1")).rows.every((r) => r.matchPoints === 0)).toBe(true);
    // …and a team round robin stage of a team knockout tournament counts what is played.
    leagueTournament("KNOCKOUT_TEAM");
    mockedDb.round.findMany.mockResolvedValue([openRound({ pairingSystem: "RR_TEAM" })] as unknown as never[]);
    const byTeam = Object.fromEntries((await calculateTeamStandings("t1")).rows.map((r) => [r.teamId, r.matchPoints]));
    expect(byTeam).toEqual({ t1: 2, t2: 0 });
  });

  it("a schedule generated before the squads (forfeit-only / boardless matches): an empty table (review finding 1)", async () => {
    setupDb({ teams: [makeTeam("t1", 1), makeTeam("t2", 2), makeTeam("t3", 3), makeTeam("t4", 4)] });
    leagueTournament("RR_TEAM");
    const forfeit = { boardNumber: 1, whitePlayerId: "w", blackPlayerId: null, result: "WHITE_WIN_FORFEIT", whiteIsHome: true };
    mockedDb.round.findMany.mockResolvedValue(
      [1, 2, 3].map((roundNumber) => ({
        roundNumber,
        status: "PAIRED",
        teamPairings: [
          { homeTeamId: "t1", awayTeamId: "t2", homeScore: 1, awayScore: 0, boardPairings: [forfeit] },
          { homeTeamId: "t3", awayTeamId: "t4", homeScore: 0, awayScore: 0, boardPairings: [] },
        ],
      })) as unknown as never[],
    );
    const result = await calculateTeamStandings("t1");
    expect(result.rows.every((r) => r.matchPoints === 0 && r.gamePoints === 0)).toBe(true);
  });

  it("manual-mode league round robin: a team whose match is still open gets no dummy in Buchholz / SB (review finding 4)", async () => {
    setupDb({
      teams: [makeTeam("t1", 1), makeTeam("t2", 2), makeTeam("t3", 3), makeTeam("t4", 4)],
      tiebreakConfigs: [{ tiebreakType: "TEAM_BUCHHOLZ", priority: 1 }],
    });
    leagueTournament("RR_TEAM", { rrMode: "manual" });
    mockedDb.round.findMany.mockResolvedValue([
      {
        roundNumber: 1,
        status: "COMPLETED",
        teamPairings: [
          { homeTeamId: "t1", awayTeamId: "t2", homeScore: 0, awayScore: 1, boardPairings: [board("BLACK_WIN")] },
          { homeTeamId: "t3", awayTeamId: "t4", homeScore: 1, awayScore: 0, boardPairings: [board("WHITE_WIN")] },
        ],
      },
      {
        roundNumber: 2,
        status: "IN_PROGRESS",
        teamPairings: [
          { homeTeamId: "t1", awayTeamId: "t3", homeScore: 1, awayScore: 0, boardPairings: [board("WHITE_WIN")] },
          // Postponed: t2 and t4 have no counted match in round 2 — not a requested bye.
          { homeTeamId: "t2", awayTeamId: "t4", homeScore: 0, awayScore: 0, boardPairings: [board("NOT_PLAYED")] },
        ],
      },
    ] as unknown as never[]);
    const rows = Object.fromEntries((await calculateTeamStandings("t1")).rows.map((r) => [r.teamId, r]));
    // t1, t2, t3 have 2 match points each. Buchholz of t2 = t1's 2 (its one
    // opponent so far) — no dummy for the open round (a requested bye would add
    // a dummy of 2) …
    expect(rows.t2.tiebreaks[0].value).toBe(2);
    // … and t2 is not credited a draw for it in its opponents' Buchholz: t1 = t2 + t3.
    expect(rows.t1.tiebreaks[0].value).toBe(4);
  });

  it("an RR_TEAM outside a league season keeps reading completed rounds only", async () => {
    setupDb();
    await calculateTeamStandings("t1");
    const where = (mockedDb.round.findMany.mock.calls[0][0] as { where: Record<string, unknown> }).where;
    expect(where.status).toBe("COMPLETED");
  });
});
