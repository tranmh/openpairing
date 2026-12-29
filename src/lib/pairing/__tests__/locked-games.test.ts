import { describe, expect, test } from "vitest";
import {
  isEditableStatus,
  isLockedBoard,
  isLockedGame,
  isLockedResult,
  isLockingOnlineGame,
  lockedRowsTouched,
  lockedTeamMatchIds,
  lockedTeamMatchesTouched,
} from "../locked-games";

describe("isEditableStatus (both pairing editors)", () => {
  test.each([
    ["PAIRED", true],
    ["IN_PROGRESS", true],
    ["PENDING", false],
    ["COMPLETED", false],
    [null, false],
  ] as const)("%s → %s", (status, editable) => expect(isEditableStatus(status)).toBe(editable));
});

/**
 * Final review, finding 5: a round with results stays editable; only the
 * games with an entered result are locked.
 */
describe("isLockedResult", () => {
  test.each(["WHITE_WIN", "BLACK_WIN", "DRAW", "WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DRAW_FORFEIT", "DOUBLE_FORFEIT"])(
    "%s is an entered result",
    (result) => expect(isLockedResult(result)).toBe(true),
  );
  test.each(["NOT_PLAYED", "BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"])("%s is not", (result) =>
    expect(isLockedResult(result)).toBe(false),
  );
});

