// src/lib/reports/__tests__/progress.test.ts
import { describe, it, expect } from "vitest";
import type { GameResult, PairingsAccordingTo } from "@/generated/prisma/client";
import {
  buildProgressTable,
  buildTeamProgressTable,
  formatProgressCell,
  formatProgressPoints,
  formatTeamProgressCell,
  type ProgressPlayerInput,
} from "../progress";
import { buildContext } from "@/lib/tiebreak/context";
import { buildTeamContext } from "@/lib/tiebreak/team-context";
import type { PlayerData, RoundData } from "@/lib/tiebreak/types";
import type { TeamData, TeamRoundData } from "@/lib/tiebreak/team-types";

const COLORS = { white: "w", black: "s" };

type Pairing = { whitePlayerId: string; blackPlayerId: string | null; result: GameResult };
type Round = { roundNumber: number; scheduled?: boolean; pairings: Pairing[] };

function player(
  playerId: string,
  rank: number,
  score: number,
  extra: Partial<ProgressPlayerInput> = {},
): ProgressPlayerInput {
  return { playerId, name: playerId.toUpperCase(), rating: 2000, rank, score, ...extra };
}

/** The standings engine's own score fold — the oracle every cumulative must match. */
function contextScores(
  players: ProgressPlayerInput[],
  rounds: Round[],
  pairingsAccordingTo: PairingsAccordingTo = "GAME_POINTS_1_HALF_0",
): Map<string, number> {
  const data: PlayerData[] = players.map((p, i) => ({
    id: p.playerId,
    name: p.name,
    ratingNational: 0,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank: i + 1,
    rankCorrection: null,
    pointsAdd: p.pointsAdd ?? null,
    dwzIndex: null,
    birthDate: null,
    active: !p.withdrawn,
  }));
  const ctx = buildContext(data, rounds as RoundData[], {
    pairingsAccordingTo,
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
  });
  return ctx.playerScores;
}

describe("buildProgressTable — basic layout", () => {
  // Standings order: A (2), B (2), C (1.5), D (0.5)
  const players = [player("a", 1, 2), player("b", 2, 2), player("c", 3, 1.5), player("d", 4, 0.5)];
  const rounds: Round[] = [
    {
      roundNumber: 1,
      pairings: [
        { whitePlayerId: "a", blackPlayerId: "d", result: "WHITE_WIN" },
        { whitePlayerId: "c", blackPlayerId: "b", result: "BLACK_WIN" },
      ],
    },
    {
      roundNumber: 2,
      pairings: [
        { whitePlayerId: "b", blackPlayerId: "a", result: "DRAW" },
        { whitePlayerId: "d", blackPlayerId: "c", result: "BLACK_WIN" },
      ],
    },
    {
      roundNumber: 3,
      pairings: [
        { whitePlayerId: "c", blackPlayerId: "a", result: "DRAW" },
        { whitePlayerId: "b", blackPlayerId: "d", result: "DRAW" },
      ],
    },
  ];

  it("keeps standings order and assigns 1-based positions", () => {
    const table = buildProgressTable(players, rounds);
    expect(table.rows.map((r) => r.playerId)).toEqual(["a", "b", "c", "d"]);
    expect(table.rows.map((r) => r.position)).toEqual([1, 2, 3, 4]);
    expect(table.roundNumbers).toEqual([1, 2, 3]);
  });

  it("one cell per round with opponent position, colour, result and running score", () => {
    const table = buildProgressTable(players, rounds);
    const a = table.rows[0];
    expect(a.cells).toHaveLength(3);
    expect(a.cells[0]).toMatchObject({
      roundNumber: 1,
      kind: "game",
      opponentId: "d",
      opponentPosition: 4,
      color: "white",
      result: "1",
      points: 1,
      cumulative: 1,
    });
    expect(a.cells[1]).toMatchObject({
      opponentPosition: 2,
      color: "black",
      result: "½",
      points: 0.5,
      cumulative: 1.5,
    });
    expect(a.cells[2]).toMatchObject({ opponentPosition: 3, color: "black", cumulative: 2 });

    const d = table.rows[3];
    expect(d.cells.map((c) => c.result)).toEqual(["0", "0", "½"]);
    expect(d.cells.map((c) => c.cumulative)).toEqual([0, 0, 0.5]);
  });

  it("last cumulative equals the standings score for every row", () => {
    const table = buildProgressTable(players, rounds);
    for (const row of table.rows) {
      expect(row.cells[row.cells.length - 1].cumulative).toBe(row.score);
    }
  });

  it("formats cells SwissChess-style with localized colour letters", () => {
    const table = buildProgressTable(players, rounds);
    expect(table.rows[0].cells.map((c) => formatProgressCell(c, COLORS))).toEqual([
      "4w1",
      "2s½",
      "3s½",
    ]);
    expect(formatProgressCell(table.rows[0].cells[0], { white: "w", black: "b" })).toBe("4w1");
    expect(formatProgressCell(table.rows[1].cells[1], { white: "w", black: "b" })).toBe("1w½");
  });

  it("references the row position, not a shared rank, when ranks are tied", () => {
    const tied = [player("a", 1, 1), player("b", 1, 1)];
    const table = buildProgressTable(tied, [
      { roundNumber: 1, pairings: [{ whitePlayerId: "a", blackPlayerId: "b", result: "DRAW" }] },
    ]);
    expect(table.rows.map((r) => r.position)).toEqual([1, 2]);
    expect(table.rows[0].cells[0].opponentPosition).toBe(2);
    expect(table.rows[1].cells[0].opponentPosition).toBe(1);
    expect(table.rows.map((r) => r.rank)).toEqual([1, 1]);
  });

  it("sorts rounds by round number regardless of input order", () => {
    const table = buildProgressTable(players, [rounds[2], rounds[0], rounds[1]]);
    expect(table.roundNumbers).toEqual([1, 2, 3]);
    expect(table.rows[0].cells.map((c) => c.cumulative)).toEqual([1, 1.5, 2]);
  });

  it("returns empty cells when there are no completed rounds", () => {
    const table = buildProgressTable(players, []);
    expect(table.roundNumbers).toEqual([]);
    expect(table.rows.every((r) => r.cells.length === 0)).toBe(true);
  });
});

