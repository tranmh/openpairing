import { describe, expect, it } from "vitest";
import { calculateWamGroupStandings, isGroupComplete, type WamStandingsInput } from "@/lib/wam/standings";
import type { GameResult } from "@/generated/prisma/client";

/**
 * One WAM group table, worked out by hand (FIDE C.07 tiebreaks inside the
 * group). Rounds are the merged schedule of every group: other groups'
 * pairings are in them too and must change nothing.
 */

type Row = { id: string; rating?: number; withdrawn?: boolean; pointsAdd?: number | null };

function players(rows: Row[]) {
  return rows.map((r, i) => ({
    id: r.id,
    name: r.id.toUpperCase(),
    rating: r.rating ?? 2000 - i * 10,
    startingRank: i + 1,
    ...(r.withdrawn ? { withdrawn: true } : {}),
    ...(r.pointsAdd !== undefined ? { pointsAdd: r.pointsAdd } : {}),
  }));
}

const g = (w: string, b: string | null, result: GameResult) => ({ whitePlayerId: w, blackPlayerId: b, result });

function table(input: Partial<WamStandingsInput> & Pick<WamStandingsInput, "players" | "rounds">) {
  const result = calculateWamGroupStandings({ tiebreakTypes: [], pointsForBye: 1, ...input });
  return result.rows.map((r) => ({ id: r.playerId, rank: r.rank, score: r.score, tb: r.tiebreaks.map((t) => t.value) }));
}

/**
 * Group of 4, Berger table, decisive results:
 *   R1: b1-b4 1-0, b2-b3 ½    R2: b4-b3 0-1, b1-b2 ½    R3: b2-b4 1-0, b3-b1 0-1
 * Points: b1 2.5, b2 2, b3 1.5, b4 0.
 * SB: b1 = 0 + ½·2 + 1.5 = 2.5; b2 = ½·1.5 + ½·2.5 + 0 = 2; b3 = ½·2 + 0 = 1; b4 = 0.
 * Buchholz: b1 0+2+1.5 = 3.5; b2 1.5+2.5+0 = 4; b3 2+0+2.5 = 4.5; b4 2.5+1.5+2 = 6.
 * Koya (opponents with ≥ 50 % = 1.5 of 3): b1 ½+1 = 1.5; b2 ½+½ = 1; b3 ½ = 0.5; b4 0.
 */
const GROUP_B = players([{ id: "b1" }, { id: "b2" }, { id: "b3" }, { id: "b4" }]);
const GROUP_B_ROUNDS = [
  { roundNumber: 1, pairings: [g("b1", "b4", "WHITE_WIN"), g("b2", "b3", "DRAW")] },
  { roundNumber: 2, pairings: [g("b4", "b3", "BLACK_WIN"), g("b1", "b2", "DRAW")] },
  { roundNumber: 3, pairings: [g("b2", "b4", "WHITE_WIN"), g("b3", "b1", "BLACK_WIN")] },
];

describe("a complete group of 4, worked by hand", () => {
  it("points and ranks", () => {
    expect(table({ players: GROUP_B, rounds: GROUP_B_ROUNDS }).map((r) => [r.id, r.rank, r.score])).toEqual([
      ["b1", 1, 2.5],
      ["b2", 2, 2],
      ["b3", 3, 1.5],
      ["b4", 4, 0],
    ]);
  });

  it("Sonneborn-Berger", () => {
    expect(table({ players: GROUP_B, rounds: GROUP_B_ROUNDS, tiebreakTypes: ["SONNEBORN_BERGER"] }).map((r) => r.tb[0])).toEqual([
      2.5, 2, 1, 0,
    ]);
  });

  it("Buchholz", () => {
    expect(table({ players: GROUP_B, rounds: GROUP_B_ROUNDS, tiebreakTypes: ["BUCHHOLZ"] }).map((r) => r.tb[0])).toEqual([
      3.5, 4, 4.5, 6,
    ]);
  });

  it("Koya (50 % of the group's 3 games)", () => {
    expect(table({ players: GROUP_B, rounds: GROUP_B_ROUNDS, tiebreakTypes: ["KOYA"] }).map((r) => r.tb[0])).toEqual([
      1.5, 1, 0.5, 0,
    ]);
  });

  it("number of wins", () => {
    expect(
      table({ players: GROUP_B, rounds: GROUP_B_ROUNDS, tiebreakTypes: ["GREATER_NUMBER_OF_VICTORIES"] }).map((r) => r.tb[0]),
    ).toEqual([2, 1, 1, 0]);
  });

  it("games with Black", () => {
    // b1: R3 black; b2: R2 black; b3: R1, R2 black; b4: R1, R3 black
    expect(table({ players: GROUP_B, rounds: GROUP_B_ROUNDS, tiebreakTypes: ["MOST_GAMES_AS_BLACK"] }).map((r) => [r.id, r.tb[0]])).toEqual([
      ["b1", 1],
      ["b2", 1],
      ["b3", 2],
      ["b4", 2],
    ]);
  });

  it("the sum of points equals the games played (6 games of 1 point)", () => {
    expect(table({ players: GROUP_B, rounds: GROUP_B_ROUNDS }).reduce((s, r) => s + r.score, 0)).toBe(6);
  });
});

