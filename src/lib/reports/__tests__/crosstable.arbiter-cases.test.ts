// Arbiter cases: the printed crosstable (src/lib/reports/crosstable.ts and the
// shaping in crosstable-rounds.ts). Small tournaments worked out by hand; every
// cell of the table is asserted.
import { describe, expect, it } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import {
  buildCrosstableMatrix,
  buildTeamCrosstableMatrix,
  type CrosstableRow,
  type TeamCrosstableRow,
} from "../crosstable";
import {
  crosstableReportRows,
  crosstableRoundsOf,
  teamCrosstableReportRows,
  teamCrosstableRoundsOf,
} from "../crosstable-rounds";

const H = "½";

type P = { playerId: string; name: string; rating: number; rank: number; score: number };
const pl = (id: string, rank: number, score: number, rating = 2000): P => ({
  playerId: id,
  name: `Player ${id}`,
  rating,
  rank,
  score,
});
const g = (w: string, b: string | null, result: GameResult) => ({
  whitePlayerId: w,
  blackPlayerId: b,
  result,
});

/** Each cell as the list of its symbols (null = the diagonal). */
function grid(rows: CrosstableRow[]): (string[] | null)[][] {
  return rows.map((r) => r.cells.map((c) => (c === null ? null : c.results.map((x) => x.score))));
}
function rounds(rows: CrosstableRow[]): (number[] | null)[][] {
  return rows.map((r) => r.cells.map((c) => (c === null ? null : c.results.map((x) => x.roundNumber))));
}

describe("single round robin, 4 players, 3 rounds", () => {
  // R1: A-D 1-0, B-C ½   R2: C-A 0-1, D-B 0-1 ff   R3: A-B ½, C-D 1-0
  // A 2½, B 2, C 1½, D 0
  const players = [pl("A", 1, 2.5), pl("B", 2, 2), pl("C", 3, 1.5), pl("D", 4, 0)];
  const rr = [
    { roundNumber: 1, pairings: [g("A", "D", "WHITE_WIN"), g("B", "C", "DRAW")] },
    { roundNumber: 2, pairings: [g("C", "A", "BLACK_WIN"), g("D", "B", "BLACK_WIN_FORFEIT")] },
    { roundNumber: 3, pairings: [g("A", "B", "DRAW"), g("C", "D", "WHITE_WIN")] },
  ];
  const rows = buildCrosstableMatrix(players, rr);

  it("prints every cell as the arbiter wrote it down", () => {
    expect(grid(rows)).toEqual([
      [null, [H], ["1"], ["1"]],
      [[H], null, [H], ["+"]],
      [["0"], [H], null, ["1"]],
      [["0"], ["-"], ["0"], null],
    ]);
  });

  it("each cell carries the round it was played in", () => {
    expect(rounds(rows)).toEqual([
      [null, [3], [2], [1]],
      [[3], null, [1], [2]],
      [[2], [1], null, [3]],
      [[1], [2], [3], null],
    ]);
  });

  it("keeps the header columns of the standings row (rank, score, rating, name)", () => {
    expect(rows.map((r) => [r.rank, r.score, r.name, r.rating])).toEqual([
      [1, 2.5, "Player A", 2000],
      [2, 2, "Player B", 2000],
      [3, 1.5, "Player C", 2000],
      [4, 0, "Player D", 2000],
    ]);
  });

  it("the cells of each row add up to the row's score (no byes in a 4-player round robin)", () => {
    const value: Record<string, number> = { "1": 1, "+": 1, [H]: 0.5, "0": 0, "-": 0 };
    for (const r of rows) {
      const sum = r.cells.flatMap((c) => c?.results ?? []).reduce((s, x) => s + value[x.score], 0);
      expect(sum, r.playerId).toBe(r.score);
    }
  });

  it("is antisymmetric: (i,j) and (j,i) hold the same rounds", () => {
    for (let i = 0; i < rows.length; i++) {
      for (let j = 0; j < rows.length; j++) {
        if (i === j) continue;
        expect(rows[i].cells[j]!.results.map((x) => x.roundNumber)).toEqual(
          rows[j].cells[i]!.results.map((x) => x.roundNumber),
        );
      }
    }
  });
});

