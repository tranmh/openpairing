import { describe, it, expect } from "vitest";
import {
  buildBracketRanking,
  individualBracketRounds,
  teamBracketRounds,
} from "../bracket-ranking";

type Row = [slot: number, white: string, black: string | null, result: string, matchNumber?: number];

function round(roundNumber: number, koBracketType: string, koRoundIndex: number, rows: Row[], extra: Record<string, unknown> = {}) {
  return {
    roundNumber,
    koBracketType,
    koRoundIndex,
    koTiebreakStage: null as string | null,
    koParentRoundNumber: null as number | null,
    koManualResolutions: null as unknown,
    ...extra,
    pairings: rows.map(([slot, white, black, result, matchNumber]) => ({
      koBracketSlot: slot,
      koMatchNumber: matchNumber ?? 1,
      whitePlayerId: white,
      blackPlayerId: black,
      result: black === null ? "BYE" : result,
    })),
  };
}

function ranks(rounds: ReturnType<typeof round>[], opts: { koTotalRounds?: number | null; double?: boolean; mode?: "SINGLE_FINAL" | "BRACKET_RESET"; withdrawn?: string[] } = {}) {
  const entries = buildBracketRanking({
    rounds: individualBracketRounds(rounds),
    koTotalRounds: opts.koTotalRounds ?? null,
    doubleElimination: opts.double ?? false,
    grandFinalMode: opts.mode ?? null,
    withdrawn: new Set(opts.withdrawn ?? []),
  });
  return Object.fromEntries(entries.map((e) => [e.playerId, e.rank]));
}

// 8 players, standard bracket: QF p1-p8, p4-p5, p2-p7, p3-p6.
const QF = (result = "WHITE_WIN") =>
  round(1, "WINNER", 0, [
    [1, "p1", "p8", result],
    [2, "p4", "p5", result],
    [3, "p2", "p7", result],
    [4, "p3", "p6", result],
  ]);

