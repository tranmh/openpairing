import { describe, it, expect } from "vitest";
import {
  buildBracketRanking,
  gamePoints,
  matchOutcomes,
  teamBracketRounds,
  bracketWinnerRounds,
  type BracketGame,
  type BracketRound,
  type BracketRankingInput,
} from "../bracket-ranking";
import { ids, num, simulateArbiterDoubleElim } from "./helpers/de-arbiter-sim";

/**
 * A06 — the bracket standings an arbiter reads, worked out by hand: double
 * elimination (both grand-final modes, reset, tiebreak sub-rounds, the
 * arbiter's pick, withdrawals) and the single-elimination bands with the
 * third-place match.
 */

function g(slot: number, a: string, b: string | null, result = "WHITE_WIN", matchNumber = 1): BracketGame {
  if (b === null) return { slot, matchNumber, a, b, aScore: 0, bScore: 0, open: 0 };
  const p = gamePoints(result);
  return { slot, matchNumber, a, b, aScore: p.white, bScore: p.black, open: p.open };
}

function r(roundNumber: number, type: string | null, index: number | null, games: BracketGame[], extra: Partial<BracketRound> = {}): BracketRound {
  return {
    roundNumber,
    koBracketType: type,
    koRoundIndex: index,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    koManualResolutions: null,
    games,
    ...extra,
  };
}

function ranks(rounds: BracketRound[], opts: Partial<BracketRankingInput> = {}) {
  const list = buildBracketRanking({
    rounds,
    koTotalRounds: null,
    doubleElimination: true,
    grandFinalMode: "SINGLE_FINAL",
    ...opts,
  });
  return Object.fromEntries(list.map((e) => [e.playerId, e.rank]));
}

// 4 players double elimination (bracket 1-4, 2-3), hand-built.
const R1 = r(1, "WINNER", 0, [g(1, "p1", "p4"), g(2, "p2", "p3")]);
const R2 = r(2, "WINNER", 1, [g(1, "p1", "p2")]);
const R3 = r(3, "LOSER", 0, [g(1, "p4", "p3", "BLACK_WIN")]);
const R4 = r(4, "LOSER", 1, [g(1, "p3", "p2", "BLACK_WIN")]);

