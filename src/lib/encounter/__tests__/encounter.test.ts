import { describe, expect, it } from "vitest";
import type { EncounterScoring, GameResult } from "@/generated/prisma/client";
import { ENCOUNTER_DEFAULTS, encounterConfigOf, encounterConfigOfRound, type EncounterConfig } from "../config";
import { encounterScoreFor, encounterScoreLabel } from "../display";
import { encounterState, enterEncounterGame, fillEncounter } from "../games";
import { tableEngineInput, allocatedByeResult } from "../pairing-input";
import { encounterGameDifference, encounterPoints } from "../points";
import { encounterIssues } from "../settings";
import { expandEncounter } from "../single-games";

const W = "WHITE_WIN", B = "BLACK_WIN", D = "DRAW", O = "NOT_PLAYED";
const config = (o: Partial<EncounterConfig> = {}): EncounterConfig => ({
  games: 3,
  mode: "FIXED_GAMES",
  drawsAllowed: true,
  points: { win: 1, draw: 0.5, loss: 0 },
  scoring: "GAMES",
  ...o,
});
const bestOf = (games: number, o: Partial<EncounterConfig> = {}) => config({ games, mode: "BEST_OF", ...o });
/** A row as it is stored once `games` are entered. */
const row = (games: GameResult[], c: EncounterConfig) => ({
  blackPlayerId: "b",
  result: encounterState(games, c).result,
  encounterResults: games,
});

describe("which rounds have encounters", () => {
  it("one game per round is the behaviour before encounters", () => {
    expect(encounterConfigOf(ENCOUNTER_DEFAULTS)).toBeNull();
    expect(encounterConfigOf({})).toBeNull();
    expect(encounterConfigOf({ encounterGames: NaN })).toBeNull();
  });

  it("only rounds of the individual Swiss system", () => {
    const t = { ...ENCOUNTER_DEFAULTS, encounterGames: 3, type: "SWISS" };
    expect(encounterConfigOfRound(t, {})?.games).toBe(3);
    expect(encounterConfigOfRound(t, { pairingSystem: "KNOCKOUT" })).toBeNull();
    expect(encounterConfigOfRound(t, { koRoundIndex: 0 })).toBeNull();
    for (const type of ["ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"]) {
      expect(encounterConfigOfRound({ ...t, type }, {})).toBeNull();
    }
  });
});

describe("fixed number of games", () => {
  it("is over only after every game, even when decided", () => {
    const open = encounterState([W, W, O], config());
    expect(open).toMatchObject({ finished: false, result: O, score: { white: 2, black: 0 } });
    expect(open.notNeeded).toEqual([false, false, false]);
    expect(encounterState([W, W, B], config())).toMatchObject({ finished: true, result: W, score: { white: 2, black: 1 } });
  });

  it("can end level", () => {
    expect(encounterState([W, B], config({ games: 2 })).result).toBe(D);
    expect(encounterState([D, D, D], config())).toMatchObject({ result: D, score: { white: 1.5, black: 1.5 } });
  });

  it("takes games in any order and corrects or clears them", () => {
    const third = enterEncounterGame(null, 3, B, config());
    expect(third).toMatchObject({ ok: true, results: [O, O, B] });
    expect(enterEncounterGame([W, W, B], 3, W, config())).toMatchObject({ ok: true, results: [W, W, W] });
    expect(enterEncounterGame([W, W, B], 1, O, config())).toMatchObject({ ok: true, state: { finished: false, result: O } });
    expect(enterEncounterGame([W, O, O], 1, O, config())).toMatchObject({ ok: true, results: null });
  });
});

