import type { GameResult } from "@/generated/prisma/client";
import { describe, it, expect } from "vitest";
import {
  classifyChanges,
  lineupResultBoard,
  validateIndividualResults,
  validateLineupUpdates,
  validateTeamBoardResults,
  type LineupTeamPairing,
} from "../validate";

describe("validateIndividualResults", () => {
  const pairings = [
    { id: "p1", blackPlayerId: "b1" },
    { id: "p2", blackPlayerId: "b2" },
    { id: "bye", blackPlayerId: null },
  ];

  it("accepts results for the round's non-bye pairings", () => {
    expect(validateIndividualResults(pairings, [{ pairingId: "p1" }, { pairingId: "p2" }])).toBeNull();
  });

  it("accepts an empty result list", () => {
    expect(validateIndividualResults(pairings, [])).toBeNull();
  });

  it("rejects a pairing outside the round with its id", () => {
    expect(validateIndividualResults(pairings, [{ pairingId: "zz" }])).toEqual({
      code: "pairingNotInRound",
      params: { pairingId: "zz" },
    });
  });

  it("rejects a bye pairing", () => {
    expect(validateIndividualResults(pairings, [{ pairingId: "bye" }])).toEqual({
      code: "cannotUpdateByeResult",
    });
  });

  it("answers the first offending entry: bye before foreign", () => {
    expect(validateIndividualResults(pairings, [{ pairingId: "bye" }, { pairingId: "zz" }])).toEqual({
      code: "cannotUpdateByeResult",
    });
  });

  it("answers the first offending entry: foreign before bye", () => {
    expect(
      validateIndividualResults(pairings, [{ pairingId: "p1" }, { pairingId: "zz" }, { pairingId: "bye" }]),
    ).toEqual({ code: "pairingNotInRound", params: { pairingId: "zz" } });
  });
});

describe("validateTeamBoardResults", () => {
  const teamPairings = [
    { awayTeamId: "away", boardPairings: [{ id: "bp1" }, { id: "bp2" }] },
    { awayTeamId: null, boardPairings: [{ id: "byeBp" }] },
  ];

  it("accepts boards of real matches", () => {
    expect(validateTeamBoardResults(teamPairings, [{ boardPairingId: "bp1" }, { boardPairingId: "bp2" }])).toBeNull();
  });

  it("rejects a board outside the round with its id", () => {
    expect(validateTeamBoardResults(teamPairings, [{ boardPairingId: "zz" }])).toEqual({
      code: "boardPairingNotInRound",
      params: { boardPairingId: "zz" },
    });
  });

  it("rejects a board of a bye team pairing", () => {
    expect(validateTeamBoardResults(teamPairings, [{ boardPairingId: "byeBp" }])).toEqual({
      code: "cannotUpdateByeBoardResult",
    });
  });

  it("answers the first offending entry", () => {
    expect(
      validateTeamBoardResults(teamPairings, [{ boardPairingId: "byeBp" }, { boardPairingId: "zz" }]),
    ).toEqual({ code: "cannotUpdateByeBoardResult" });
    expect(
      validateTeamBoardResults(teamPairings, [{ boardPairingId: "zz" }, { boardPairingId: "byeBp" }]),
    ).toEqual({ code: "boardPairingNotInRound", params: { boardPairingId: "zz" } });
  });
});

