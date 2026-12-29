/**
 * Arbiter cases: the individual pairing editor's local moves and the body it
 * saves. Locked games (an entered result) never move; a removed black
 * player leaves a bye; the diff the save sends is what the server's
 * structural checks accept.
 */
import { describe, expect, it } from "vitest";
import {
  assignToBye,
  computePairingDiff,
  countUnpairedPlayers,
  isEmptyPairingDiff,
  isPlayerLocked,
  removePlayer,
  swapColors,
  swapPlayers,
} from "../pairing-editor-logic";
import { pairingEditStructuralError } from "@/lib/pairing/manual-edit";

type Row = { id: string; boardNumber: number; whitePlayer: { id: string }; blackPlayer: { id: string } | null; result: string };
const r = (id: string, board: number, w: string, b: string | null, result = b ? "NOT_PLAYED" : "BYE"): Row => ({
  id,
  boardNumber: board,
  whitePlayer: { id: w },
  blackPlayer: b ? { id: b } : null,
  result,
});

const round = (): Row[] => [r("p1", 1, "A", "B", "WHITE_WIN"), r("p2", 2, "C", "D"), r("p3", 3, "E", "F"), r("p4", 4, "G", null)];

/** The server-side structural check of a diff against the original rows. */
function serverCheck(orig: Row[], local: Row[]) {
  const diff = computePairingDiff(orig, local);
  return pairingEditStructuralError(
    orig.map((p) => ({ id: p.id, whitePlayerId: p.whitePlayer.id, blackPlayerId: p.blackPlayer?.id ?? null })),
    diff,
  );
}

describe("locked games in the editor", () => {
  it("both players of a resulted game are locked, players of open games are not", () => {
    const rows = round();
    expect(isPlayerLocked(rows, "A")).toBe(true);
    expect(isPlayerLocked(rows, "B")).toBe(true);
    expect(isPlayerLocked(rows, "C")).toBe(false);
    expect(isPlayerLocked(rows, "G")).toBe(false);
  });

  it("a player on a locked game cannot be swapped out", () => {
    expect(swapPlayers(round(), "A", "C")).toBeNull();
  });

  it("colours of a locked game cannot be swapped; a bye has none to swap", () => {
    const rows = round();
    expect(swapColors(rows, 0)).toBe(rows);
    expect(swapColors(rows, 3)).toBe(rows);
  });

  it("removing a player from a locked game does nothing", () => {
    const rows = round();
    expect(removePlayer(rows, 0, "black")).toBe(rows);
  });
});

describe("local moves", () => {
  it("swapping two players of open games across boards; the save is accepted by the server check", () => {
    const orig = round();
    const local = swapPlayers(orig, "D", "E")!;
    expect(local.map((p) => [p.whitePlayer.id, p.blackPlayer?.id ?? null])).toEqual([
      ["A", "B"],
      ["C", "E"],
      ["D", "F"],
      ["G", null],
    ]);
    expect(serverCheck(orig, local)).toBeNull();
  });

  it("swapping the bye player into a game puts the displaced player on the bye", () => {
    const local = swapPlayers(round(), "G", "C")!;
    expect(local[1].whitePlayer.id).toBe("G");
    expect(local[3].whitePlayer.id).toBe("C");
  });

  it("an unknown player id: no swap", () => {
    expect(swapPlayers(round(), "A", "nobody")).toBeNull();
  });

  it("removing the black player leaves the white player on a bye", () => {
    const local = removePlayer(round(), 1, "black");
    expect(local[1]).toMatchObject({ whitePlayer: { id: "C" }, blackPlayer: null, result: "BYE" });
  });

  it("removing the white player moves black to white, alone on a bye", () => {
    const local = removePlayer(round(), 1, "white");
    expect(local[1]).toMatchObject({ whitePlayer: { id: "D" }, blackPlayer: null, result: "BYE" });
  });

  it("removing the bye player deletes the row", () => {
    expect(removePlayer(round(), 3, "white")).toHaveLength(3);
  });

  it("removing a game's black player is saved as an update with black null (server turns it into a BYE)", () => {
    const orig = round();
    const diff = computePairingDiff(orig, removePlayer(orig, 1, "black"));
    expect(diff).toEqual({
      updates: [{ pairingId: "p2", whitePlayerId: "C", blackPlayerId: null, boardNumber: 2 }],
      deletions: [],
      additions: [],
    });
  });

  it("seating a player on a bye row makes it an unplayed game", () => {
    const out = assignToBye(round(), 3, { id: "Z" });
    expect(out[3]).toMatchObject({ blackPlayer: { id: "Z" }, result: "NOT_PLAYED" });
  });
});

describe("computePairingDiff", () => {
  it("nothing changed: empty diff", () => {
    const rows = round();
    expect(isEmptyPairingDiff(computePairingDiff(rows, rows))).toBe(true);
  });

  it("moving the last board to the top renumbers every board: four updates, players unchanged", () => {
    const orig = round();
    const local = [orig[3], orig[0], orig[1], orig[2]];
    const diff = computePairingDiff(orig, local);
    expect(diff.updates.map((u) => [u.pairingId, u.boardNumber])).toEqual([
      ["p4", 1],
      ["p1", 2],
      ["p2", 3],
      ["p3", 4],
    ]);
    expect(serverCheck(orig, local)).toBeNull();
  });

  it("a deleted row and a new game with its players is accepted", () => {
    const orig = round();
    const local = [orig[0], orig[1], { ...r("new-1", 0, "F", "E") }, orig[3]];
    const diff = computePairingDiff(orig, local);
    expect(diff.deletions).toEqual(["p3"]);
    expect(diff.additions).toEqual([{ whitePlayerId: "F", blackPlayerId: "E", boardNumber: 3 }]);
    expect(serverCheck(orig, local)).toBeNull();
  });

  it("a local row the server never had (not new-) is ignored rather than sent", () => {
    const orig = round();
    const diff = computePairingDiff(orig, [...orig, r("stale", 9, "X", "Y")]);
    expect(isEmptyPairingDiff(diff)).toBe(true);
  });

  it("countUnpairedPlayers counts rows with a player alone", () => {
    expect(countUnpairedPlayers(round())).toBe(1);
    expect(countUnpairedPlayers([])).toBe(0);
  });
});