describe("best of N", () => {
  it("ends once nobody can catch up; the rest is not needed", () => {
    const state = encounterState([W, W, O], bestOf(3));
    expect(state).toMatchObject({ finished: true, result: W, notNeeded: [false, false, true] });
    expect(encounterState([W, B, O], bestOf(3)).finished).toBe(false);
  });

  it("counts draws: a lead above the open games decides", () => {
    expect(encounterState([D, W, O], bestOf(3)).finished).toBe(false);
    expect(encounterState([D, W, D], bestOf(3))).toMatchObject({ finished: true, result: W });
    expect(encounterState([W, D, W, O, O], bestOf(5)).finished).toBe(false);
    expect(encounterState([W, D, W, D, O], bestOf(5))).toMatchObject({ finished: true, notNeeded: [false, false, false, false, true] });
  });

  it("refuses a game after the decision and a game before its predecessor", () => {
    expect(enterEncounterGame([W, W, O], 3, B, bestOf(3))).toEqual({
      ok: false,
      error: { code: "encounterGameNotNeeded", params: { game: 3 } },
    });
    expect(enterEncounterGame([W, O, O], 3, B, bestOf(3))).toEqual({
      ok: false,
      error: { code: "encounterPreviousGameOpen", params: { game: 2 } },
    });
  });

  it("a correction reopens the encounter, or asks to clear a later game first", () => {
    expect(enterEncounterGame([W, W, O], 2, B, bestOf(3))).toMatchObject({ ok: true, state: { finished: false, result: O } });
    expect(enterEncounterGame([W, B, W], 2, W, bestOf(3))).toEqual({
      ok: false,
      error: { code: "encounterClearLaterGames", params: { game: 3 } },
    });
  });

  it("filling stops at the decision", () => {
    expect(fillEncounter([W, O, O], "WHITE_WIN_FORFEIT", bestOf(3))).toEqual([W, "WHITE_WIN_FORFEIT", O]);
  });
});

describe("without draws", () => {
  it.each([D, "DRAW_FORFEIT", "DOUBLE_FORFEIT"] as const)("refuses %s", (result) => {
    expect(enterEncounterGame(null, 1, result, config({ drawsAllowed: false }))).toEqual({
      ok: false,
      error: { code: "encounterDrawNotAllowed" },
    });
  });

  it("needs an odd number of games", () => {
    const settings = { ...ENCOUNTER_DEFAULTS, type: "SWISS", encounterDrawsAllowed: false };
    expect(encounterIssues({ ...settings, encounterGames: 2 })).toEqual(["oddGames"]);
    expect(encounterIssues({ ...settings, encounterGames: 3 })).toEqual([]);
    expect(encounterIssues({ ...settings, encounterGames: 1 })).toEqual([]);
    expect(encounterIssues({ ...settings, encounterGames: 2, type: "ROUND_ROBIN" })).toEqual(["oddGames"]);
    expect(encounterIssues({ ...settings, encounterGames: 2, type: "SWISS_TEAM" })).toEqual([]);
  });
});

it("the settings name every other combination that is not possible", () => {
  const settings = { ...ENCOUNTER_DEFAULTS, type: "SWISS", encounterGames: 3 };
  expect(encounterIssues({ ...settings, encounterPointsWin: 1, encounterPointsDraw: 2 })).toEqual(["pointsOrder"]);
  expect(encounterIssues({ ...settings, encounterPointsWin: 0, encounterPointsDraw: 0 })).toEqual(["pointsOrder"]);
  expect(encounterIssues({ ...settings, fideMode: "ACTIVE", accelerationType: "BAKU", onlinePlay: true })).toEqual([
    "fideMode",
    "acceleration",
    "onlinePlay",
  ]);
});

describe("points in the table", () => {
  const points = { win: 3, draw: 1, loss: 0.5 };
  const both = (games: GameResult[], c: EncounterConfig) => [encounterPoints(row(games, c), true, c), encounterPoints(row(games, c), false, c)];

  it("every single game scores", () => {
    expect(both([W, D, B], config({ points }))).toEqual([4.5, 4.5]);
    expect(both([W, W, B], config({ points }))).toEqual([6.5, 4]);
    // Best of 3 over after two games: only the games played count.
    expect(both([W, W, O], bestOf(3, { points }))).toEqual([6, 1]);
  });

  it.each<EncounterScoring>(["MATCH", "MATCH_THEN_GAME_DIFFERENCE"])("only the outcome scores (%s)", (scoring) => {
    expect(both([W, W, B], config({ points, scoring }))).toEqual([3, 0.5]);
    expect(both([W, D, B], config({ points, scoring }))).toEqual([1, 1]);
    expect(both([W, W, O], bestOf(3, { points, scoring }))).toEqual([3, 0.5]);
  });

  it("an open encounter scores nothing yet", () => {
    expect(both([W, W, O], config())).toEqual([0, 0]);
  });

  it("the game difference is games won minus games lost", () => {
    const c = config({ scoring: "MATCH_THEN_GAME_DIFFERENCE" });
    expect(encounterGameDifference(row([W, W, B], c), true, c)).toBe(1);
    expect(encounterGameDifference(row([W, W, B], c), false, c)).toBe(-1);
    expect(encounterGameDifference(row([D, D, W], c), true, c)).toBe(1);
  });
});