describe("buildBracketRanking — single elimination", () => {
  it("FINDING-30: before any result every entrant is listed and nobody is ahead", () => {
    expect(ranks([QF("NOT_PLAYED")], { koTotalRounds: 3 })).toEqual({
      p1: 1, p2: 1, p3: 1, p4: 1, p5: 1, p6: 1, p7: 1, p8: 1,
    });
  });

  it("FINDING-30: the bye holders of round 1 are listed from the start", () => {
    const r1 = round(1, "WINNER", 0, [
      [1, "p1", null, ""],
      [2, "p4", "p5", "NOT_PLAYED"],
      [3, "p2", null, ""],
      [4, "p3", "p6", "WHITE_WIN"],
    ]);
    expect(ranks([r1], { koTotalRounds: 3 })).toEqual({ p1: 1, p2: 1, p3: 1, p4: 1, p5: 1, p6: 5 });
  });

  it("FINDING-04: a played third-place match splits 3rd and 4th", () => {
    const rounds = [
      QF(),
      round(2, "WINNER", 1, [[1, "p1", "p4", "WHITE_WIN"], [2, "p2", "p3", "WHITE_WIN"]]),
      round(3, "WINNER", 2, [[1, "p1", "p2", "BLACK_WIN"]]),
      round(4, "THIRD_PLACE", 0, [[1, "p4", "p3", "BLACK_WIN"]]),
    ];
    expect(ranks(rounds, { koTotalRounds: 3 })).toEqual({
      p2: 1, p1: 2, p3: 3, p4: 4, p5: 5, p6: 5, p7: 5, p8: 5,
    });
  });

  it("FINDING-04: an unplayed third-place match leaves both at 3", () => {
    const rounds = [
      QF(),
      round(2, "WINNER", 1, [[1, "p1", "p4", "WHITE_WIN"], [2, "p2", "p3", "WHITE_WIN"]]),
      round(3, "WINNER", 2, [[1, "p1", "p2", "NOT_PLAYED"]]),
      round(4, "THIRD_PLACE", 0, [[1, "p4", "p3", "NOT_PLAYED"]]),
    ];
    expect(ranks(rounds, { koTotalRounds: 3 })).toMatchObject({ p1: 1, p2: 1, p3: 3, p4: 3 });
  });

  it("a best-of-three decided 2-0 is decided with game 3 unplayed; 1-0 with two open games is not", () => {
    const r1 = round(1, "WINNER", 0, [
      [1, "p1", "p2", "WHITE_WIN", 1],
      [1, "p2", "p1", "BLACK_WIN", 2],
      [1, "p1", "p2", "NOT_PLAYED", 3],
      [2, "p3", "p4", "WHITE_WIN", 1],
      [2, "p4", "p3", "NOT_PLAYED", 2],
      [2, "p3", "p4", "NOT_PLAYED", 3],
    ]);
    expect(ranks([r1], { koTotalRounds: 2 })).toEqual({ p1: 1, p3: 1, p4: 1, p2: 3 });
  });

  it("a level match without a pick keeps both in; the arbiter's pick decides it", () => {
    const tied = round(1, "WINNER", 0, [[1, "p1", "p2", "DRAW"], [2, "p3", "p4", "WHITE_WIN"]]);
    expect(ranks([tied], { koTotalRounds: 2 })).toEqual({ p1: 1, p2: 1, p3: 1, p4: 3 });
    const picked = { ...tied, koManualResolutions: [{ slotNumber: 1, winnerId: "p2" }] };
    expect(ranks([picked], { koTotalRounds: 2 })).toEqual({ p2: 1, p3: 1, p1: 3, p4: 3 });
  });

  it("a drawn Armageddon goes to black", () => {
    const rounds = [
      round(1, "WINNER", 0, [[1, "p1", "p2", "DRAW"], [2, "p3", "p4", "WHITE_WIN"]]),
      round(2, "WINNER", 0, [[1, "p1", "p2", "DRAW"]], { koTiebreakStage: "ARMAGEDDON", koParentRoundNumber: 1 }),
    ];
    expect(ranks(rounds, { koTotalRounds: 2 })).toEqual({ p2: 1, p3: 1, p1: 3, p4: 3 });
  });

  it("FINDING-07: a withdrawn winner left out of the next round (the opponent's walkover) is out in that round", () => {
    const rounds = [
      QF(),
      // p4 withdrew after the quarter-final: p1 advances by a bye.
      round(2, "WINNER", 1, [[1, "p1", null, ""], [2, "p2", "p3", "NOT_PLAYED"]]),
    ];
    expect(ranks(rounds, { koTotalRounds: 3 })).toEqual({
      p1: 1, p2: 1, p3: 1, p4: 3, p5: 5, p6: 5, p7: 5, p8: 5,
    });
  });

  it("a round made by hand that holds no game yet changes nothing", () => {
    const rounds = [QF(), round(2, "WINNER", 1, [])];
    expect(ranks(rounds, { koTotalRounds: 3 })).toMatchObject({ p1: 1, p2: 1, p3: 1, p4: 1, p5: 5 });
  });

  it("derives the bracket depth from round 1 when koTotalRounds is unknown", () => {
    expect(ranks([QF()], { koTotalRounds: null })).toMatchObject({ p5: 5, p1: 1 });
  });
});