describe("lockedRowsTouched (individual editor)", () => {
  const rows = [
    { id: "g1", whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
    { id: "g2", whitePlayerId: "p3", blackPlayerId: "p4", result: "NOT_PLAYED" },
    { id: "b5", whitePlayerId: "p5", blackPlayerId: null, result: "BYE" },
  ];
  const ids = (m: Parameters<typeof lockedRowsTouched>[1]) => lockedRowsTouched(rows, m).map((r) => r.id);

  test("deleting a game with a result touches it", () => {
    expect(ids({ deletions: ["g1"], updates: [] })).toEqual(["g1"]);
  });
  test("other players or swapped colours touch it", () => {
    expect(ids({ deletions: [], updates: [{ pairingId: "g1", whitePlayerId: "p2", blackPlayerId: "p1" }] })).toEqual(["g1"]);
    expect(ids({ deletions: [], updates: [{ pairingId: "g1", whitePlayerId: "p1", blackPlayerId: "p5" }] })).toEqual(["g1"]);
  });
  test("a board-only update of a game with a result does not", () => {
    expect(ids({ deletions: [], updates: [{ pairingId: "g1", whitePlayerId: "p1", blackPlayerId: "p2" }] })).toEqual([]);
  });
  test("games without a result and bye rows are free", () => {
    expect(
      ids({
        deletions: ["g2"],
        updates: [{ pairingId: "b5", whitePlayerId: "p5", blackPlayerId: "p3" }],
      }),
    ).toEqual([]);
  });
});

describe("team editor: locked matches", () => {
  const matches = [
    { id: "m1", rowIds: ["m1"] },
    { id: "m2", rowIds: ["m2"] },
    // A knockout match of two games: a result in game 2 locks the match.
    { id: "k1", rowIds: ["k1", "k1b"] },
    { id: "bye", rowIds: ["bye"] },
  ];
  const boards = [
    { teamPairingId: "m1", result: "NOT_PLAYED" },
    { teamPairingId: "m1", result: "DRAW" },
    { teamPairingId: "m2", result: "NOT_PLAYED" },
    { teamPairingId: "k1", result: "NOT_PLAYED" },
    { teamPairingId: "k1b", result: "BLACK_WIN" },
    { teamPairingId: "bye", result: "BYE" },
  ];

  test("a match is locked when one of its boards has a result", () => {
    expect([...lockedTeamMatchIds(matches, boards)].sort()).toEqual(["k1", "m1"]);
  });
  // Final review, findings 5 × 12: the forfeit of a board the short team
  // cannot staff is written by the generator (no black player), not entered
  // by anyone — it never locks the match, or the arbiter could not rebuild a
  // short team's match once another board of the round has a result.
  test("a board without a black player (an unseated board's forfeit) does not lock its match", () => {
    const short = [
      { id: "s1", rowIds: ["s1"] },
      { id: "s2", rowIds: ["s2"] },
    ];
    const shortBoards = [
      { teamPairingId: "s1", result: "NOT_PLAYED", blackPlayerId: "p2" },
      { teamPairingId: "s1", result: "WHITE_WIN_FORFEIT", blackPlayerId: null },
      { teamPairingId: "s2", result: "DRAW", blackPlayerId: "p4" },
      { teamPairingId: "s2", result: "WHITE_WIN_FORFEIT", blackPlayerId: null },
    ];
    expect([...lockedTeamMatchIds(short, shortBoards)]).toEqual(["s2"]);
  });

  test("deleting or replacing a locked match touches it; other matches are free", () => {
    const locked = lockedTeamMatchIds(matches, boards);
    expect(lockedTeamMatchesTouched(locked, { deletions: ["m1", "m2"], updates: [{ teamPairingId: "k1" }] }).sort()).toEqual([
      "k1",
      "m1",
    ]);
    expect(lockedTeamMatchesTouched(locked, { deletions: ["m2", "bye"], updates: [] })).toEqual([]);
  });
});

/**
 * Online play (docs/plans/online-play.md): a pairing / board whose online
 * game has started and was not aborted is locked like one with a result.
 */
describe("online games lock their pairing", () => {
  test.each([
    ["ACTIVE", true],
    ["PAUSED", true],
    ["FINISHED", true],
    ["ABORTED", false],
  ] as const)("a game %s → locking %s", (status, locking) => {
    expect(isLockingOnlineGame({ status })).toBe(locking);
    expect(isLockedGame({ result: "NOT_PLAYED", onlineGame: { status } })).toBe(locking);
  });

  test("no game (or not read): only the result decides", () => {
    expect(isLockingOnlineGame(null)).toBe(false);
    expect(isLockingOnlineGame(undefined)).toBe(false);
    expect(isLockedGame({ result: "NOT_PLAYED" })).toBe(false);
    expect(isLockedGame({ result: "DRAW", onlineGame: { status: "ABORTED" } })).toBe(true);
  });

  test("the individual editor: deleting or re-pairing a game under way touches it", () => {
    const rows = [
      { id: "g1", whitePlayerId: "p1", blackPlayerId: "p2", result: "NOT_PLAYED", onlineGame: { status: "ACTIVE" } },
      { id: "g2", whitePlayerId: "p3", blackPlayerId: "p4", result: "NOT_PLAYED", onlineGame: { status: "ABORTED" } },
    ];
    expect(lockedRowsTouched(rows, { deletions: ["g1", "g2"], updates: [] }).map((r) => r.id)).toEqual(["g1"]);
    expect(
      lockedRowsTouched(rows, { deletions: [], updates: [{ pairingId: "g1", whitePlayerId: "p2", blackPlayerId: "p1" }] }).map((r) => r.id),
    ).toEqual(["g1"]);
    // Its board number may still follow the editor's order.
    expect(lockedRowsTouched(rows, { deletions: [], updates: [{ pairingId: "g1", whitePlayerId: "p1", blackPlayerId: "p2" }] })).toEqual([]);
  });

  test("the team editor: a board with a paused game locks its match; an aborted one does not", () => {
    const matches = [
      { id: "m1", rowIds: ["m1"] },
      { id: "m2", rowIds: ["m2"] },
    ];
    const boards = [
      { teamPairingId: "m1", result: "NOT_PLAYED", blackPlayerId: "p2", onlineGame: { status: "PAUSED" } },
      { teamPairingId: "m2", result: "NOT_PLAYED", blackPlayerId: "p4", onlineGame: { status: "ABORTED" } },
    ];
    expect([...lockedTeamMatchIds(matches, boards)]).toEqual(["m1"]);
    expect(isLockedBoard({ result: "NOT_PLAYED", blackPlayerId: "p2", onlineGame: { status: "FINISHED" } })).toBe(true);
  });
});