describe("double elimination, 4 players", () => {
  it("after the opening round nobody is out: one loss each for p3, p4", () => {
    expect(ranks([R1])).toEqual({ p1: 1, p2: 1, p3: 1, p4: 1 });
  });

  it("the first loser round eliminates p4 alone: rank 4", () => {
    expect(ranks([R1, R2, R3])).toEqual({ p1: 1, p2: 1, p3: 1, p4: 4 });
  });

  it("the loser final eliminates p3: rank 3; the two grand finalists share 1", () => {
    expect(ranks([R1, R2, R3, R4])).toEqual({ p1: 1, p2: 1, p3: 3, p4: 4 });
  });

  it("an open grand final keeps both at rank 1", () => {
    expect(ranks([R1, R2, R3, R4, r(5, "GRAND_FINAL", 0, [g(1, "p1", "p2", "NOT_PLAYED")])])).toEqual({ p1: 1, p2: 1, p3: 3, p4: 4 });
  });

  it.each(["SINGLE_FINAL", "BRACKET_RESET", null] as const)("%s: the winner-bracket champion wins the grand final", (mode) => {
    expect(ranks([R1, R2, R3, R4, r(5, "GRAND_FINAL", 0, [g(1, "p1", "p2")])], { grandFinalMode: mode })).toEqual({
      p1: 1,
      p2: 2,
      p3: 3,
      p4: 4,
    });
  });

  it.each(["SINGLE_FINAL", null] as const)("%s: the loser-bracket champion wins the grand final and is champion with one loss", (mode) => {
    expect(ranks([R1, R2, R3, R4, r(5, "GRAND_FINAL", 0, [g(1, "p1", "p2", "BLACK_WIN")])], { grandFinalMode: mode })).toEqual({
      p2: 1,
      p1: 2,
      p3: 3,
      p4: 4,
    });
  });

  it("BRACKET_RESET: GF1 to the loser-bracket champion — one loss each, both still in", () => {
    expect(ranks([R1, R2, R3, R4, r(5, "GRAND_FINAL", 0, [g(1, "p1", "p2", "BLACK_WIN")])], { grandFinalMode: "BRACKET_RESET" })).toEqual({
      p1: 1,
      p2: 1,
      p3: 3,
      p4: 4,
    });
  });

  it.each([
    ["the winner-bracket champion", "WHITE_WIN", "p1", "p2"],
    ["the loser-bracket champion", "BLACK_WIN", "p2", "p1"],
  ])("BRACKET_RESET: the reset won by %s decides", (_l, result, first, second) => {
    const rounds = [
      R1,
      R2,
      R3,
      R4,
      r(5, "GRAND_FINAL", 0, [g(1, "p1", "p2", "BLACK_WIN")]),
      r(6, "GRAND_FINAL_RESET", 0, [g(1, "p1", "p2", result)]),
    ];
    expect(ranks(rounds, { grandFinalMode: "BRACKET_RESET" })).toEqual({ [first]: 1, [second]: 2, p3: 3, p4: 4 });
  });

  it("an open reset keeps both grand finalists at rank 1", () => {
    const rounds = [
      R1,
      R2,
      R3,
      R4,
      r(5, "GRAND_FINAL", 0, [g(1, "p1", "p2", "BLACK_WIN")]),
      r(6, "GRAND_FINAL_RESET", 0, [g(1, "p1", "p2", "NOT_PLAYED")]),
    ];
    expect(ranks(rounds, { grandFinalMode: "BRACKET_RESET" })).toMatchObject({ p1: 1, p2: 1 });
  });

  it("a drawn grand final with a rapid sub-round: the sub-round decides", () => {
    const rounds = [
      R1,
      R2,
      R3,
      R4,
      r(5, "GRAND_FINAL", 0, [g(1, "p1", "p2", "DRAW")]),
      r(6, "GRAND_FINAL", 0, [g(1, "p1", "p2", "BLACK_WIN", 1), g(1, "p2", "p1", "DRAW", 2)], {
        koTiebreakStage: "RAPID",
        koParentRoundNumber: 5,
      }),
    ];
    // p2: ½ + 1 + ½ = 2, p1: ½ + 0 + ½ = 1.
    expect(ranks(rounds)).toEqual({ p2: 1, p1: 2, p3: 3, p4: 4 });
  });

  it("a drawn grand final the arbiter decided by a pick", () => {
    const rounds = [R1, R2, R3, R4, r(5, "GRAND_FINAL", 0, [g(1, "p1", "p2", "DRAW")], { koManualResolutions: [{ slotNumber: 1, winnerId: "p1" }] })];
    expect(ranks(rounds)).toEqual({ p1: 1, p2: 2, p3: 3, p4: 4 });
  });

  it("a drawn grand final without a pick: both stay in", () => {
    expect(ranks([R1, R2, R3, R4, r(5, "GRAND_FINAL", 0, [g(1, "p1", "p2", "DRAW")])])).toMatchObject({ p1: 1, p2: 1 });
  });

  it("a drawn Armageddon grand-final sub-round goes to black", () => {
    const rounds = [
      R1,
      R2,
      R3,
      R4,
      r(5, "GRAND_FINAL", 0, [g(1, "p1", "p2", "DRAW")]),
      r(6, "GRAND_FINAL", 0, [g(1, "p1", "p2", "DRAW")], { koTiebreakStage: "ARMAGEDDON", koParentRoundNumber: 5 }),
    ];
    expect(ranks(rounds)).toMatchObject({ p2: 1, p1: 2 });
  });

  it("the loser rounds alone make it double elimination even with the flag off", () => {
    expect(ranks([R1, R2, R3], { doubleElimination: false })).toEqual({ p1: 1, p2: 1, p3: 1, p4: 4 });
  });

  it("a third-place round in a double-elimination tournament changes nothing", () => {
    const third = r(5, "THIRD_PLACE", 0, [g(1, "p3", "p4", "BLACK_WIN")]);
    expect(ranks([R1, R2, R3, R4, third])).toEqual({ p1: 1, p2: 1, p3: 3, p4: 4 });
  });

  it("a forfeit counts as a loss like a played game", () => {
    const r3f = r(3, "LOSER", 0, [g(1, "p4", "p3", "BLACK_WIN_FORFEIT")]);
    expect(ranks([R1, R2, r3f])).toEqual({ p1: 1, p2: 1, p3: 1, p4: 4 });
  });

  it("a loser round still open eliminates nobody", () => {
    expect(ranks([R1, R2, r(3, "LOSER", 0, [g(1, "p4", "p3", "NOT_PLAYED")])])).toEqual({ p1: 1, p2: 1, p3: 1, p4: 1 });
  });
});