describe("double round robin (each pair meets twice, colours reversed)", () => {
  const players = [pl("A", 1, 3), pl("B", 2, 2), pl("C", 3, 1)];
  // 3 players → one bye per round. 6 rounds.
  const drr = [
    { roundNumber: 1, pairings: [g("A", "B", "WHITE_WIN"), g("C", null, "BYE")] },
    { roundNumber: 2, pairings: [g("C", "A", "DRAW"), g("B", null, "BYE")] },
    { roundNumber: 3, pairings: [g("B", "C", "WHITE_WIN"), g("A", null, "BYE")] },
    { roundNumber: 4, pairings: [g("B", "A", "WHITE_WIN"), g("C", null, "BYE")] },
    { roundNumber: 5, pairings: [g("A", "C", "DRAW"), g("B", null, "BYE")] },
    { roundNumber: 6, pairings: [g("C", "B", "BLACK_WIN_FORFEIT"), g("A", null, "BYE")] },
  ];
  const rows = buildCrosstableMatrix(players, drr);

  it("prints both games of a pair in one cell, first leg first", () => {
    expect(grid(rows)).toEqual([
      [null, ["1", "0"], [H, H]],
      [["0", "1"], null, ["1", "+"]],
      [[H, H], ["0", "-"], null],
    ]);
    expect(rounds(rows)[0][1]).toEqual([1, 4]);
    expect(rounds(rows)[1][2]).toEqual([3, 6]);
  });

  it("never prints a bye in the table (no opponent column for it)", () => {
    for (const r of rows) {
      const total = r.cells.reduce((n, c) => n + (c?.results.length ?? 0), 0);
      expect(total, r.playerId).toBe(4);
    }
  });

  it("a round given out of order is appended in input order (the loaders sort by round number)", () => {
    const shuffled = buildCrosstableMatrix(players, [drr[3], drr[0]]);
    expect(shuffled[0].cells[1]!.results).toEqual([
      { score: "0", roundNumber: 4 },
      { score: "1", roundNumber: 1 },
    ]);
  });
});

describe("Swiss, 5 players: byes, forfeits, unplayed, withdrawn", () => {
  // R1: A-B 1-0, C-D ½, E bye
  // R2: D-A 0-1, E-C NOT_PLAYED (pending entered round), B bye(½)
  // R3: A-E double forfeit, B-D ½ff, C zero-point bye
  const players = [pl("A", 1, 2), pl("B", 2, 1), pl("C", 3, 0.5), pl("D", 4, 1), pl("E", 5, 1)];
  const sw = [
    { roundNumber: 1, pairings: [g("A", "B", "WHITE_WIN"), g("C", "D", "DRAW"), g("E", null, "BYE")] },
    { roundNumber: 2, pairings: [g("D", "A", "BLACK_WIN"), g("E", "C", "NOT_PLAYED"), g("B", null, "HALF_POINT_BYE")] },
    { roundNumber: 3, pairings: [g("A", "E", "DOUBLE_FORFEIT"), g("B", "D", "DRAW_FORFEIT"), g("C", null, "ZERO_POINT_BYE")] },
  ];
  const rows = buildCrosstableMatrix(players, sw);

  it("prints every cell", () => {
    expect(grid(rows)).toEqual([
      [null, ["1"], [], ["1"], ["-"]],
      [["0"], null, [], [`${H}ff`], []],
      [[], [], null, [H], [""]],
      [["0"], [`${H}ff`], [H], null, []],
      [["-"], [], [""], [], null],
    ]);
  });

  it("an unplayed (NOT_PLAYED) game still marks the pair as paired, with an empty symbol", () => {
    expect(rows[2].cells[4]!.results).toEqual([{ score: "", roundNumber: 2 }]);
    expect(rows[4].cells[2]!.results).toEqual([{ score: "", roundNumber: 2 }]);
  });

  it("a player who withdrew before round 1 and is not in the standings is simply absent", () => {
    const withGhost = buildCrosstableMatrix(players, [
      { roundNumber: 1, pairings: [g("A", "GHOST", "WHITE_WIN_FORFEIT")] },
    ]);
    expect(withGhost).toHaveLength(5);
    expect(withGhost.flatMap((r) => r.cells.flatMap((c) => c?.results ?? []))).toEqual([]);
  });

  it("a withdrawn player kept in the standings keeps the games he played", () => {
    const rows2 = buildCrosstableMatrix(
      [pl("A", 1, 1), pl("W", 2, 0)],
      [
        { roundNumber: 1, pairings: [g("A", "W", "WHITE_WIN")] },
        { roundNumber: 2, pairings: [g("W", null, "ZERO_POINT_BYE"), g("A", null, "BYE")] },
      ],
    );
    expect(grid(rows2)).toEqual([
      [null, ["1"]],
      [["0"], null],
    ]);
  });
});

