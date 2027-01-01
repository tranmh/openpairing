import { describe, expect, it } from "vitest";
import { supersededGames, type MatchViewRound } from "../match-view";

const A = { id: "a", name: "A" };
const B = { id: "b", name: "B" };
/** A best of four (A white in the odd games) and, with `armageddon`, its Armageddon with A black. */
function match(results: string[], armageddon?: string): MatchViewRound[] {
  const round = (roundNumber: number, extra: object, games: MatchViewRound["games"]) =>
    ({ roundNumber, status: "COMPLETED", koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: null, koParentRoundNumber: null, koManualResolutions: null, ...extra, games }) as MatchViewRound;
  const game = (id: string, n: number, result: string, aWhite: boolean) =>
    ({ id, boardNumber: 1, result, koBracketSlot: 1, koMatchNumber: n, white: aWhite ? A : B, black: aWhite ? B : A }) as MatchViewRound["games"][number];
  const head = round(1, {}, results.map((r, i) => game(`g${i + 1}`, i + 1, r, i % 2 === 0)));
  return armageddon ? [head, round(2, { koTiebreakStage: "ARMAGEDDON", koParentRoundNumber: 1 }, [game("arm", 1, armageddon, false)])] : [head];
}
const ids = (...args: Parameters<typeof supersededGames>) => supersededGames(...args).map((g) => g.pairingId);
// A wins as White, then as Black, B wins the other two: 2:2.
const LEVEL = ["WHITE_WIN", "BLACK_WIN", "BLACK_WIN", "WHITE_WIN"];

describe("supersededGames", () => {
  it("a game after the decision: 3:0 leaves game 4 out", () => {
    expect(ids(match(LEVEL), "g3", "WHITE_WIN")).toEqual(["g4"]);
  });

  it("the Armageddon of a match no longer level", () => {
    expect(ids(match(LEVEL, "DRAW"), "g4", "DRAW")).toEqual(["arm"]);
  });

  it("both, in play order; an unplayed Armageddon needs no confirmation", () => {
    expect(ids(match(LEVEL, "WHITE_WIN"), "g3", "WHITE_WIN")).toEqual(["g4", "arm"]);
    expect(ids(match(LEVEL, "NOT_PLAYED"), "g4", "DRAW")).toEqual([]);
  });

  it("nothing when the match stays level or goes on", () => {
    expect(ids(match(LEVEL, "DRAW"), "g3", "BLACK_WIN_FORFEIT")).toEqual([]);
    expect(ids(match(["WHITE_WIN", "NOT_PLAYED", "NOT_PLAYED", "NOT_PLAYED"]), "g1", "DRAW")).toEqual([]);
  });
});
