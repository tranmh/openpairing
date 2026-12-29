/**
 * Arbiter cases: editing a round under way. A game (team match) with an
 * entered result is locked — same players, same colours, same result — and
 * the editor refuses to touch it with PAIRING_HAS_RESULT; byes and the
 * forfeits of seats a short team could not staff never lock
 * (src/lib/pairing/locked-games.ts doc comments).
 */
import { describe, expect, it } from "vitest";
import {
  gamesLabel,
  isEditableStatus,
  isLockedBoard,
  isLockedResult,
  lockedRowsTouched,
  lockedTeamMatchIds,
  lockedTeamMatchesTouched,
  pairingHasResultBlock,
  roundNotPairedBlock,
} from "../locked-games";

const ENTERED = [
  "WHITE_WIN",
  "BLACK_WIN",
  "DRAW",
  "WHITE_WIN_FORFEIT",
  "BLACK_WIN_FORFEIT",
  "DOUBLE_FORFEIT",
  "DRAW_FORFEIT",
] as const;
const NOT_LOCKING = ["NOT_PLAYED", "BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"] as const;

describe("isEditableStatus — which rounds the editors open", () => {
  it.each([
    ["PAIRED", true],
    ["IN_PROGRESS", true],
    ["COMPLETED", false],
    ["PENDING", false],
    [null, false],
    ["paired", false],
    ["", false],
  ])("%s → %s", (status, expected) => {
    expect(isEditableStatus(status)).toBe(expected);
  });
});

describe("roundNotPairedBlock", () => {
  it("a COMPLETED round: the way out names the round's result entry", () => {
    expect(roundNotPairedBlock(4, "COMPLETED")).toEqual({
      code: "ROUND_NOT_PAIRED",
      error: { ns: "tournamentApi", key: "editPairingsOnlyWhenPaired" },
      params: { roundNumber: 4 },
      workaroundParams: { enterResults: { roundNumber: 4 } },
    });
  });

  it("a PENDING placeholder has no results to enter: no way out", () => {
    const block = roundNotPairedBlock(2, "PENDING");
    expect(block.workarounds).toEqual([]);
    expect(block).not.toHaveProperty("workaroundParams");
  });

  it("an unknown status (null) still offers the result entry", () => {
    expect(roundNotPairedBlock(1, null).workaroundParams).toEqual({ enterResults: { roundNumber: 1 } });
  });
});

describe("isLockedResult", () => {
  it.each(ENTERED)("an entered result (%s) locks its game", (r) => {
    expect(isLockedResult(r)).toBe(true);
  });
  it.each(NOT_LOCKING)("%s never locks", (r) => {
    expect(isLockedResult(r)).toBe(false);
  });
  it("null / undefined (no row read) do not lock", () => {
    expect(isLockedResult(null)).toBe(false);
    expect(isLockedResult(undefined)).toBe(false);
  });
});

describe("isLockedBoard — team boards", () => {
  it("a played board with a result is locked (server shape)", () => {
    expect(isLockedBoard({ result: "DRAW", blackPlayerId: "b" })).toBe(true);
  });
  it("the forfeit of a seat the short team could not staff never locks (server shape)", () => {
    expect(isLockedBoard({ result: "WHITE_WIN_FORFEIT", blackPlayerId: null })).toBe(false);
  });
  it("the same forfeit in the client's shape (blackPlayer null) never locks", () => {
    expect(isLockedBoard({ result: "WHITE_WIN_FORFEIT", blackPlayer: null })).toBe(false);
  });
  it("client shape with a seated black player and a result is locked", () => {
    expect(isLockedBoard({ result: "BLACK_WIN", blackPlayer: { id: "b" } })).toBe(true);
  });
  it("neither black column given (an older row shape) falls back to the result alone", () => {
    expect(isLockedBoard({ result: "BLACK_WIN" })).toBe(true);
    expect(isLockedBoard({ result: "NOT_PLAYED" })).toBe(false);
  });
  it("a seated board still NOT_PLAYED is free", () => {
    expect(isLockedBoard({ result: "NOT_PLAYED", blackPlayerId: "b" })).toBe(false);
  });
});