describe("degenerate tables", () => {
  it("two players, one round: a 2×2 table", () => {
    const rows = buildCrosstableMatrix([pl("A", 1, 1), pl("B", 2, 0)], [
      { roundNumber: 1, pairings: [g("B", "A", "BLACK_WIN")] },
    ]);
    expect(grid(rows)).toEqual([
      [null, ["1"]],
      [["0"], null],
    ]);
  });

  it("zero completed rounds: every off-diagonal cell is empty, the diagonal null", () => {
    const rows = buildCrosstableMatrix([pl("A", 1, 0), pl("B", 1, 0), pl("C", 1, 0)], []);
    expect(grid(rows)).toEqual([
      [null, [], []],
      [[], null, []],
      [[], [], null],
    ]);
  });

  it("a round with no pairings at all changes nothing", () => {
    const rows = buildCrosstableMatrix([pl("A", 1, 0), pl("B", 1, 0)], [{ roundNumber: 1, pairings: [] }]);
    expect(grid(rows)).toEqual([
      [null, []],
      [[], null],
    ]);
  });

  it("shared ranks (all tied) keep the standings order and the shared rank", () => {
    const rows = buildCrosstableMatrix([pl("X", 1, 1), pl("Y", 1, 1)], [
      { roundNumber: 1, pairings: [g("X", "Y", "DRAW")] },
      { roundNumber: 2, pairings: [g("Y", "X", "DRAW")] },
    ]);
    expect(rows.map((r) => [r.playerId, r.rank])).toEqual([
      ["X", 1],
      ["Y", 1],
    ]);
    expect(grid(rows)).toEqual([
      [null, [H, H]],
      [[H, H], null],
    ]);
  });

  it("names with umlauts, RTL text and great length are passed through untouched", () => {
    const names = ["Jürgen Müßig-Öztürk", "محمد", "X".repeat(300)];
    const rows = buildCrosstableMatrix(
      names.map((name, i) => ({ playerId: `p${i}`, name, rating: 0, rank: i + 1, score: 0 })),
      [],
    );
    expect(rows.map((r) => r.name)).toEqual(names);
  });

  it("an unrated player keeps rating 0 in the table", () => {
    expect(buildCrosstableMatrix([pl("A", 1, 0, 0)], [])[0].rating).toBe(0);
  });

  it("a 500-player table is square with exactly one null per row on the diagonal", () => {
    const many = Array.from({ length: 500 }, (_, i) => pl(`p${i}`, i + 1, 0));
    const rows = buildCrosstableMatrix(many, []);
    expect(rows).toHaveLength(500);
    rows.forEach((r, i) => {
      expect(r.cells).toHaveLength(500);
      expect(r.cells.findIndex((c) => c === null)).toBe(i);
      expect(r.cells.filter((c) => c === null)).toHaveLength(1);
    });
  });

  it("two rows never share one cell object (a write to one cell does not leak)", () => {
    const rows = buildCrosstableMatrix([pl("A", 1, 0), pl("B", 2, 0), pl("C", 3, 0)], []);
    expect(rows[0].cells[1]).not.toBe(rows[1].cells[0]);
    expect(rows[0].cells[1]).not.toBe(rows[0].cells[2]);
  });
});