describe("buildBracketRanking — double elimination", () => {
  // 4 players: W-R1 p1>p2, p3>p4; L-R1 p2>p4; W-R2 p1>p3; L-R2 p2>p3; GF.
  const base = [
    round(1, "WINNER", 0, [[1, "p1", "p2", "WHITE_WIN"], [2, "p3", "p4", "WHITE_WIN"]]),
    round(2, "WINNER", 1, [[1, "p1", "p3", "WHITE_WIN"]]),
    round(3, "LOSER", 0, [[1, "p2", "p4", "WHITE_WIN"]]),
    round(4, "LOSER", 1, [[1, "p2", "p3", "WHITE_WIN"]]),
  ];

  it("RISK-008: the loser-bracket champion who wins the grand final (SINGLE_FINAL) is first", () => {
    const rounds = [...base, round(5, "GRAND_FINAL", 0, [[1, "p1", "p2", "BLACK_WIN"]])];
    expect(ranks(rounds, { double: true, mode: "SINGLE_FINAL" })).toEqual({ p2: 1, p1: 2, p3: 3, p4: 4 });
  });

  it("BRACKET_RESET: the loser-bracket champion's grand-final win forces the reset; the reset decides", () => {
    const gf = round(5, "GRAND_FINAL", 0, [[1, "p1", "p2", "BLACK_WIN"]]);
    expect(ranks([...base, gf], { double: true, mode: "BRACKET_RESET" })).toEqual({ p1: 1, p2: 1, p3: 3, p4: 4 });
    const reset = round(6, "GRAND_FINAL_RESET", 0, [[1, "p1", "p2", "WHITE_WIN"]]);
    expect(ranks([...base, gf, reset], { double: true, mode: "BRACKET_RESET" })).toEqual({ p1: 1, p2: 2, p3: 3, p4: 4 });
  });

  it("BRACKET_RESET: the winner-bracket champion's grand-final win decides at once", () => {
    const gf = round(5, "GRAND_FINAL", 0, [[1, "p1", "p2", "WHITE_WIN"]]);
    expect(ranks([...base, gf], { double: true, mode: "BRACKET_RESET" })).toEqual({ p1: 1, p2: 2, p3: 3, p4: 4 });
  });

  it("mid-bracket: one loss keeps a player in; a winner-bracket loser waits for the loser round that takes them in", () => {
    const rounds = [
      round(1, "WINNER", 0, [[1, "p1", "p2", "WHITE_WIN"], [2, "p3", "p4", "WHITE_WIN"]]),
      round(2, "WINNER", 1, [[1, "p1", "p3", "WHITE_WIN"]]),
      round(3, "LOSER", 0, [[1, "p2", "p4", "WHITE_WIN"]]),
    ];
    expect(ranks(rounds, { double: true })).toEqual({ p1: 1, p2: 1, p3: 1, p4: 4 });
  });

  it("FINDING-07: a withdrawn loser-bracket player left out of the next loser round is out there", () => {
    const rounds = [
      round(1, "WINNER", 0, [[1, "p1", "p2", "WHITE_WIN"], [2, "p3", "p4", "WHITE_WIN"], [3, "p5", "p6", "WHITE_WIN"], [4, "p7", "p8", "WHITE_WIN"]]),
      round(2, "WINNER", 1, [[1, "p1", "p3", "WHITE_WIN"], [2, "p5", "p7", "WHITE_WIN"]]),
      round(3, "LOSER", 0, [[1, "p2", "p4", "WHITE_WIN"], [2, "p6", "p8", "WHITE_WIN"]]),
      // p6 withdrew: L-R2 pairs p2 with W-R2's losers and leaves p6 out.
      round(4, "WINNER", 2, [[1, "p1", "p5", "NOT_PLAYED"]]),
      round(5, "LOSER", 1, [[1, "p2", "p7", "NOT_PLAYED"], [2, "p3", null, ""]]),
    ];
    const r = ranks(rounds, { double: true });
    expect(r.p6).toBeGreaterThan(1);
    expect([r.p1, r.p2, r.p3, r.p5, r.p7]).toEqual([1, 1, 1, 1, 1]);
  });
});

describe("buildBracketRanking — team knockout", () => {
  it("a match with open boards is not decided by the boards played so far", () => {
    const rounds = teamBracketRounds([
      {
        roundNumber: 1,
        koBracketType: "WINNER",
        koRoundIndex: 0,
        koTiebreakStage: null,
        koParentRoundNumber: null,
        koManualResolutions: null,
        teamPairings: [
          { koBracketSlot: 1, koMatchNumber: 1, homeTeamId: "t1", awayTeamId: "t2", homeScore: 1, awayScore: 0, boardPairings: [{ result: "WHITE_WIN" }, { result: "NOT_PLAYED" }, { result: "NOT_PLAYED" }, { result: "NOT_PLAYED" }] },
          { koBracketSlot: 2, koMatchNumber: 1, homeTeamId: "t3", awayTeamId: "t4", homeScore: 3, awayScore: 0, boardPairings: [{ result: "WHITE_WIN" }, { result: "WHITE_WIN" }, { result: "WHITE_WIN" }, { result: "NOT_PLAYED" }] },
        ],
      },
    ]);
    const entries = buildBracketRanking({ rounds, koTotalRounds: 2, doubleElimination: false, grandFinalMode: null });
    expect(Object.fromEntries(entries.map((e) => [e.playerId, e.rank]))).toEqual({ t1: 1, t2: 1, t3: 1, t4: 3 });
  });
});