describe("double elimination, 8 players, favourites win every game", () => {
  const sim = simulateArbiterDoubleElim(ids(8), { mode: "SINGLE_FINAL", whiteWins: (w, b) => num(w) < num(b) });

  it("final standings by elimination round: 1, 2, then the loser-bracket final, semi, …", () => {
    // Loser bracket (standard): 8-5 / 7-6, then 5-3 / 6-4, then 3-4 while the
    // winner-bracket final's loser p2 waits, then the loser-bracket final 3-2.
    // p4 goes out before p3, so p3 is third (D4 Q2).
    expect(ranks(sim.rounds)).toEqual({ p1: 1, p2: 2, p3: 3, p4: 4, p5: 5, p6: 5, p7: 7, p8: 7 });
  });

  it("standings with koTotalRounds given are the same", () => {
    expect(ranks(sim.rounds, { koTotalRounds: 3 })).toEqual(ranks(sim.rounds));
  });

  it("the winner bracket has three rounds", () => {
    expect(bracketWinnerRounds(sim.rounds, null)).toBe(3);
  });
});

describe("double elimination with withdrawn players", () => {
  // 8 players: p2 withdraws before the winner-bracket final, which becomes a walkover round (p1's bye).
  const sim = simulateArbiterDoubleElim(ids(8), {
    mode: "SINGLE_FINAL",
    whiteWins: (w, b) => num(w) < num(b),
    withdrawAfter: new Map([[2, ["p2"]]]),
  });

  it("the walkover is a winner round of one bye row", () => {
    const walkover = sim.rounds.find((x) => x.koBracketType === "WINNER" && x.koRoundIndex === 2)!;
    expect(walkover.games).toEqual([{ slot: 1, matchNumber: 1, a: "p1", b: null, aScore: 0, bScore: 0, open: 0 }]);
  });

  it("regression: p2 is out in the winner final it left, not second behind the champion", () => {
    // Out: p7, p8 (loser round 0), p2 (walkover), p5, p6 (loser round 1), p4, p3 (grand final).
    expect(ranks(sim.rounds, { withdrawn: new Set(["p2"]) })).toEqual({
      p1: 1,
      p3: 2,
      p4: 3,
      p5: 4,
      p6: 4,
      p2: 6,
      p7: 7,
      p8: 7,
    });
  });

  it("both grand finalists withdrawn before the grand final: nobody takes the title, they share rank 1", () => {
    const rounds = [R1, R2, R3, R4];
    expect(ranks(rounds, { withdrawn: new Set(["p1", "p2"]) })).toEqual({ p1: 1, p2: 1, p3: 3, p4: 4 });
  });

  it.each(["SINGLE_FINAL", "BRACKET_RESET"] as const)("%s: one grand finalist withdrawn before the grand final is second", (mode) => {
    expect(ranks([R1, R2, R3, R4], { withdrawn: new Set(["p1"]), grandFinalMode: mode })).toEqual({ p2: 1, p1: 2, p3: 3, p4: 4 });
  });

  it("BRACKET_RESET: the winner-bracket champion withdrawn before the reset loses it by walkover", () => {
    const rounds = [R1, R2, R3, R4, r(5, "GRAND_FINAL", 0, [g(1, "p1", "p2", "BLACK_WIN")])];
    expect(ranks(rounds, { withdrawn: new Set(["p1"]), grandFinalMode: "BRACKET_RESET" })).toEqual({ p2: 1, p1: 2, p3: 3, p4: 4 });
  });

  it("a withdrawn player already eliminated keeps the place earned", () => {
    expect(ranks([R1, R2, R3, R4], { withdrawn: new Set(["p4"]) })).toEqual({ p1: 1, p2: 1, p3: 3, p4: 4 });
  });

  it("a withdrawn player in an open grand final stays in (the arbiter scores the forfeit)", () => {
    const rounds = [R1, R2, R3, R4, r(5, "GRAND_FINAL", 0, [g(1, "p1", "p2", "NOT_PLAYED")])];
    expect(ranks(rounds, { withdrawn: new Set(["p1"]) })).toMatchObject({ p1: 1, p2: 1 });
  });
});