describe("validateLineupUpdates", () => {
  // Board 1: home white (h1) vs away black (a1). Board 2: away white (a2) vs home black (h2).
  function match(overrides: Partial<Record<"bp1" | "bp2", { result?: GameResult }>> = {}): LineupTeamPairing {
    return {
      boardPairings: [
        { id: "bp1", result: overrides.bp1?.result ?? "NOT_PLAYED", whitePlayerId: "h1", blackPlayerId: "a1" },
        { id: "bp2", result: overrides.bp2?.result ?? "NOT_PLAYED", whitePlayerId: "a2", blackPlayerId: "h2" },
      ],
      homeTeam: { members: [{ playerId: "h1" }, { playerId: "h2" }, { playerId: "h3" }] },
      awayTeam: { members: [{ playerId: "a1" }, { playerId: "a2" }, { playerId: "a3" }] },
    };
  }

  it("accepts a valid swap on a home-white board", () => {
    expect(
      validateLineupUpdates([match()], [{ boardPairingId: "bp1", whitePlayerId: "h3", blackPlayerId: "a3" }]),
    ).toBeNull();
  });

  it("accepts a valid swap on an away-white board", () => {
    expect(
      validateLineupUpdates([match()], [{ boardPairingId: "bp2", whitePlayerId: "a3", blackPlayerId: "h3" }]),
    ).toBeNull();
  });

  it("rejects a board outside the round", () => {
    expect(
      validateLineupUpdates([match()], [{ boardPairingId: "zz", whitePlayerId: "h3", blackPlayerId: "a3" }]),
    ).toEqual({ code: "boardPairingNotInRound", params: { boardPairingId: "zz" } });
  });

  it("rejects a board that already has a result (any non-NOT_PLAYED, bye results too)", () => {
    for (const result of ["WHITE_WIN", "DRAW", "BYE", "DOUBLE_FORFEIT"] as const) {
      expect(
        validateLineupUpdates(
          [match({ bp1: { result } })],
          [{ boardPairingId: "bp1", whitePlayerId: "h3", blackPlayerId: "a3" }],
        ),
      ).toEqual({ code: "cannotChangeLineupAfterResult" });
    }
  });

  it("online play: a started game (ACTIVE, PAUSED, FINISHED) locks the board like a result, an aborted one does not", () => {
    const withGame = (status: string): LineupTeamPairing => {
      const m = match();
      return { ...m, boardPairings: m.boardPairings.map((b) => (b.id === "bp1" ? { ...b, onlineGame: { status } } : b)) };
    };
    const update = [{ boardPairingId: "bp1", whitePlayerId: "h3", blackPlayerId: "a3" }];
    for (const status of ["ACTIVE", "PAUSED", "FINISHED"]) {
      expect(validateLineupUpdates([withGame(status)], update)).toEqual({ code: "cannotChangeLineupAfterResult" });
    }
    expect(validateLineupUpdates([withGame("ABORTED")], update)).toBeNull();
    expect(lineupResultBoard([{ ...withGame("PAUSED"), boardPairings: withGame("PAUSED").boardPairings.map((b) => ({ ...b, boardNumber: 7 })) }], update)).toBe(7);
  });

  it("result check wins over the team-membership check", () => {
    expect(
      validateLineupUpdates(
        [match({ bp1: { result: "DRAW" } })],
        [{ boardPairingId: "bp1", whitePlayerId: "a3", blackPlayerId: "h3" }],
      ),
    ).toEqual({ code: "cannotChangeLineupAfterResult" });
  });

  it("home-white board: white must be home, then black must be away", () => {
    expect(
      validateLineupUpdates([match()], [{ boardPairingId: "bp1", whitePlayerId: "a3", blackPlayerId: "h3" }]),
    ).toEqual({ code: "playerNotInHomeTeam", params: { playerId: "a3" } });
    expect(
      validateLineupUpdates([match()], [{ boardPairingId: "bp1", whitePlayerId: "h3", blackPlayerId: "h2" }]),
    ).toEqual({ code: "playerNotInAwayTeam", params: { playerId: "h2" } });
  });

  it("away-white board: white must be away, then black must be home", () => {
    expect(
      validateLineupUpdates([match()], [{ boardPairingId: "bp2", whitePlayerId: "h3", blackPlayerId: "a3" }]),
    ).toEqual({ code: "playerNotInAwayTeam", params: { playerId: "h3" } });
    expect(
      validateLineupUpdates([match()], [{ boardPairingId: "bp2", whitePlayerId: "a3", blackPlayerId: "a1" }]),
    ).toEqual({ code: "playerNotInHomeTeam", params: { playerId: "a1" } });
  });

  it("a match without an away team has no away members", () => {
    const tp: LineupTeamPairing = { ...match(), awayTeam: null };
    expect(
      validateLineupUpdates([tp], [{ boardPairingId: "bp1", whitePlayerId: "h3", blackPlayerId: "a3" }]),
    ).toEqual({ code: "playerNotInAwayTeam", params: { playerId: "a3" } });
  });

  it("rejects a player who would sit on two boards", () => {
    // h2 already plays black on bp2.
    expect(
      validateLineupUpdates([match()], [{ boardPairingId: "bp1", whitePlayerId: "h2", blackPlayerId: "a3" }]),
    ).toEqual({ code: "duplicatePlayerOnBoards" });
  });

  it("checks every update's membership before any duplicate check", () => {
    expect(
      validateLineupUpdates(
        [match()],
        [
          { boardPairingId: "bp1", whitePlayerId: "h2", blackPlayerId: "a3" },
          { boardPairingId: "bp2", whitePlayerId: "zz", blackPlayerId: "h3" },
        ],
      ),
    ).toEqual({ code: "playerNotInAwayTeam", params: { playerId: "zz" } });
  });

  it("swapping two boards' players together is accepted", () => {
    expect(
      validateLineupUpdates(
        [match()],
        [
          { boardPairingId: "bp1", whitePlayerId: "h2", blackPlayerId: "a2" },
          { boardPairingId: "bp2", whitePlayerId: "a1", blackPlayerId: "h1" },
        ],
      ),
    ).toBeNull();
  });

  it("ignores duplicates in team pairings no update touches", () => {
    const untouched: LineupTeamPairing = {
      boardPairings: [
        { id: "x1", result: "NOT_PLAYED", whitePlayerId: "d", blackPlayerId: "e" },
        { id: "x2", result: "NOT_PLAYED", whitePlayerId: "d", blackPlayerId: null },
      ],
      homeTeam: { members: [{ playerId: "d" }] },
      awayTeam: { members: [{ playerId: "e" }] },
    };
    expect(
      validateLineupUpdates([untouched, match()], [{ boardPairingId: "bp1", whitePlayerId: "h3", blackPlayerId: "a3" }]),
    ).toBeNull();
  });
});