// ─── Team crosstable ────────────────────────────────────────────────────────

type T = { teamId: string; name: string; rank: number; matchPoints: number; gamePoints: number };
const tm = (id: string, rank: number, mp: number, gp: number): T => ({
  teamId: id,
  name: `Team ${id}`,
  rank,
  matchPoints: mp,
  gamePoints: gp,
});
const tp = (h: string, a: string | null, hs: number, as: number) => ({
  homeTeamId: h,
  awayTeamId: a,
  homeScore: hs,
  awayScore: as,
});
function tgrid(rows: TeamCrosstableRow[]): (string[] | null)[][] {
  return rows.map((r) =>
    r.cells.map((c) => (c === null ? null : c.results.map((x) => `${x.homeScore}:${x.awayScore}`))),
  );
}

describe("team round robin, 3 teams on 4 boards with a bye each round", () => {
  // R1: A-B 3:1, C bye   R2: C-A 2:2, B bye   R3: B-C 0.5:3.5, A bye
  const teams = [tm("A", 1, 3, 5), tm("C", 2, 3, 5.5), tm("B", 3, 0, 1.5)];
  const rr = [
    { roundNumber: 1, teamPairings: [tp("A", "B", 3, 1), tp("C", null, 0, 0)] },
    { roundNumber: 2, teamPairings: [tp("C", "A", 2, 2), tp("B", null, 0, 0)] },
    { roundNumber: 3, teamPairings: [tp("B", "C", 0.5, 3.5), tp("A", null, 0, 0)] },
  ];
  const rows = buildTeamCrosstableMatrix(teams, rr);

  it("shows each match from the row team's side (own board points first)", () => {
    // columns in standings order A, C, B
    expect(tgrid(rows)).toEqual([
      [null, ["2:2"], ["3:1"]],
      [["2:2"], null, ["3.5:0.5"]],
      [["1:3"], ["0.5:3.5"], null],
    ]);
  });

  it("board points of both sides of a cell add up to the board count (4)", () => {
    for (const r of rows) {
      for (const c of r.cells) {
        for (const x of c?.results ?? []) expect(x.homeScore + x.awayScore).toBe(4);
      }
    }
  });

  it("keeps the match and board point columns of the standings", () => {
    expect(rows.map((r) => [r.teamId, r.rank, r.matchPoints, r.gamePoints])).toEqual([
      ["A", 1, 3, 5],
      ["C", 2, 3, 5.5],
      ["B", 3, 0, 1.5],
    ]);
  });
});

