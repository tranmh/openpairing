import { describe, expect, test } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import {
  DEFAULT_FORCE_COMPLETE_RESULT,
  FORCE_COMPLETE_RESULTS,
  openIndividualGames,
  openTeamBoards,
  type ForceGameRow,
} from "../force-complete";
import { gameResultToBlackScore, gameResultToScore } from "@/lib/pairing/converter";

const g = (id: string, result: GameResult, extra: Partial<ForceGameRow> = {}): ForceGameRow => ({
  id,
  result,
  whitePlayerId: `w-${id}`,
  blackPlayerId: `b-${id}`,
  boardNumber: 1,
  koBracketSlot: null,
  koMatchNumber: null,
  ...extra,
});

describe("force-complete selection", () => {
  test("the default result scores 0–0 and is a forfeit", () => {
    expect(DEFAULT_FORCE_COMPLETE_RESULT).toBe("DOUBLE_FORFEIT");
    expect(gameResultToScore("DOUBLE_FORFEIT")).toBe(0);
    expect(gameResultToBlackScore("DOUBLE_FORFEIT")).toBe(0);
    expect(FORCE_COMPLETE_RESULTS).not.toContain("NOT_PLAYED");
    expect(FORCE_COMPLETE_RESULTS).not.toContain("WHITE_WIN");
  });

  test.each(["SWISS", "ROUND_ROBIN", "WAM"] as const)("%s: every NOT_PLAYED game with two players", (type) => {
    const games = [
      g("a", "NOT_PLAYED"),
      g("b", "DRAW"),
      g("bye", "NOT_PLAYED", { blackPlayerId: null }),
      g("c", "NOT_PLAYED"),
    ];
    expect(openIndividualGames(games, { koTiebreakStage: null }, { type, koGamesPerMatch: null })).toEqual(["a", "c"]);
  });

  test("KNOCKOUT: undecided matches only; a tiebreak round uses its stage's game count", () => {
    const games = [
      g("x1", "WHITE_WIN", { koBracketSlot: 1, koMatchNumber: 1, whitePlayerId: "A", blackPlayerId: "B" }),
      g("x2", "NOT_PLAYED", { koBracketSlot: 1, koMatchNumber: 2, whitePlayerId: "B", blackPlayerId: "A" }),
    ];
    // Classical best of 1: game 1 decided the match → nothing open.
    expect(openIndividualGames(games, { koTiebreakStage: null }, { type: "KNOCKOUT", koGamesPerMatch: 1 })).toEqual([]);
    // RAPID tiebreak (2 games): 1–0 with one to go → still open.
    expect(openIndividualGames(games, { koTiebreakStage: "RAPID" }, { type: "KNOCKOUT", koGamesPerMatch: 1 })).toEqual(["x2"]);
  });

  test("team boards: open boards with two players", () => {
    expect(
      openTeamBoards([
        { id: "1", result: "NOT_PLAYED", blackPlayerId: "p" },
        { id: "2", result: "WHITE_WIN", blackPlayerId: "p" },
        { id: "3", result: "NOT_PLAYED", blackPlayerId: null },
      ]),
    ).toEqual(["1"]);
  });
});

/** Final review, finding 9: the round's own system decides, not the tournament type. */
describe("openIndividualGames — the round's own system decides", () => {
  // Best of three, 2–0 after two games (slot 1); slot 2 untouched.
  const games = [
    g("s1g1", "WHITE_WIN", { koBracketSlot: 1, koMatchNumber: 1, whitePlayerId: "A", blackPlayerId: "B" }),
    g("s1g2", "BLACK_WIN", { koBracketSlot: 1, koMatchNumber: 2, whitePlayerId: "B", blackPlayerId: "A" }),
    g("s1g3", "NOT_PLAYED", { koBracketSlot: 1, koMatchNumber: 3, whitePlayerId: "A", blackPlayerId: "B" }),
    g("s2g1", "NOT_PLAYED", { koBracketSlot: 2, koMatchNumber: 1, whitePlayerId: "C", blackPlayerId: "D" }),
  ];
  const swiss = { type: "SWISS" as const, koGamesPerMatch: 3 };

  test("a knockout stage of a Swiss pipeline: the decided match's unplayed game is not forced", () => {
    expect(
      openIndividualGames(games, { koTiebreakStage: null, pairingSystem: "KNOCKOUT", koRoundIndex: 1 }, swiss),
    ).toEqual(["s2g1"]);
  });

  test("an unstamped round falls back to its stage's system", () => {
    expect(
      openIndividualGames(games, { koTiebreakStage: null, pairingSystem: null, stagePairingSystem: "KNOCKOUT" }, swiss),
    ).toEqual(["s2g1"]);
  });

  test("a Swiss round forces every open game", () => {
    expect(openIndividualGames(games, { koTiebreakStage: null, pairingSystem: "SWISS" }, swiss)).toEqual([
      "s1g3",
      "s2g1",
    ]);
  });
});