describe("uneven groups: the rounds only another group played (regression)", () => {
  // Group B of 4 plays rounds 1-3; a group of 6 beside it plays rounds 1-5.
  const MERGED = [
    ...GROUP_B_ROUNDS.map((r) => ({ ...r, pairings: [...r.pairings, g("a1", "a2", "DRAW")] })),
    { roundNumber: 4, pairings: [g("a1", "a3", "DRAW"), g("a2", "a4", "WHITE_WIN")] },
    { roundNumber: 5, pairings: [g("a5", "a1", "BLACK_WIN")] },
  ];

  it("the group of 4's Sonneborn-Berger counts no virtual opponent for rounds 4-5", () => {
    expect(table({ players: GROUP_B, rounds: MERGED, tiebreakTypes: ["SONNEBORN_BERGER"] }).map((r) => r.tb[0])).toEqual([
      2.5, 2, 1, 0,
    ]);
  });

  it("the group of 4's Buchholz counts no virtual opponent for rounds 4-5", () => {
    expect(table({ players: GROUP_B, rounds: MERGED, tiebreakTypes: ["BUCHHOLZ"] }).map((r) => r.tb[0])).toEqual([
      3.5, 4, 4.5, 6,
    ]);
  });

  it("Koya's 50 % threshold is half of the group's own 3 rounds, not of the 5 merged rounds", () => {
    expect(table({ players: GROUP_B, rounds: MERGED, tiebreakTypes: ["KOYA"] }).map((r) => r.tb[0])).toEqual([1.5, 1, 0.5, 0]);
  });

  it("Koya decides a tie the same way as in a WAM of one group (b1 before b2 at equal points)", () => {
    // b1 and b2 tied on 2: b1 beat b4, drew b2, lost to b3; b2 drew b1, beat b3, beat b4? Build it:
    //   R1: b1-b4 1-0, b2-b3 1-0   R2: b4-b3 0-1, b1-b2 ½   R3: b2-b4 ½, b3-b1 1-0
    //   b1 1.5, b2 2, b3 2, b4 0.5 -> b2 and b3 tied on 2.
    //   Koya (≥ 1.5): b2: vs b1 ½ + vs b3 1 = 1.5; b3: vs b2 0 + vs b1 1 = 1  -> b2 first.
    const rounds = [
      { roundNumber: 1, pairings: [g("b1", "b4", "WHITE_WIN"), g("b2", "b3", "WHITE_WIN")] },
      { roundNumber: 2, pairings: [g("b4", "b3", "BLACK_WIN"), g("b1", "b2", "DRAW")] },
      { roundNumber: 3, pairings: [g("b2", "b4", "DRAW"), g("b3", "b1", "WHITE_WIN")] },
      { roundNumber: 4, pairings: [g("a1", "a2", "DRAW")] },
      { roundNumber: 5, pairings: [g("a1", "a3", "DRAW")] },
    ];
    const rows = table({ players: GROUP_B, rounds, tiebreakTypes: ["KOYA"] });
    expect(rows.slice(0, 2).map((r) => [r.id, r.rank, r.score, r.tb[0]])).toEqual([
      ["b2", 1, 2, 1.5],
      ["b3", 2, 2, 1],
    ]);
  });

  it("other groups' games never reach this table's points", () => {
    expect(table({ players: GROUP_B, rounds: MERGED }).map((r) => r.score)).toEqual([2.5, 2, 1.5, 0]);
  });
});