describe("buildProgressTable — byes, forfeits and unplayed rounds", () => {
  const players = [player("a", 1, 2), player("b", 2, 1.5), player("c", 3, 0), player("d", 4, 0)];

  it("renders byes without opponent using the compact bye symbol", () => {
    const rounds: Round[] = [
      { roundNumber: 1, pairings: [{ whitePlayerId: "a", blackPlayerId: null, result: "BYE" }] },
      { roundNumber: 2, pairings: [{ whitePlayerId: "a", blackPlayerId: null, result: "HALF_POINT_BYE" }] },
      { roundNumber: 3, pairings: [{ whitePlayerId: "a", blackPlayerId: null, result: "ZERO_POINT_BYE" }] },
    ];
    const table = buildProgressTable([player("a", 1, 1.5)], rounds);
    const cells = table.rows[0].cells;
    expect(cells.map((c) => c.kind)).toEqual(["bye", "bye", "bye"]);
    expect(cells.every((c) => c.opponentPosition === null && c.color === null)).toBe(true);
    expect(cells.map((c) => formatProgressCell(c, COLORS))).toEqual(["+", "½", "-"]);
    expect(cells.map((c) => c.cumulative)).toEqual([1, 1.5, 1.5]);
  });

  it("forfeits show the opponent position and the forfeit symbol, no colour", () => {
    const rounds: Round[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "a", blackPlayerId: "c", result: "WHITE_WIN_FORFEIT" },
          { whitePlayerId: "d", blackPlayerId: "b", result: "BLACK_WIN_FORFEIT" },
        ],
      },
      {
        roundNumber: 2,
        pairings: [
          { whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN" },
          { whitePlayerId: "c", blackPlayerId: "d", result: "DOUBLE_FORFEIT" },
        ],
      },
    ];
    const table = buildProgressTable(players, rounds);
    const [a, b, c, d] = table.rows;
    expect(a.cells[0]).toMatchObject({ kind: "forfeit", opponentPosition: 3, result: "+", points: 1 });
    expect(formatProgressCell(a.cells[0], COLORS)).toBe("3+");
    expect(formatProgressCell(c.cells[0], COLORS)).toBe("1-");
    expect(formatProgressCell(b.cells[0], COLORS)).toBe("4+");
    expect(formatProgressCell(d.cells[0], COLORS)).toBe("2-");
    expect(formatProgressCell(c.cells[1], COLORS)).toBe("4-");
    expect(formatProgressCell(d.cells[1], COLORS)).toBe("3-");
    expect(c.cells[1].points).toBe(0);
    expect(a.cells.map((x) => x.cumulative)).toEqual([1, 2]);
  });

  it("a forfeit draw (kampfloses Remis) is a forfeit cell worth ½ to each side, no colour", () => {
    const rounds: Round[] = [
      {
        roundNumber: 1,
        pairings: [{ whitePlayerId: "a", blackPlayerId: "c", result: "DRAW_FORFEIT" }],
      },
    ];
    const table = buildProgressTable(players, rounds);
    const [a, , c] = table.rows;
    expect(a.cells[0]).toMatchObject({ kind: "forfeit", opponentPosition: 3, color: "white", points: 0.5 });
    expect(c.cells[0]).toMatchObject({ kind: "forfeit", opponentPosition: 1, points: 0.5 });
    expect(formatProgressCell(a.cells[0], COLORS)).toBe("3½ff");
    expect(formatProgressCell(c.cells[0], COLORS)).toBe("1½ff");
  });

  it("a player without a pairing in a round gets an empty cell that carries the score forward", () => {
    const rounds: Round[] = [
      { roundNumber: 1, pairings: [{ whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN" }] },
      { roundNumber: 2, pairings: [{ whitePlayerId: "c", blackPlayerId: "d", result: "DRAW" }] },
    ];
    const table = buildProgressTable(players, rounds);
    const a = table.rows[0];
    expect(a.cells[1]).toMatchObject({
      roundNumber: 2,
      kind: "absent",
      opponentId: null,
      opponentPosition: null,
      color: null,
      result: "",
      points: 0,
      cumulative: 1,
    });
    expect(formatProgressCell(a.cells[1], COLORS)).toBe("");
  });

  it("an opponent outside the table (e.g. stage roster) has no position", () => {
    const rounds: Round[] = [
      { roundNumber: 1, pairings: [{ whitePlayerId: "a", blackPlayerId: "ghost", result: "BLACK_WIN" }] },
    ];
    const table = buildProgressTable([player("a", 1, 0)], rounds);
    expect(table.rows[0].cells[0]).toMatchObject({
      kind: "game",
      opponentId: "ghost",
      opponentPosition: null,
      color: "white",
      result: "0",
    });
    expect(formatProgressCell(table.rows[0].cells[0], COLORS)).toBe("w0");
  });
});

describe("buildProgressTable — agreement with the standings score", () => {
  it("starts from pointsAdd so the running total matches the standings score", () => {
    const players = [player("a", 1, 3.5, { pointsAdd: 2 }), player("b", 2, 0.5, { pointsAdd: 0.5 })];
    const rounds: Round[] = [
      { roundNumber: 1, pairings: [{ whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN" }] },
      { roundNumber: 2, pairings: [{ whitePlayerId: "b", blackPlayerId: "a", result: "DRAW" }] },
    ];
    const table = buildProgressTable(players, rounds);
    expect(table.rows[0].cells.map((c) => c.cumulative)).toEqual([3, 3.5]);
    expect(table.rows[1].cells.map((c) => c.cumulative)).toEqual([0.5, 1]);
    const oracle = contextScores(players, rounds);
    expect(table.rows[0].cells[1].cumulative).toBe(oracle.get("a"));
    expect(table.rows[1].cells[1].cumulative).toBe(oracle.get("b"));
  });

  it.each<PairingsAccordingTo>(["MATCH_POINTS_2_1_0", "GAME_POINTS_3_1_0"])(
    "uses the tournament points system (%s)",
    (system) => {
      const players = [player("a", 1, 0), player("b", 2, 0), player("c", 3, 0)];
      const rounds: Round[] = [
        {
          roundNumber: 1,
          pairings: [
            { whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN" },
            { whitePlayerId: "c", blackPlayerId: null, result: "BYE" },
          ],
        },
        {
          roundNumber: 2,
          pairings: [
            { whitePlayerId: "c", blackPlayerId: "a", result: "DRAW" },
            { whitePlayerId: "b", blackPlayerId: null, result: "HALF_POINT_BYE" },
          ],
        },
      ];
      const table = buildProgressTable(players, rounds, { pairingsAccordingTo: system });
      const win = system === "MATCH_POINTS_2_1_0" ? 2 : 3;
      const draw = 1;
      expect(table.rows[0].cells.map((c) => c.points)).toEqual([win, draw]);
      expect(table.rows[2].cells.map((c) => c.points)).toEqual([win, draw]);
      // Result symbols stay chess-notation regardless of the points system.
      expect(table.rows[0].cells.map((c) => c.result)).toEqual(["1", "½"]);
      const oracle = contextScores(players, rounds, system);
      for (const row of table.rows) {
        expect(row.cells[row.cells.length - 1].cumulative).toBe(oracle.get(row.playerId));
      }
    },
  );

  it("a withdrawn player keeps games and earlier byes; a scheduled bye after the withdrawal credits nothing", () => {
    const players = [
      player("a", 1, 2),
      player("w", 2, 1, { withdrawn: true }),
      player("c", 3, 0),
    ];
    // A round-robin schedule: w played round 1, lost round 2 by forfeit (not
    // there) and holds the schedule's bye in round 3, after the withdrawal.
    const rounds: Round[] = [
      {
        roundNumber: 1,
        scheduled: true,
        pairings: [
          { whitePlayerId: "w", blackPlayerId: "c", result: "WHITE_WIN" },
          { whitePlayerId: "a", blackPlayerId: null, result: "BYE" },
        ],
      },
      {
        roundNumber: 2,
        scheduled: true,
        pairings: [
          { whitePlayerId: "w", blackPlayerId: "a", result: "BLACK_WIN_FORFEIT" },
          { whitePlayerId: "c", blackPlayerId: null, result: "ZERO_POINT_BYE" },
        ],
      },
      {
        roundNumber: 3,
        scheduled: true,
        pairings: [
          { whitePlayerId: "w", blackPlayerId: null, result: "BYE" },
          { whitePlayerId: "a", blackPlayerId: "c", result: "WHITE_WIN_FORFEIT" },
        ],
      },
    ];
    const table = buildProgressTable(players, rounds);
    const w = table.rows[1];
    expect(w.withdrawn).toBe(true);
    expect(w.cells.map((c) => c.points)).toEqual([1, 0, 0]);
    expect(w.cells.map((c) => c.cumulative)).toEqual([1, 1, 1]);
    // The recorded result is still shown — only the credit is suppressed.
    expect(formatProgressCell(w.cells[2], COLORS)).toBe("+");
    const oracle = contextScores(players, rounds);
    for (const row of table.rows) {
      expect(row.cells[row.cells.length - 1].cumulative).toBe(oracle.get(row.playerId));
    }

    // Rounds paired one at a time (Swiss): a withdrawn player was never paired
    // after the withdrawal, so the bye of round 3 dates from before it and
    // counts (FINDING-22).
    const swiss = rounds.map(({ scheduled: _scheduled, ...r }) => r);
    const swissTable = buildProgressTable(players, swiss);
    expect(swissTable.rows[1].cells.map((c) => c.points)).toEqual([1, 0, 1]);
    const swissOracle = contextScores(players, swiss);
    for (const row of swissTable.rows) {
      expect(row.cells[row.cells.length - 1].cumulative).toBe(swissOracle.get(row.playerId));
    }
  });

  it("matches buildContext for a randomized field across all points systems", () => {
    const results: GameResult[] = [
      "WHITE_WIN",
      "BLACK_WIN",
      "DRAW",
      "WHITE_WIN_FORFEIT",
      "BLACK_WIN_FORFEIT",
      "DOUBLE_FORFEIT",
      "NOT_PLAYED",
    ];
    const byes: GameResult[] = ["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"];
    let seed = 42;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    const ids = Array.from({ length: 9 }, (_, i) => `p${i}`);
    const players = ids.map((id, i) =>
      player(id, i + 1, 0, {
        pointsAdd: i % 4 === 0 ? 0.5 : null,
        withdrawn: i % 5 === 3,
      }),
    );
    const rounds: Round[] = [];
    for (let r = 1; r <= 7; r++) {
      const shuffled = [...ids].sort(() => rand(3) - 1);
      const pairings: Pairing[] = [];
      // Leave one player unpaired every third round to cover "absent".
      const field = r % 3 === 0 ? shuffled.slice(1) : shuffled;
      for (let i = 0; i + 1 < field.length; i += 2) {
        pairings.push({
          whitePlayerId: field[i],
          blackPlayerId: field[i + 1],
          result: results[rand(results.length)],
        });
      }
      if (field.length % 2 === 1) {
        pairings.push({
          whitePlayerId: field[field.length - 1],
          blackPlayerId: null,
          result: byes[rand(byes.length)],
        });
      }
      rounds.push({ roundNumber: r, pairings });
    }

    for (const system of [
      "GAME_POINTS_1_HALF_0",
      "MATCH_POINTS_2_1_0",
      "GAME_POINTS_3_1_0",
    ] as PairingsAccordingTo[]) {
      const oracle = contextScores(players, rounds, system);
      const table = buildProgressTable(players, rounds, { pairingsAccordingTo: system });
      for (const row of table.rows) {
        expect(row.cells).toHaveLength(7);
        expect(row.cells[6].cumulative).toBeCloseTo(oracle.get(row.playerId)!, 10);
        // Each prefix equals the oracle on the truncated round list.
        for (let k = 0; k < 7; k++) {
          const prefix = contextScores(players, rounds.slice(0, k + 1), system);
          expect(row.cells[k].cumulative).toBeCloseTo(prefix.get(row.playerId)!, 10);
        }
      }
    }
  });
});

describe("formatProgressPoints", () => {
  it("renders halves with the ½ glyph", () => {
    expect(formatProgressPoints(0)).toBe("0");
    expect(formatProgressPoints(0.5)).toBe("½");
    expect(formatProgressPoints(2)).toBe("2");
    expect(formatProgressPoints(2.5)).toBe("2½");
    expect(formatProgressPoints(-0.5)).toBe("-½");
  });

  it("falls back to decimals for other fractions", () => {
    expect(formatProgressPoints(1.25)).toBe("1.25");
  });
});

// ─── Team variant ─────────────────────────────────────────────────────────

type TeamPairing = {
  homeTeamId: string;
  awayTeamId: string | null;
  homeScore: number;
  awayScore: number;
  /** A score stored without board rows (the result shows the match was played). */
  boardPairings: [];
};
type TeamRound = { roundNumber: number; teamPairings: TeamPairing[] };

const teamSettings = (pairingsAccordingTo: PairingsAccordingTo = "MATCH_POINTS_2_1_0") => ({
  pairingsAccordingTo,
  matchPointsForBye: 2,
  pointsForBye: 0.5,
  boardCount: 4,
});

function teamOracle(
  teamIds: string[],
  rounds: TeamRound[],
  settings: ReturnType<typeof teamSettings>,
) {
  const teams: TeamData[] = teamIds.map((id, i) => ({
    id,
    name: id,
    shortName: null,
    startingRank: i + 1,
    averageRating: 0,
  }));
  const data: TeamRoundData[] = rounds.map((r) => ({
    roundNumber: r.roundNumber,
    teamPairings: r.teamPairings.map((tp) => ({ ...tp })),
  }));
  return buildTeamContext(teams, data, { ...settings, sortingDisplay: "NATIONAL_RATING" });
}

describe("buildTeamProgressTable", () => {
  const teams = [
    { teamId: "t1", name: "T1", rank: 1, matchPoints: 4, gamePoints: 6 },
    { teamId: "t2", name: "T2", rank: 2, matchPoints: 3, gamePoints: 5 },
    { teamId: "t3", name: "T3", rank: 3, matchPoints: 2, gamePoints: 4.5 },
  ];
  const rounds: TeamRound[] = [
    {
      roundNumber: 1,
      teamPairings: [
        { homeTeamId: "t1", awayTeamId: "t2", homeScore: 2.5, awayScore: 1.5, boardPairings: [] },
        { homeTeamId: "t3", awayTeamId: null, homeScore: 0, awayScore: 0, boardPairings: [] },
      ],
    },
    {
      roundNumber: 2,
      teamPairings: [
        { homeTeamId: "t2", awayTeamId: "t3", homeScore: 2, awayScore: 2, boardPairings: [] },
        { homeTeamId: "t1", awayTeamId: null, homeScore: 0, awayScore: 0, boardPairings: [] },
      ],
    },
  ];

  it("lists opponent position, own game points and running match points", () => {
    const table = buildTeamProgressTable(teams, rounds, teamSettings());
    expect(table.roundNumbers).toEqual([1, 2]);
    const [t1, t2, t3] = table.rows;
    expect(t1.position).toBe(1);
    expect(t1.cells[0]).toMatchObject({
      kind: "match",
      opponentId: "t2",
      opponentPosition: 2,
      gamePoints: 2.5,
      opponentGamePoints: 1.5,
      matchPoints: 2,
      cumulativeMatchPoints: 2,
      cumulativeGamePoints: 2.5,
    });
    expect(formatTeamProgressCell(t1.cells[0])).toBe("2 2½");
    expect(formatTeamProgressCell(t2.cells[1])).toBe("3 2");
    expect(t2.cells.map((c) => c.cumulativeMatchPoints)).toEqual([0, 1]);
    // Bye: configured match points + pointsForBye × boardCount game points.
    expect(t3.cells[0]).toMatchObject({
      kind: "bye",
      opponentPosition: null,
      matchPoints: 2,
      gamePoints: 2,
      cumulativeMatchPoints: 2,
    });
    expect(formatTeamProgressCell(t3.cells[0])).toBe("+");
  });

  it.each<PairingsAccordingTo>(["MATCH_POINTS_2_1_0", "GAME_POINTS_3_1_0", "GAME_POINTS_1_HALF_0"])(
    "cumulative match + game points equal buildTeamContext (%s)",
    (system) => {
      const settings = teamSettings(system);
      const table = buildTeamProgressTable(teams, rounds, settings);
      const ctx = teamOracle(["t1", "t2", "t3"], rounds, settings);
      for (const row of table.rows) {
        const last = row.cells[row.cells.length - 1];
        expect(last.cumulativeMatchPoints).toBe(ctx.teamMatchPoints.get(row.teamId));
        expect(last.cumulativeGamePoints).toBe(ctx.teamGamePoints.get(row.teamId));
      }
    },
  );

  it("a team not paired in a round carries its score forward in an empty cell", () => {
    const table = buildTeamProgressTable(teams, [rounds[0]], teamSettings());
    const t2Only = buildTeamProgressTable(
      teams,
      [
        rounds[0],
        {
          roundNumber: 2,
          teamPairings: [{ homeTeamId: "t1", awayTeamId: "t3", homeScore: 3, awayScore: 1, boardPairings: [] }],
        },
      ],
      teamSettings(),
    );
    expect(table.rows[1].cells).toHaveLength(1);
    expect(t2Only.rows[1].cells[1]).toMatchObject({
      kind: "absent",
      opponentPosition: null,
      matchPoints: 0,
      cumulativeMatchPoints: 0,
    });
    expect(formatTeamProgressCell(t2Only.rows[1].cells[1])).toBe("");
  });
});

describe("buildTeamProgressTable — a withdrawn team (open issues A14)", () => {
  const bd = (results: GameResult[]) =>
    results.map((result, i) => ({ boardNumber: i + 1, whitePlayerId: `w${i}`, blackPlayerId: `b${i}`, result, whiteIsHome: true }));
  // A team round robin: w draws round 1, does not come to round 2 (a forfeits
  // every board) and holds the schedule's bye in round 3, after the withdrawal.
  const rounds = [
    {
      roundNumber: 1,
      scheduled: true,
      teamPairings: [
        { homeTeamId: "w", awayTeamId: "c", homeScore: 2, awayScore: 2, boardPairings: bd(["DRAW", "DRAW", "DRAW", "DRAW"]) },
        { homeTeamId: "a", awayTeamId: null, homeScore: 2, awayScore: 0, boardPairings: [] },
      ],
    },
    {
      roundNumber: 2,
      scheduled: true,
      teamPairings: [
        {
          homeTeamId: "w",
          awayTeamId: "a",
          homeScore: 0,
          awayScore: 4,
          boardPairings: bd(["BLACK_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "BLACK_WIN_FORFEIT"]),
        },
        { homeTeamId: "c", awayTeamId: null, homeScore: 2, awayScore: 0, boardPairings: [] },
      ],
    },
    {
      roundNumber: 3,
      scheduled: true,
      teamPairings: [
        { homeTeamId: "w", awayTeamId: null, homeScore: 2, awayScore: 0, boardPairings: [] },
        { homeTeamId: "a", awayTeamId: "c", homeScore: 3, awayScore: 1, boardPairings: bd(["WHITE_WIN", "WHITE_WIN", "DRAW", "DRAW"]) },
      ],
    },
  ];
  const teams = [
    { teamId: "a", name: "A", rank: 1, matchPoints: 0, gamePoints: 0 },
    { teamId: "c", name: "C", rank: 2, matchPoints: 0, gamePoints: 0 },
    { teamId: "w", name: "W", rank: 3, matchPoints: 0, gamePoints: 0, withdrawn: true },
  ];

  function oracle(rs: typeof rounds, settings: ReturnType<typeof teamSettings>) {
    const data: TeamData[] = teams.map((t, i) => ({
      id: t.teamId,
      name: t.name,
      shortName: null,
      startingRank: i + 1,
      averageRating: 0,
      ...(t.withdrawn ? { withdrawn: true } : {}),
    }));
    return buildTeamContext(data, rs as TeamRoundData[], { ...settings, sortingDisplay: "NATIONAL_RATING" });
  }

  it.each<PairingsAccordingTo>(["MATCH_POINTS_2_1_0", "GAME_POINTS_1_HALF_0"])(
    "the bye after the withdrawal credits no match / board points; the cell still shows it (%s)",
    (system) => {
      const settings = teamSettings(system);
      const table = buildTeamProgressTable(teams, rounds, settings);
      const w = table.rows[2];
      expect(w.cells[2]).toMatchObject({ kind: "bye", matchPoints: 0, gamePoints: 0 });
      expect(formatTeamProgressCell(w.cells[2])).toBe("+");
      expect(w.cells.map((c) => c.cumulativeGamePoints)).toEqual([2, 2, 2]);
      const ctx = oracle(rounds, settings);
      expect(ctx.teamGamePoints.get("w")).toBe(2);
      for (const row of table.rows) {
        const last = row.cells[row.cells.length - 1];
        expect(last.cumulativeMatchPoints).toBe(ctx.teamMatchPoints.get(row.teamId));
        expect(last.cumulativeGamePoints).toBe(ctx.teamGamePoints.get(row.teamId));
      }
    },
  );

  it("the withdrawn team's row is marked withdrawn, as a withdrawn player's row is", () => {
    const table = buildTeamProgressTable(teams, rounds, teamSettings());
    expect(table.rows.map((r) => r.withdrawn)).toEqual([undefined, undefined, true]);
  });

  it("rounds paired one at a time (Swiss team): the bye counts", () => {
    const swiss = rounds.map(({ scheduled: _scheduled, ...r }) => r);
    const settings = teamSettings();
    const table = buildTeamProgressTable(teams, swiss, settings);
    expect(table.rows[2].cells[2]).toMatchObject({ kind: "bye", matchPoints: 2, gamePoints: 2 });
    const ctx = oracle(swiss as typeof rounds, settings);
    expect(ctx.teamMatchPoints.get("w")).toBe(1 + 0 + 2);
  });
});