describe("buildBracketRanking — withdrawn before the final (F-A7)", () => {
  const SF = round(2, "WINNER", 1, [[1, "p1", "p4", "WHITE_WIN"], [2, "p2", "p3", "WHITE_WIN"]]);

  it("single elimination: a finalist withdrawn before the final is second, the other one the champion", () => {
    expect(ranks([QF(), SF], { koTotalRounds: 3, withdrawn: ["p2"] })).toEqual({
      p1: 1, p2: 2, p3: 3, p4: 3, p5: 5, p6: 5, p7: 5, p8: 5,
    });
  });

  it("single elimination: both finalists withdrawn, nobody takes the title — they share rank 1", () => {
    const r = ranks([QF(), SF], { koTotalRounds: 3, withdrawn: ["p1", "p2"] });
    expect([r.p1, r.p2, r.p3, r.p4]).toEqual([1, 1, 3, 3]);
  });

  it("single elimination: a withdrawn player whose match is still open stays in (the arbiter scores the forfeit)", () => {
    const openFinal = round(3, "WINNER", 2, [[1, "p1", "p2", "NOT_PLAYED"]]);
    const r = ranks([QF(), SF, openFinal], { koTotalRounds: 3, withdrawn: ["p2"] });
    expect([r.p1, r.p2]).toEqual([1, 1]);
  });

  it("single elimination: a withdrawn player already out keeps their place", () => {
    const r = ranks([QF(), SF, round(3, "WINNER", 2, [[1, "p1", "p2", "WHITE_WIN"]])], { koTotalRounds: 3, withdrawn: ["p3", "p2"] });
    expect([r.p1, r.p2, r.p3]).toEqual([1, 2, 3]);
  });

  // 4 players: W-R1 p1>p2, p3>p4; L-R1 p2>p4; W-R2 p1>p3; L-R2 p2>p3 — the grand final p1 v p2 is due.
  const base = [
    round(1, "WINNER", 0, [[1, "p1", "p2", "WHITE_WIN"], [2, "p3", "p4", "WHITE_WIN"]]),
    round(2, "WINNER", 1, [[1, "p1", "p3", "WHITE_WIN"]]),
    round(3, "LOSER", 0, [[1, "p2", "p4", "WHITE_WIN"]]),
    round(4, "LOSER", 1, [[1, "p2", "p3", "WHITE_WIN"]]),
  ];

  it.each(["SINGLE_FINAL", "BRACKET_RESET"] as const)(
    "double elimination (%s): a grand-final participant withdrawn before the grand final is second",
    (mode) => {
      expect(ranks(base, { double: true, mode, withdrawn: ["p1"] })).toEqual({ p2: 1, p1: 2, p3: 3, p4: 4 });
      expect(ranks(base, { double: true, mode, withdrawn: ["p2"] })).toEqual({ p1: 1, p2: 2, p3: 3, p4: 4 });
    },
  );

  it("double elimination: both grand-final participants withdrawn, nobody takes the title", () => {
    expect(ranks(base, { double: true, withdrawn: ["p1", "p2"] })).toEqual({ p1: 1, p2: 1, p3: 3, p4: 4 });
  });

  it("BRACKET_RESET: a participant withdrawn before the reset loses it by walkover", () => {
    const gf = round(5, "GRAND_FINAL", 0, [[1, "p1", "p2", "BLACK_WIN"]]);
    expect(ranks([...base, gf], { double: true, mode: "BRACKET_RESET", withdrawn: ["p2"] })).toEqual({ p1: 1, p2: 2, p3: 3, p4: 4 });
    expect(ranks([...base, gf], { double: true, mode: "BRACKET_RESET", withdrawn: ["p1"] })).toEqual({ p2: 1, p1: 2, p3: 3, p4: 4 });
    expect(ranks([...base, gf], { double: true, mode: "BRACKET_RESET", withdrawn: ["p1", "p2"] })).toEqual({ p1: 1, p2: 1, p3: 3, p4: 4 });
  });

  it("double elimination: a grand final still open keeps a withdrawn participant in", () => {
    const gf = round(5, "GRAND_FINAL", 0, [[1, "p1", "p2", "NOT_PLAYED"]]);
    expect(ranks([...base, gf], { double: true, withdrawn: ["p2"] })).toMatchObject({ p1: 1, p2: 1 });
  });

  it("team knockout: a finalist team withdrawn before the final is second", () => {
    const tp = (slot: number, home: string, away: string, homeScore: number, awayScore: number) => ({
      koBracketSlot: slot, koMatchNumber: 1, homeTeamId: home, awayTeamId: away, homeScore, awayScore,
      boardPairings: [{ result: "WHITE_WIN" }],
    });
    const meta = { koTiebreakStage: null, koParentRoundNumber: null, koManualResolutions: null };
    const rounds = teamBracketRounds([
      { roundNumber: 1, koBracketType: "WINNER", koRoundIndex: 0, ...meta, teamPairings: [tp(1, "t1", "t4", 3, 1), tp(2, "t2", "t3", 3, 1)] },
    ]);
    const entries = buildBracketRanking({ rounds, koTotalRounds: 2, doubleElimination: false, grandFinalMode: null, withdrawn: new Set(["t2"]) });
    expect(Object.fromEntries(entries.map((e) => [e.playerId, e.rank]))).toEqual({ t1: 1, t2: 2, t3: 3, t4: 3 });
  });
});