describe("team crosstable corner cases", () => {
  it("a double round robin prints both matches in one cell, in round order", () => {
    const rows = buildTeamCrosstableMatrix([tm("A", 1, 2, 5), tm("B", 2, 2, 3)], [
      { roundNumber: 1, teamPairings: [tp("A", "B", 4, 0)] },
      { roundNumber: 2, teamPairings: [tp("B", "A", 3, 1)] },
    ]);
    expect(tgrid(rows)).toEqual([
      [null, ["4:0", "1:3"]],
      [["0:4", "3:1"], null],
    ]);
  });

  it("a match lost by forfeit on every board (0:4) is still a match with the opponent", () => {
    const rows = buildTeamCrosstableMatrix([tm("A", 1, 2, 4), tm("B", 2, 0, 0)], [
      { roundNumber: 1, teamPairings: [tp("B", "A", 0, 4)] },
    ]);
    expect(tgrid(rows)).toEqual([
      [null, ["4:0"]],
      [["0:4"], null],
    ]);
  });

  it("a team short of boards: uneven board totals are shown as stored", () => {
    // 6 boards, away team brought 4 → 2 boards lost by default on its side
    const rows = buildTeamCrosstableMatrix([tm("A", 1, 2, 4.5), tm("B", 2, 0, 1.5)], [
      { roundNumber: 1, teamPairings: [tp("A", "B", 4.5, 1.5)] },
    ]);
    expect(rows[1].cells[0]!.results).toEqual([{ homeScore: 1.5, awayScore: 4.5, roundNumber: 1 }]);
  });

  it("a match against a team that is not in the standings leaves both rows empty", () => {
    const rows = buildTeamCrosstableMatrix([tm("A", 1, 0, 0), tm("B", 2, 0, 0)], [
      { roundNumber: 1, teamPairings: [tp("A", "GONE", 2, 2), tp("GONE", "B", 1, 3)] },
    ]);
    expect(tgrid(rows)).toEqual([
      [null, []],
      [[], null],
    ]);
  });

  it("zero teams: an empty table", () => {
    expect(buildTeamCrosstableMatrix([], [{ roundNumber: 1, teamPairings: [tp("A", "B", 1, 1)] }])).toEqual([]);
  });
});

// ─── crosstable-rounds shaping (shared by the page and Excel) ──────────────

describe("crosstableRoundsOf / crosstableReportRows", () => {
  it("drops every extra column a round query carries and keeps the round order", () => {
    const shaped = crosstableRoundsOf([
      {
        roundNumber: 2,
        pairings: [{ whitePlayerId: "a", blackPlayerId: "b", result: "DRAW" as GameResult }],
      },
      { roundNumber: 1, pairings: [] },
    ]);
    expect(shaped).toEqual([
      { roundNumber: 2, pairings: [{ whitePlayerId: "a", blackPlayerId: "b", result: "DRAW" }] },
      { roundNumber: 1, pairings: [] },
    ]);
  });

  it("does not hand out the caller's pairing objects (Excel and page cannot mutate each other)", () => {
    const pairing = { whitePlayerId: "a", blackPlayerId: null, result: "BYE" as GameResult };
    const shaped = crosstableRoundsOf([{ roundNumber: 1, pairings: [pairing] }]);
    expect(shaped[0].pairings[0]).not.toBe(pairing);
    expect(shaped[0].pairings[0]).toEqual(pairing);
  });

  it("builds the matrix in standings order from slim standings rows", () => {
    const rows = crosstableReportRows(
      [
        { playerId: "b", name: "B", rating: 1500, rank: 1, score: 1 },
        { playerId: "a", name: "A", rating: 1600, rank: 2, score: 0 },
      ],
      [{ roundNumber: 1, pairings: [g("a", "b", "BLACK_WIN")] }],
    );
    expect(rows.map((r) => r.playerId)).toEqual(["b", "a"]);
    expect(grid(rows)).toEqual([
      [null, ["1"]],
      [["0"], null],
    ]);
  });

  it("team shaping keeps scores, home and away; the team report rows follow standings order", () => {
    const shaped = teamCrosstableRoundsOf([
      { roundNumber: 1, teamPairings: [{ homeTeamId: "x", awayTeamId: "y", homeScore: 2.5, awayScore: 1.5 }] },
    ]);
    const rows = teamCrosstableReportRows(
      [
        { teamId: "y", name: "Y", rank: 1, matchPoints: 0, gamePoints: 1.5 },
        { teamId: "x", name: "X", rank: 2, matchPoints: 2, gamePoints: 2.5 },
      ],
      shaped,
    );
    expect(tgrid(rows)).toEqual([
      [null, ["1.5:2.5"]],
      [["2.5:1.5"], null],
    ]);
  });
});