describe("classifyChanges", () => {
  const before = new Map([
    ["a", "NOT_PLAYED" as const],
    ["b", "WHITE_WIN" as const],
    ["c", "DRAW" as const],
    ["bye", "HALF_POINT_BYE" as const],
  ]);

  it("counts overrides and lists every change with its prior result", () => {
    expect(
      classifyChanges(before, [
        { id: "a", result: "DRAW" },
        { id: "b", result: "BLACK_WIN" },
        { id: "c", result: "DRAW" },
        { id: "missing", result: "WHITE_WIN" },
      ]),
    ).toEqual({
      overrideCount: 1,
      changes: [
        { id: "a", from: "NOT_PLAYED", to: "DRAW" },
        { id: "b", from: "WHITE_WIN", to: "BLACK_WIN" },
        { id: "c", from: "DRAW", to: "DRAW" },
        { id: "missing", from: null, to: "WHITE_WIN" },
      ],
    });
  });

  it("counts the same id sent twice as two overrides (per request entry)", () => {
    const out = classifyChanges(before, [
      { id: "b", result: "DRAW" },
      { id: "b", result: "BLACK_WIN" },
    ]);
    expect(out.overrideCount).toBe(2);
    expect(out.changes).toHaveLength(2);
  });

  it("a bye result counts as an entered result", () => {
    expect(classifyChanges(before, [{ id: "bye", result: "DRAW" }]).overrideCount).toBe(1);
  });

  it("is empty for no changes", () => {
    expect(classifyChanges(before, [])).toEqual({ overrideCount: 0, changes: [] });
  });
});

describe("lineupResultBoard — the board LINEUP_AFTER_RESULT names", () => {
  const tp = {
    boardPairings: [
      { id: "b1", boardNumber: 1, result: "NOT_PLAYED" as const, whitePlayerId: "h1", blackPlayerId: "a1" },
      { id: "b2", boardNumber: 2, result: "DRAW" as const, whitePlayerId: "a2", blackPlayerId: "h2" },
      { id: "b3", boardNumber: 3, result: "WHITE_WIN" as const, whitePlayerId: "h3", blackPlayerId: "a3" },
    ],
    homeTeam: { members: [{ playerId: "h1" }, { playerId: "h2" }, { playerId: "h3" }] },
    awayTeam: { members: [{ playerId: "a1" }, { playerId: "a2" }, { playerId: "a3" }] },
  };
  const upd = (boardPairingId: string) => ({ boardPairingId, whitePlayerId: "x", blackPlayerId: "y" });

  it("the first updated board (request order) that has a result", () => {
    expect(lineupResultBoard([tp], [upd("b1"), upd("b3"), upd("b2")])).toBe(3);
  });

  it("null when no updated board has a result, or the board is not in the round", () => {
    expect(lineupResultBoard([tp], [upd("b1")])).toBeNull();
    expect(lineupResultBoard([tp], [upd("zz")])).toBeNull();
  });
});