describe("byes in an odd group (group of 3)", () => {
  // Berger 3: R1 1-bye, 2-3 | R2 3-bye, 1-2 | R3 2-bye, 3-1
  const P = players([{ id: "c1" }, { id: "c2" }, { id: "c3" }]);
  const rounds = (bye: GameResult) => [
    { roundNumber: 1, pairings: [g("c1", null, bye), g("c2", "c3", "WHITE_WIN")] },
    { roundNumber: 2, pairings: [g("c3", null, bye), g("c1", "c2", "DRAW")] },
    { roundNumber: 3, pairings: [g("c2", null, bye), g("c3", "c1", "BLACK_WIN")] },
  ];

  it.each([
    ["BYE" as const, [["c1", 2.5], ["c2", 2.5], ["c3", 1]]],
    ["HALF_POINT_BYE" as const, [["c1", 2], ["c2", 2], ["c3", 0.5]]],
    ["ZERO_POINT_BYE" as const, [["c1", 1.5], ["c2", 1.5], ["c3", 0]]],
  ])("bye result %s: points", (bye, expected) => {
    expect(table({ players: P, rounds: rounds(bye) }).map((r) => [r.id, r.score])).toEqual(expected);
  });

  it("each of the 3 rounds counts once per player (2 games + 1 bye): points add up to 3 games + 3 byes", () => {
    expect(table({ players: P, rounds: rounds("BYE") }).reduce((s, r) => s + r.score, 0)).toBe(6);
  });

  it("tied c1 / c2 on 2.5 share rank 1 without a tiebreak; c3 is rank 3", () => {
    expect(table({ players: P, rounds: rounds("BYE") }).map((r) => r.rank)).toEqual([1, 1, 3]);
  });

  it("direct encounter cannot split c1 / c2 (they drew): still shared rank 1", () => {
    expect(table({ players: P, rounds: rounds("BYE"), tiebreakTypes: ["DIRECT_ENCOUNTER"] }).map((r) => r.rank)).toEqual([1, 1, 3]);
  });

  it("wins split c1 / c2 at 2.5: c1 beat c3, c2 beat c3 -> still equal (1 each)", () => {
    expect(
      table({ players: P, rounds: rounds("BYE"), tiebreakTypes: ["GREATER_NUMBER_OF_VICTORIES"] }).map((r) => [r.id, r.rank, r.tb[0]]),
    ).toEqual([
      ["c1", 1, 1],
      ["c2", 1, 1],
      ["c3", 3, 0],
    ]);
  });
});

