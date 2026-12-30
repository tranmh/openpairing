/** Which tiebreak games a match chain needs, or has too much (`planTiebreakChanges`). */
import { describe, expect, it } from "vitest";
import type { MatchViewGame, MatchViewRound } from "@/lib/knockout/match-view";
import { planTiebreakChanges } from "../ko-tiebreak-auto";

const side = (id: string) => ({ id, name: id, seed: 0 });
const game = (id: string, white: string, black: string, result: string, slot = 1, no = 1): MatchViewGame => ({
  id,
  boardNumber: 10 + slot,
  result,
  koBracketSlot: slot,
  koMatchNumber: no,
  white: side(white),
  black: side(black),
});
const round = (roundNumber: number, games: MatchViewGame[], stage: string | null = null, parent: number | null = null): MatchViewRound => ({
  roundNumber,
  status: "IN_PROGRESS",
  koBracketType: "WINNER",
  koRoundIndex: 0,
  koTiebreakStage: stage,
  koParentRoundNumber: parent,
  koManualResolutions: null,
  games,
});
const ACTIVE = new Set(["A", "B", "C", "D"]);
const plan = (chain: MatchViewRound[], policy: "ARMAGEDDON" | "BLITZ_ARMAGEDDON" | "MANUAL" | "FIDE_FULL" = "ARMAGEDDON", active = ACTIVE) =>
  planTiebreakChanges(chain, { policy, active });

/** Best of four at 2:2; match 2 still under way. */
const LEVEL = [
  game("1", "A", "B", "WHITE_WIN", 1, 1),
  game("2", "B", "A", "WHITE_WIN", 1, 2),
  game("3", "A", "B", "DRAW", 1, 3),
  game("4", "B", "A", "DRAW", 1, 4),
];
const OPEN = [game("5", "C", "D", "WHITE_WIN", 2, 1), game("6", "D", "C", "NOT_PLAYED", 2, 2)];

describe("planTiebreakChanges", () => {
  it("2:2 in a best of four: an Armageddon for this match alone, game 1's White has Black, on the match's board", () => {
    expect(plan([round(1, [...LEVEL, ...OPEN])])).toEqual({
      add: [
        {
          stage: "ARMAGEDDON",
          parentRoundNumber: 1,
          existingRoundNumber: null,
          rows: [{ boardNumber: 11, whitePlayerId: "B", blackPlayerId: "A", result: "NOT_PLAYED", koBracketSlot: 1, koMatchNumber: 1 }],
        },
      ],
      removePairingIds: [],
    });
  });

  it("blitz first where the policy says so: two games, colours alternating", () => {
    const { add } = plan([round(1, LEVEL)], "BLITZ_ARMAGEDDON");
    expect(add[0].stage).toBe("BLITZ");
    expect(add[0].rows.map((r) => r.whitePlayerId)).toEqual(["A", "B"]);
  });

  it("a second level match joins the round that exists", () => {
    const { add } = plan([round(1, [...LEVEL, game("5", "C", "D", "DRAW", 2)]), round(2, [game("a", "B", "A", "NOT_PLAYED")], "ARMAGEDDON", 1)]);
    expect(add.map((a) => [a.existingRoundNumber, a.rows.map((r) => r.koBracketSlot)])).toEqual([[2, [2]]]);
  });

  it.each([
    ["the policy MANUAL", "MANUAL", ACTIVE, LEVEL],
    ["a withdrawn player", "ARMAGEDDON", new Set(["A"]), LEVEL],
    ["a double forfeit", "ARMAGEDDON", ACTIVE, [game("1", "A", "B", "DOUBLE_FORFEIT")]],
    ["a decided match", "ARMAGEDDON", ACTIVE, [game("1", "A", "B", "WHITE_WIN")]],
  ] as const)("nothing for %s", (_what, policy, active, games) => {
    expect(plan([round(1, [...games])], policy, active as Set<string>).add).toEqual([]);
  });

  it("nothing more once the Armageddon is there, or decided", () => {
    for (const result of ["NOT_PLAYED", "DRAW", "WHITE_WIN"]) {
      expect(plan([round(1, LEVEL), round(2, [game("a", "B", "A", result)], "ARMAGEDDON", 1)])).toEqual({ add: [], removePairingIds: [] });
    }
  });

  it("a corrected result: the unplayed Armageddon goes, a played one stays", () => {
    const corrected = [...LEVEL.slice(0, 3), game("4", "B", "A", "BLACK_WIN", 1, 4)];
    expect(plan([round(1, corrected), round(2, [game("a", "B", "A", "NOT_PLAYED")], "ARMAGEDDON", 1)]).removePairingIds).toEqual(["a"]);
    expect(plan([round(1, corrected), round(2, [game("a", "B", "A", "DRAW")], "ARMAGEDDON", 1)]).removePairingIds).toEqual([]);
  });

  it("a result taken back while the match runs again: the Armageddon goes too", () => {
    const open = [...LEVEL.slice(0, 3), game("4", "B", "A", "NOT_PLAYED", 1, 4)];
    expect(plan([round(1, open), round(2, [game("a", "B", "A", "NOT_PLAYED")], "ARMAGEDDON", 1)])).toEqual({ add: [], removePairingIds: ["a"] });
  });
});