describe("single elimination bands and the third-place match", () => {
  const single = (rounds: BracketRound[], opts: Partial<BracketRankingInput> = {}) => ranks(rounds, { doubleElimination: false, ...opts });

  it("3 entrants: the top seed's bye; the opening loser is third, the final loser second", () => {
    const rounds = [r(1, "WINNER", 0, [g(1, "p1", null), g(2, "p2", "p3")]), r(2, "WINNER", 1, [g(1, "p1", "p2", "BLACK_WIN")])];
    expect(single(rounds)).toEqual({ p2: 1, p1: 2, p3: 3 });
  });

  it("5 entrants: the only opening loser is fifth, the semi-final losers share third", () => {
    const rounds = [
      r(1, "WINNER", 0, [g(1, "p1", null), g(2, "p4", "p5"), g(3, "p2", null), g(4, "p3", null)]),
      r(2, "WINNER", 1, [g(1, "p1", "p4"), g(2, "p2", "p3")]),
      r(3, "WINNER", 2, [g(1, "p1", "p2")]),
    ];
    expect(single(rounds)).toEqual({ p1: 1, p2: 2, p3: 3, p4: 3, p5: 5 });
    expect(single(rounds, { koTotalRounds: 3 })).toEqual({ p1: 1, p2: 2, p3: 3, p4: 3, p5: 5 });
  });

  it("6 entrants: two opening losers share fifth", () => {
    const rounds = [r(1, "WINNER", 0, [g(1, "p1", null), g(2, "p4", "p5"), g(3, "p2", null), g(4, "p3", "p6")])];
    expect(single(rounds)).toEqual({ p1: 1, p2: 1, p3: 1, p4: 1, p5: 5, p6: 5 });
  });

  it("a played third-place match splits 3 and 4; a drawn one with the arbiter's pick too", () => {
    const base = [
      r(1, "WINNER", 0, [g(1, "p1", "p4"), g(2, "p2", "p3")]),
      r(2, "WINNER", 1, [g(1, "p1", "p2")]),
    ];
    expect(single([...base, r(3, "THIRD_PLACE", 0, [g(1, "p4", "p3", "BLACK_WIN")])])).toEqual({ p1: 1, p2: 2, p3: 3, p4: 4 });
    expect(
      single([...base, r(3, "THIRD_PLACE", 0, [g(1, "p4", "p3", "DRAW")], { koManualResolutions: [{ slotNumber: 1, winnerId: "p4" }] })]),
    ).toEqual({ p1: 1, p2: 2, p4: 3, p3: 4 });
    expect(single([...base, r(3, "THIRD_PLACE", 0, [g(1, "p4", "p3", "DRAW")])])).toEqual({ p1: 1, p2: 2, p3: 3, p4: 3 });
  });

  it("the final still open: both finalists share rank 1", () => {
    const rounds = [r(1, "WINNER", 0, [g(1, "p1", "p4"), g(2, "p2", "p3")]), r(2, "WINNER", 1, [g(1, "p1", "p2", "NOT_PLAYED")])];
    expect(single(rounds)).toEqual({ p1: 1, p2: 1, p3: 3, p4: 3 });
  });

  it("rounds of another kind (placement) are ignored by the bracket ranking", () => {
    const rounds = [r(1, "WINNER", 0, [g(1, "p1", "p2")]), r(2, "PLACEMENT", 0, [g(1, "p2", "p1")])];
    expect(single(rounds)).toEqual({ p1: 1, p2: 2 });
  });
});