describe("buildBracketRanking — entrants sharing a rank are listed in bracket order", () => {
  // The callers read the rows of a round ordered by game number only (equal
  // for every match), so their order was the database's: PostgreSQL and
  // PGlite listed the players still in differently (sync driver, shadow run).
  const listed = (rounds: ReturnType<typeof round>[], double: boolean) =>
    buildBracketRanking({
      rounds: individualBracketRounds(rounds),
      koTotalRounds: 3,
      doubleElimination: double,
      grandFinalMode: double ? "BRACKET_RESET" : null,
    }).map((e) => [e.playerId, e.rank]);
  const reversed = (r: ReturnType<typeof round>) => ({ ...r, pairings: [...r.pairings].reverse() });

  it("single elimination, round 1 under way: the same list whatever the row order", () => {
    const r1 = round(1, "WINNER", 0, [
      [1, "p1", "p8", "WHITE_WIN"],
      [2, "p4", "p5", "NOT_PLAYED"],
      [3, "p2", "p7", "BLACK_WIN"],
      [4, "p3", "p6", "NOT_PLAYED"],
    ]);
    const expected = [
      ["p1", 1], ["p4", 1], ["p5", 1], ["p7", 1], ["p3", 1], ["p6", 1],
      ["p8", 5], ["p2", 5],
    ];
    expect(listed([r1], false)).toEqual(expected);
    expect(listed([reversed(r1)], false)).toEqual(expected);
  });

  it("double elimination after the winner bracket's round 1: the same list whatever the row order", () => {
    const r1 = round(1, "WINNER", 0, [
      [1, "p1", "p8", "WHITE_WIN"],
      [2, "p4", "p5", "WHITE_WIN"],
      [3, "p2", "p7", "WHITE_WIN"],
      [4, "p3", "p6", "WHITE_WIN"],
    ]);
    const a = listed([r1], true);
    expect(a.map(([, rank]) => rank)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    expect(a.map(([id]) => id)).toEqual(["p1", "p8", "p4", "p5", "p2", "p7", "p3", "p6"]);
    expect(listed([reversed(r1)], true)).toEqual(a);
  });
});
