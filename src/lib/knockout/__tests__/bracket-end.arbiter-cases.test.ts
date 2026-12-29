import { describe, test, expect } from "vitest";
import {
  individualBracketRounds,
  singleEliminationEndUndecided,
  undecidedMatches,
  type BracketRound,
} from "../bracket-ranking";

/**
 * Arbiter view: the one rule for "is the end of a single-elimination bracket
 * decided" — shared by the knockout generator (a level third-place match gets
 * its tiebreak sub-round) and the stage engine's `isComplete` (close,
 * transition, standings `decided`).
 */

type P = { koBracketSlot: number | null; koMatchNumber: number | null; whitePlayerId: string; blackPlayerId: string | null; result: string };
const g = (slot: number, w: string, b: string | null, result: string, n = 1): P => ({
  koBracketSlot: slot,
  koMatchNumber: n,
  whitePlayerId: w,
  blackPlayerId: b,
  result,
});
function round(
  roundNumber: number,
  koBracketType: string | null,
  koRoundIndex: number | null,
  pairings: P[],
  extra: Partial<Omit<BracketRound, "games">> = {},
): BracketRound {
  return individualBracketRounds([
    {
      roundNumber,
      koBracketType,
      koRoundIndex,
      koTiebreakStage: null,
      koParentRoundNumber: null,
      koManualResolutions: null,
      pairings,
      ...extra,
    },
  ])[0];
}

const SEMIS = round(1, "WINNER", 0, [g(1, "A", "B", "WHITE_WIN"), g(2, "C", "D", "BLACK_WIN")]);
const FINAL = round(2, "WINNER", 1, [g(1, "A", "D", "WHITE_WIN")]);
const on = { thirdPlaceMatch: true };
const off = { thirdPlaceMatch: false };

describe("undecidedMatches", () => {
  test("a decisive match is decided", () => {
    expect(undecidedMatches([FINAL])).toEqual([]);
  });

  test("a draw is undecided, with both sides named", () => {
    expect(undecidedMatches([round(3, "THIRD_PLACE", 0, [g(1, "B", "C", "DRAW")])])).toEqual([
      { slot: 1, a: "B", b: "C", winner: null },
    ]);
  });

  test("an unplayed game keeps the match open", () => {
    expect(undecidedMatches([round(3, "THIRD_PLACE", 0, [g(1, "B", "C", "NOT_PLAYED")])])).toHaveLength(1);
  });

  test("a bye row is no match", () => {
    expect(undecidedMatches([round(1, "WINNER", 0, [g(1, "A", null, "WHITE_WIN")])])).toEqual([]);
  });

  test("an empty chain has nothing undecided", () => {
    expect(undecidedMatches([])).toEqual([]);
  });

  test("a lead larger than the games still open decides", () => {
    const r = round(3, "THIRD_PLACE", 0, [
      g(1, "B", "C", "WHITE_WIN", 1),
      g(1, "C", "B", "BLACK_WIN", 2),
      g(1, "B", "C", "NOT_PLAYED", 3),
    ]);
    expect(undecidedMatches([r])).toEqual([]);
  });

  test("colours swapped between games are attributed by player, not by colour", () => {
    // B wins game 1 with white, C wins game 2 with white: 1–1.
    const r = round(3, "THIRD_PLACE", 0, [g(1, "B", "C", "WHITE_WIN", 1), g(1, "C", "B", "WHITE_WIN", 2)]);
    expect(undecidedMatches([r])).toHaveLength(1);
  });
});

describe("singleEliminationEndUndecided", () => {
  const third = (result: string, extra: Partial<Omit<BracketRound, "games">> = {}) =>
    round(3, "THIRD_PLACE", 0, [g(1, "B", "C", result)], extra);

  test("won final, won third place → decided", () => {
    expect(singleEliminationEndUndecided([SEMIS, FINAL, third("WHITE_WIN")], on)).toBe(false);
  });

  test("won final, drawn third place → undecided (on), decided (off)", () => {
    expect(singleEliminationEndUndecided([SEMIS, FINAL, third("DRAW")], on)).toBe(true);
    expect(singleEliminationEndUndecided([SEMIS, FINAL, third("DRAW")], off)).toBe(false);
  });

  test("drawn third place resolved by the arbiter's pick → decided", () => {
    expect(
      singleEliminationEndUndecided(
        [SEMIS, FINAL, third("DRAW", { koManualResolutions: [{ slotNumber: 1, winnerId: "B" }] })],
        on,
      ),
    ).toBe(false);
  });

  test("a malformed pick column resolves nothing", () => {
    expect(
      singleEliminationEndUndecided([SEMIS, FINAL, third("DRAW", { koManualResolutions: { slotNumber: 1 } })], on),
    ).toBe(true);
  });

  test("third-place tiebreak sub-round: unplayed → undecided, decisive → decided", () => {
    const t = third("DRAW");
    const open = round(4, "THIRD_PLACE", 0, [g(1, "B", "C", "NOT_PLAYED")], {
      koTiebreakStage: "BLITZ",
      koParentRoundNumber: 3,
    });
    const won = round(4, "THIRD_PLACE", 0, [g(1, "B", "C", "BLACK_WIN")], {
      koTiebreakStage: "BLITZ",
      koParentRoundNumber: 3,
    });
    expect(singleEliminationEndUndecided([SEMIS, FINAL, t, open], on)).toBe(true);
    expect(singleEliminationEndUndecided([SEMIS, FINAL, t, won], on)).toBe(false);
  });

  test("a sub-round whose parent link is broken still joins the third-place chain (same bracket and index)", () => {
    const t = third("DRAW");
    const won = round(4, "THIRD_PLACE", 0, [g(1, "B", "C", "BLACK_WIN")], {
      koTiebreakStage: "RAPID",
      koParentRoundNumber: 99,
    });
    expect(singleEliminationEndUndecided([SEMIS, FINAL, t, won], on)).toBe(false);
  });

  test("the final is the deepest winner-bracket round, not the latest round number", () => {
    // Third place paired with a higher number than the final; the semis are decided.
    expect(singleEliminationEndUndecided([FINAL, SEMIS], off)).toBe(false);
    const levelFinal = round(2, "WINNER", 1, [g(1, "A", "D", "DRAW")]);
    expect(singleEliminationEndUndecided([SEMIS, levelFinal, third("WHITE_WIN")], on)).toBe(true);
  });

  test("a level final with a winning Armageddon sub-round → decided (black's draw odds)", () => {
    const levelFinal = round(2, "WINNER", 1, [g(1, "A", "D", "DRAW")]);
    const arm = round(3, "WINNER", 1, [g(1, "A", "D", "DRAW")], {
      koTiebreakStage: "ARMAGEDDON",
      koParentRoundNumber: 2,
    });
    expect(singleEliminationEndUndecided([SEMIS, levelFinal, arm], off)).toBe(false);
  });

  test("no rounds at all → nothing undecided (the caller's 'final played' check comes first)", () => {
    expect(singleEliminationEndUndecided([], on)).toBe(false);
  });

  test("a hand-made round without games says nothing", () => {
    const empty = round(4, "THIRD_PLACE", 0, []);
    expect(singleEliminationEndUndecided([SEMIS, FINAL, empty], on)).toBe(false);
  });
});