describe("lockedRowsTouched — the individual editor", () => {
  const rows = [
    { id: "r1", whitePlayerId: "A", blackPlayerId: "B", result: "WHITE_WIN" },
    { id: "r2", whitePlayerId: "C", blackPlayerId: "D", result: "NOT_PLAYED" },
    { id: "r3", whitePlayerId: "E", blackPlayerId: null, result: "BYE" },
    { id: "r4", whitePlayerId: "F", blackPlayerId: "G", result: "DOUBLE_FORFEIT" },
  ];

  it("deleting a game with a result is touching it", () => {
    expect(lockedRowsTouched(rows, { updates: [], deletions: ["r1"] }).map((r) => r.id)).toEqual(["r1"]);
  });

  it("swapping its colours is touching it (A–B → B–A)", () => {
    expect(
      lockedRowsTouched(rows, { updates: [{ pairingId: "r1", whitePlayerId: "B", blackPlayerId: "A" }], deletions: [] }),
    ).toHaveLength(1);
  });

  it("replacing its opponent is touching it", () => {
    expect(
      lockedRowsTouched(rows, { updates: [{ pairingId: "r1", whitePlayerId: "A", blackPlayerId: "C" }], deletions: [] }),
    ).toHaveLength(1);
  });

  it("taking its black player off (turning it into a bye) is touching it", () => {
    expect(
      lockedRowsTouched(rows, { updates: [{ pairingId: "r1", whitePlayerId: "A", blackPlayerId: null }], deletions: [] }),
    ).toHaveLength(1);
  });

  it("an update with the same players and colours (board move only) passes", () => {
    expect(
      lockedRowsTouched(rows, { updates: [{ pairingId: "r1", whitePlayerId: "A", blackPlayerId: "B" }], deletions: [] }),
    ).toEqual([]);
  });

  it("a double forfeit is an entered result too: deleting it is refused", () => {
    expect(lockedRowsTouched(rows, { updates: [], deletions: ["r4"] }).map((r) => r.id)).toEqual(["r4"]);
  });

  it("unplayed games and byes stay editable", () => {
    expect(
      lockedRowsTouched(rows, {
        updates: [
          { pairingId: "r2", whitePlayerId: "D", blackPlayerId: "C" },
          { pairingId: "r3", whitePlayerId: "E", blackPlayerId: "Z" },
        ],
        deletions: [],
      }),
    ).toEqual([]);
  });

  it("all locked games touched at once are reported in round order", () => {
    expect(lockedRowsTouched(rows, { updates: [], deletions: ["r4", "r1"] }).map((r) => r.id)).toEqual(["r1", "r4"]);
  });

  it("a deletion of an id not in the round touches nothing", () => {
    expect(lockedRowsTouched(rows, { updates: [], deletions: ["ghost"] })).toEqual([]);
  });
});

describe("lockedTeamMatchIds / lockedTeamMatchesTouched — the team editor", () => {
  const matches = [
    { id: "m1", rowIds: ["tp1"] },
    { id: "m2", rowIds: ["tp2"] },
    { id: "m3", rowIds: ["tp3a", "tp3b"] }, // a knockout match of two games
  ];

  it("a match with one played board is locked; only forfeits of empty seats do not lock", () => {
    const locked = lockedTeamMatchIds(matches, [
      { teamPairingId: "tp1", result: "DRAW", blackPlayerId: "x" },
      { teamPairingId: "tp1", result: "NOT_PLAYED", blackPlayerId: "y" },
      { teamPairingId: "tp2", result: "WHITE_WIN_FORFEIT", blackPlayerId: null },
    ]);
    expect([...locked]).toEqual(["m1"]);
  });

  it("a knockout match is locked by a result in its second game", () => {
    const locked = lockedTeamMatchIds(matches, [{ teamPairingId: "tp3b", result: "BLACK_WIN", blackPlayerId: "x" }]);
    expect([...locked]).toEqual(["m3"]);
  });

  it("no boards at all: nothing locked", () => {
    expect(lockedTeamMatchIds(matches, []).size).toBe(0);
  });

  it("deleting or updating a locked match is touching it, each match reported once", () => {
    expect(
      lockedTeamMatchesTouched(new Set(["m1"]), {
        deletions: ["m1"],
        updates: [{ teamPairingId: "m1" }, { teamPairingId: "m2" }],
      }),
    ).toEqual(["m1"]);
  });

  it("changes to unlocked matches only: nothing touched", () => {
    expect(lockedTeamMatchesTouched(new Set(["m1"]), { deletions: ["m2"], updates: [{ teamPairingId: "m3" }] })).toEqual([]);
  });
});

describe("pairingHasResultBlock / gamesLabel", () => {
  it("the block names the games and offers the round's result entry", () => {
    expect(pairingHasResultBlock(3, "Ann – Bob")).toEqual({
      code: "PAIRING_HAS_RESULT",
      error: { ns: "tournamentApi", key: "pairingHasResult", params: { games: "Ann – Bob" } },
      params: { roundNumber: 3, games: "Ann – Bob" },
      workaroundParams: { enterResults: { roundNumber: 3 } },
    });
  });

  it("games read White – Black, a bye the player alone, joined by commas", () => {
    const names: Record<string, string> = { a: "Müller", b: "Øster", c: "محمد" };
    expect(
      gamesLabel(
        [
          { whitePlayerId: "a", blackPlayerId: "b" },
          { whitePlayerId: "c", blackPlayerId: null },
        ],
        (id) => names[id],
      ),
    ).toBe("Müller – Øster, محمد");
  });

  it("no games: an empty label", () => {
    expect(gamesLabel([], () => "x")).toBe("");
  });
});