describe("ties and shared ranks", () => {
  const P = players([{ id: "d1" }, { id: "d2" }, { id: "d3" }, { id: "d4" }]);
  const allDraws = [
    { roundNumber: 1, pairings: [g("d1", "d4", "DRAW"), g("d2", "d3", "DRAW")] },
    { roundNumber: 2, pairings: [g("d4", "d3", "DRAW"), g("d1", "d2", "DRAW")] },
    { roundNumber: 3, pairings: [g("d2", "d4", "DRAW"), g("d3", "d1", "DRAW")] },
  ];

  it("all draws: everybody 1.5, all rank 1, listed by starting rank", () => {
    expect(table({ players: P, rounds: allDraws }).map((r) => [r.id, r.rank, r.score])).toEqual([
      ["d1", 1, 1.5],
      ["d2", 1, 1.5],
      ["d3", 1, 1.5],
      ["d4", 1, 1.5],
    ]);
  });

  it("all draws with SB, Buchholz and DE: still all rank 1 (SB 2.25, BH 4.5)", () => {
    const rows = table({ players: P, rounds: allDraws, tiebreakTypes: ["SONNEBORN_BERGER", "BUCHHOLZ", "DIRECT_ENCOUNTER"] });
    expect(rows.map((r) => r.rank)).toEqual([1, 1, 1, 1]);
    expect(rows.map((r) => r.tb.slice(0, 2))).toEqual(Array(4).fill([2.25, 4.5]));
  });

  it("no round played yet: everybody 0, all rank 1, in starting-rank order", () => {
    expect(table({ players: P, rounds: [] }).map((r) => [r.id, r.rank, r.score])).toEqual([
      ["d1", 1, 0],
      ["d2", 1, 0],
      ["d3", 1, 0],
      ["d4", 1, 0],
    ]);
  });

  it("direct encounter splits two players tied on 2: the winner of their game first", () => {
    // R1: d1-d4 1-0, d2-d3 0-1   R2: d4-d3 ½, d1-d2 0-1   R3: d2-d4 1-0, d3-d1 0-1
    // d1 2, d2 2, d3 1.5, d4 0.5 ; d2 beat d1
    const rounds = [
      { roundNumber: 1, pairings: [g("d1", "d4", "WHITE_WIN"), g("d2", "d3", "BLACK_WIN")] },
      { roundNumber: 2, pairings: [g("d4", "d3", "DRAW"), g("d1", "d2", "BLACK_WIN")] },
      { roundNumber: 3, pairings: [g("d2", "d4", "WHITE_WIN"), g("d3", "d1", "BLACK_WIN")] },
    ];
    expect(table({ players: P, rounds }).slice(0, 2).map((r) => [r.id, r.rank])).toEqual([
      ["d1", 1],
      ["d2", 1],
    ]);
    expect(table({ players: P, rounds, tiebreakTypes: ["DIRECT_ENCOUNTER"] }).map((r) => [r.id, r.rank, r.score])).toEqual([
      ["d2", 1, 2],
      ["d1", 2, 2],
      ["d3", 3, 1.5],
      ["d4", 4, 0.5],
    ]);
  });

  it("ranks are 1..n with gaps after shared ranks (1, 1, 3, 4)", () => {
    const rounds = [
      { roundNumber: 1, pairings: [g("d1", "d4", "WHITE_WIN"), g("d2", "d3", "WHITE_WIN")] },
      { roundNumber: 2, pairings: [g("d4", "d3", "BLACK_WIN"), g("d1", "d2", "DRAW")] },
      { roundNumber: 3, pairings: [g("d2", "d4", "WHITE_WIN"), g("d3", "d1", "BLACK_WIN")] },
    ];
    // d1 2.5, d2 2.5, d3 1, d4 0
    expect(table({ players: P, rounds }).map((r) => r.rank)).toEqual([1, 1, 3, 4]);
  });

  it("a tiebreak type the registry does not know is skipped, no column", () => {
    const result = calculateWamGroupStandings({ players: P, rounds: allDraws, tiebreakTypes: ["NO_SUCH_TB"], pointsForBye: 1 });
    expect(result.tiebreakColumns).toEqual([]);
  });

  it("columns keep the configured order", () => {
    const result = calculateWamGroupStandings({
      players: P,
      rounds: allDraws,
      tiebreakTypes: ["BUCHHOLZ", "SONNEBORN_BERGER", "DIRECT_ENCOUNTER"],
      pointsForBye: 1,
    });
    expect(result.tiebreakColumns.map((c) => c.type)).toEqual(["BUCHHOLZ", "SONNEBORN_BERGER", "DIRECT_ENCOUNTER"]);
  });
});

describe("forfeits, double forfeits, unplayed games", () => {
  const P = players([{ id: "e1" }, { id: "e2" }, { id: "e3" }, { id: "e4" }]);

  it.each([
    ["WHITE_WIN_FORFEIT" as const, 1, 0],
    ["BLACK_WIN_FORFEIT" as const, 0, 1],
    ["DOUBLE_FORFEIT" as const, 0, 0],
    ["DRAW_FORFEIT" as const, 0.5, 0.5],
    ["NOT_PLAYED" as const, 0, 0],
  ])("%s: white %s, black %s", (result, white, black) => {
    const rows = table({ players: P, rounds: [{ roundNumber: 1, pairings: [g("e1", "e2", result)] }] });
    const score = Object.fromEntries(rows.map((r) => [r.id, r.score]));
    expect([score.e1, score.e2]).toEqual([white, black]);
  });

  it("a forfeit win is no victory for the number-of-wins tiebreak", () => {
    const rows = table({
      players: P,
      rounds: [{ roundNumber: 1, pairings: [g("e1", "e2", "WHITE_WIN_FORFEIT"), g("e3", "e4", "WHITE_WIN")] }],
      tiebreakTypes: ["GREATER_NUMBER_OF_VICTORIES"],
    });
    expect(Object.fromEntries(rows.map((r) => [r.id, r.tb[0]]))).toEqual({ e1: 0, e2: 0, e3: 1, e4: 0 });
  });

  it("a forfeit win and a played win at equal points: the played win ranks first by wins", () => {
    const rows = table({
      players: P,
      rounds: [{ roundNumber: 1, pairings: [g("e1", "e2", "WHITE_WIN_FORFEIT"), g("e3", "e4", "WHITE_WIN")] }],
      tiebreakTypes: ["GREATER_NUMBER_OF_VICTORIES"],
    });
    expect(rows[0]).toMatchObject({ id: "e3", rank: 1 });
    expect(rows[1]).toMatchObject({ id: "e1", rank: 2 });
  });
});