describe("matchOutcomes — when a match is decided", () => {
  const two = (games: BracketGame[], extra: Partial<BracketRound> = {}) => matchOutcomes([r(1, "WINNER", 0, games, extra)]);

  it("best of two: 1-0 with game 2 open is not decided (the lead does not exceed the open game)", () => {
    expect(two([g(1, "a", "b", "WHITE_WIN", 1), g(1, "b", "a", "NOT_PLAYED", 2)])[0].winner).toBeNull();
  });

  it("best of three: 2-0 with game 3 open is decided", () => {
    expect(two([g(1, "a", "b", "WHITE_WIN", 1), g(1, "b", "a", "BLACK_WIN", 2), g(1, "a", "b", "NOT_PLAYED", 3)])[0].winner).toBe("a");
  });

  it("points follow the player, not the colour: a wins game 1 as white and game 2 as black", () => {
    const out = two([g(1, "a", "b", "WHITE_WIN", 1), g(1, "b", "a", "BLACK_WIN", 2)]);
    expect(out[0]).toEqual({ slot: 1, a: "a", b: "b", winner: "a" });
  });

  it("1½-½ over two games is decided for the player with 1½", () => {
    expect(two([g(1, "a", "b", "DRAW", 1), g(1, "b", "a", "WHITE_WIN", 2)])[0].winner).toBe("b");
  });

  it("a bye row is no match", () => {
    expect(two([g(1, "a", null)])).toEqual([]);
  });

  it("a double forfeit (no points) is level: not decided", () => {
    expect(two([g(1, "a", "b", "DOUBLE_FORFEIT")])[0].winner).toBeNull();
  });
});

describe("team rounds (single-elimination brackets read the same way)", () => {
  it("open boards keep a team match undecided until the lead exceeds them", () => {
    const rounds = teamBracketRounds([
      {
        roundNumber: 1,
        koBracketType: "WINNER",
        koRoundIndex: 0,
        koTiebreakStage: null,
        koParentRoundNumber: null,
        koManualResolutions: null,
        teamPairings: [
          {
            koBracketSlot: 1,
            koMatchNumber: 1,
            homeTeamId: "A",
            awayTeamId: "B",
            homeScore: 2,
            awayScore: 0,
            boardPairings: [{ result: "WHITE_WIN" }, { result: "WHITE_WIN" }, { result: "NOT_PLAYED" }, { result: "NOT_PLAYED" }],
          },
          {
            koBracketSlot: 2,
            koMatchNumber: 1,
            homeTeamId: "C",
            awayTeamId: "D",
            homeScore: 2.5,
            awayScore: 0.5,
            boardPairings: [{ result: "WHITE_WIN" }, { result: "WHITE_WIN" }, { result: "DRAW" }, { result: "NOT_PLAYED" }],
          },
          { koBracketSlot: 3, koMatchNumber: 1, homeTeamId: "E", awayTeamId: null, homeScore: 0, awayScore: 0 },
        ],
      },
    ]);
    expect(matchOutcomes(rounds).map((o) => o.winner)).toEqual([null, "C"]);
    expect(ranks(rounds, { doubleElimination: false })).toEqual({ A: 1, B: 1, C: 1, D: 5, E: 1 });
  });
});