describe("bye", () => {
  const bye = { blackPlayerId: null, result: "BYE" as const };

  it.each([
    [2, 2],
    [3, 2],
    [4, 3],
    [5, 3],
  ])("every game scores: of %i games it counts %i wins", (games, wins) => {
    expect(encounterPoints(bye, true, config({ games, points: { win: 3, draw: 1, loss: 0 } }))).toBe(wins * 3);
    expect(encounterPoints(bye, true, bestOf(games))).toBe(wins);
    expect(encounterGameDifference(bye, true, config({ games }))).toBe(wins);
  });

  it("the outcome scores: a won encounter", () => {
    expect(encounterPoints(bye, true, config({ scoring: "MATCH", points: { win: 2, draw: 1, loss: 0 } }))).toBe(2);
  });

  it("is a full bye whatever pointsForBye says, but only with encounters", () => {
    expect(allocatedByeResult({ ...ENCOUNTER_DEFAULTS, encounterGames: 3, pointsForBye: 0.5 })).toBe("BYE");
    expect(allocatedByeResult({ ...ENCOUNTER_DEFAULTS, pointsForBye: 0.5 })).toBe("HALF_POINT_BYE");
  });
});

describe("what the engine pairs by", () => {
  const rounds = [
    {
      roundNumber: 1,
      pairings: [
        { whitePlayerId: "a", ...row([W, W, B], config()) },
        { whitePlayerId: "c", blackPlayerId: null, result: "BYE" as const },
      ],
    },
    { roundNumber: 2, pairings: [{ whitePlayerId: "a", blackPlayerId: "c", result: "WHITE_WIN_FORFEIT" as const, encounterResults: ["WHITE_WIN_FORFEIT", "WHITE_WIN_FORFEIT", "WHITE_WIN_FORFEIT"] }] },
  ];

  it("the table points before each round, and the pairs that met by forfeit", () => {
    const input = tableEngineInput({ ...ENCOUNTER_DEFAULTS, encounterGames: 3, type: "SWISS" }, rounds, 3)!;
    expect(input.scoreHistory.map((m) => Object.fromEntries(m))).toEqual([{}, { a: 2, b: 1, c: 2 }, { a: 5, b: 1, c: 2 }]);
    expect(input.metPairs).toEqual([{ player1Id: "a", player2Id: "c" }]);
  });

  it("nothing with one game per round", () => {
    expect(tableEngineInput({ ...ENCOUNTER_DEFAULTS, type: "SWISS" }, rounds, 3)).toBeNull();
  });
});

describe("single games for ratings", () => {
  it("colours alternate, results are mirrored, open games left out", () => {
    const pairing = {
      whitePlayerId: "a",
      blackPlayerId: "b",
      whitePlayer: { name: "A" },
      blackPlayer: { name: "B" },
      result: W as string,
      encounterResults: [W, W, O],
    };
    expect(expandEncounter(pairing).map((g) => [g.whitePlayerId, g.whitePlayer.name, g.blackPlayerId, g.result])).toEqual([
      ["a", "A", "b", W],
      ["b", "B", "a", B],
    ]);
  });

  it("an ordinary pairing and a bye stay as they are", () => {
    const game = { whitePlayerId: "a", blackPlayerId: "b", result: D };
    const bye = { whitePlayerId: "a", blackPlayerId: null, result: "BYE" };
    expect(expandEncounter(game)[0]).toBe(game);
    expect(expandEncounter(bye)[0]).toBe(bye);
  });
});

it("the score reads 2 : 1, from either side", () => {
  expect(encounterScoreLabel({ encounterResults: [W, D, D] })).toBe("2 : 1");
  expect(encounterScoreLabel({ encounterResults: [D, O, O] })).toBe("½ : ½");
  expect(encounterScoreFor({ encounterResults: [W, D, O] }, false)).toBe("½:1½");
  expect(encounterScoreLabel({ encounterResults: null })).toBeNull();
});