describe("withdrawn players and extra points", () => {
  it("a withdrawn player keeps the games played and stays in the table, flagged", () => {
    const P = players([{ id: "f1" }, { id: "f2", withdrawn: true }, { id: "f3" }, { id: "f4" }]);
    const result = calculateWamGroupStandings({
      players: P,
      rounds: [{ roundNumber: 1, pairings: [g("f1", "f4", "DRAW"), g("f2", "f3", "WHITE_WIN")] }],
      tiebreakTypes: [],
      pointsForBye: 1,
    });
    const f2 = result.rows.find((r) => r.playerId === "f2")!;
    expect(f2.score).toBe(1);
    expect(f2.withdrawn).toBe(true);
    expect(result.rows.filter((r) => r.withdrawn)).toHaveLength(1);
  });

  it("a withdrawn player's forfeit losses after the withdrawal give the opponents their point", () => {
    const P = players([{ id: "f1" }, { id: "f2", withdrawn: true }, { id: "f3" }, { id: "f4" }]);
    const rows = table({
      players: P,
      rounds: [
        { roundNumber: 1, pairings: [g("f1", "f4", "DRAW"), g("f2", "f3", "DRAW")] },
        { roundNumber: 2, pairings: [g("f4", "f3", "DRAW"), g("f1", "f2", "WHITE_WIN_FORFEIT")] },
      ],
    });
    expect(Object.fromEntries(rows.map((r) => [r.id, r.score]))).toEqual({ f1: 1.5, f2: 0.5, f3: 1, f4: 1 });
  });

  it("extra points (pointsAdd) are added to the score before any game", () => {
    const P = players([{ id: "h1", pointsAdd: 0.5 }, { id: "h2" }, { id: "h3", pointsAdd: null }]);
    expect(table({ players: P, rounds: [] }).map((r) => [r.id, r.score])).toEqual([
      ["h1", 0.5],
      ["h2", 0],
      ["h3", 0],
    ]);
  });

  it("a group of one player (the rest moved away): one row, rank 1, score 0", () => {
    expect(table({ players: players([{ id: "solo" }]), rounds: [] })).toEqual([{ id: "solo", rank: 1, score: 0, tb: [] }]);
  });

  it("an empty group: an empty table", () => {
    expect(table({ players: [], rounds: GROUP_B_ROUNDS })).toEqual([]);
  });

  it("rating carried to both rating columns (no start / current delta in WAM)", () => {
    const result = calculateWamGroupStandings({ players: players([{ id: "r1", rating: 1734 }]), rounds: [], tiebreakTypes: [], pointsForBye: 1 });
    expect(result.rows[0]).toMatchObject({ rating: 1734, currentRating: 1734 });
    expect(result.ratingPreviewOrder).toBe("DWZ_FIRST");
  });
});

describe("isGroupComplete — may the arbiter close the group?", () => {
  it.each([
    [[], true],
    [[{ result: "DRAW" }, { result: "BYE" }], true],
    [[{ result: "DOUBLE_FORFEIT" }, { result: "ZERO_POINT_BYE" }], true],
    [[{ result: "DRAW" }, { result: "NOT_PLAYED" }], false],
    [[{ result: "NOT_PLAYED" }], false],
  ] as [{ result: GameResult }[], boolean][])("%j -> %s", (pairings, expected) => {
    expect(isGroupComplete(pairings)).toBe(expected);
  });
});
