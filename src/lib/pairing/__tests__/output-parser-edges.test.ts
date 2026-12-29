import { describe, it, expect } from "vitest";
import { parsePairingOutput, collectWithdrawnPairingNumbers } from "../output-parser";

// Edge coverage for the `-p` output parser shared by bbpPairings and JaVaFo.
// The withdrawn-fallback behavior is covered in output-parser-withdrawn.test.ts;
// this file pins the raw parsing branches (bye-on-either-side, malformed lines,
// line endings, error path) and collectWithdrawnPairingNumbers, which had no
// direct test at all.

const reverseIdMap = new Map<number, string>([
  [1, "p1"],
  [2, "p2"],
  [3, "p3"],
  [4, "p4"],
]);

describe("parsePairingOutput — error path", () => {
  it("throws on empty output", () => {
    expect(() => parsePairingOutput("", reverseIdMap, 4)).toThrow(
      "Failed to parse pairing output: empty output",
    );
  });

  it("throws on whitespace-only output", () => {
    expect(() => parsePairingOutput("  \n \n\t\n", reverseIdMap, 4)).toThrow(
      "Failed to parse pairing output: empty output",
    );
  });
});

describe("parsePairingOutput — bye encodings", () => {
  it("'<n> 0' assigns the bye to the white-side number", () => {
    const result = parsePairingOutput("2\n1 2\n3 0\n", reverseIdMap, 3);
    expect(result.pairings).toEqual([{ white: "p1", black: "p2" }]);
    expect(result.byes).toEqual([{ player: "p3" }]);
  });

  it("'0 <n>' assigns the bye to the black-side number (mirror branch)", () => {
    const result = parsePairingOutput("2\n1 2\n0 3\n", reverseIdMap, 3);
    expect(result.pairings).toEqual([{ white: "p1", black: "p2" }]);
    expect(result.byes).toEqual([{ player: "p3" }]);
  });

  it("a '0 <n>' bye marks the player as paired — no duplicate from the fallback", () => {
    const result = parsePairingOutput("2\n1 2\n0 3\n", reverseIdMap, 3);
    // p3 explicitly byed exactly once
    expect(result.byes).toEqual([{ player: "p3" }]);
  });

  it("an explicit bye plus an unlisted active player is two byes → refused (C.04.1)", () => {
    expect(() => parsePairingOutput("2\n1 2\n0 3\n", reverseIdMap, 4)).toThrow(
      /Pairing incomplete/,
    );
  });

  it("board-count-only output (no pairing lines) is rejected as unpairable", () => {
    // Previously this fell back to all-byes — that silently persisted a
    // full-point bye for every active player when JaVaFo hit an unpairable
    // round (it writes "0" with exit 0). See the unpairable-round describe
    // block below for the full contract.
    expect(() => parsePairingOutput("0\n", reverseIdMap, 3)).toThrow(
      "Pairing impossible",
    );
  });
});

describe("parsePairingOutput — tolerant line handling", () => {
  it("handles CRLF line endings", () => {
    const result = parsePairingOutput("2\r\n1 2\r\n3 0\r\n", reverseIdMap, 3);
    expect(result.pairings).toEqual([{ white: "p1", black: "p2" }]);
    expect(result.byes).toEqual([{ player: "p3" }]);
  });

  it("handles leading/trailing whitespace and multi-space separators", () => {
    const result = parsePairingOutput("1\n   1    2   \n", reverseIdMap, 2);
    expect(result.pairings).toEqual([{ white: "p1", black: "p2" }]);
    expect(result.byes).toEqual([]);
  });

  it("skips non-numeric lines without aborting the parse", () => {
    const result = parsePairingOutput("2\nfoo bar\n1 2\n", reverseIdMap, 2);
    expect(result.pairings).toEqual([{ white: "p1", black: "p2" }]);
    expect(result.byes).toEqual([]);
  });

  it("drops pairings whose numbers are not in the reverse map (and they fall out entirely)", () => {
    // 7 and 8 are unknown; the pairing is dropped and neither side reaches
    // the fallback because they exceed playerCount. p3 / p4 are then left
    // without an opponent — two byes, which the parser refuses.
    expect(() => parsePairingOutput("2\n1 2\n7 8\n", reverseIdMap, 4)).toThrow(
      /leaves 2 players without an opponent/,
    );
    const result = parsePairingOutput("2\n1 2\n7 8\n", reverseIdMap, 3);
    expect(result.pairings).toEqual([{ white: "p1", black: "p2" }]);
    expect(result.byes).toEqual([{ player: "p3" }]);
  });

  it("player numbers beyond the map inside playerCount produce no phantom byes", () => {
    // playerCount says 5 but the map only knows 4 — the fallback loop finds
    // no id for #5 and silently skips it (defensive guard).
    const result = parsePairingOutput("2\n1 2\n3 4\n", reverseIdMap, 5);
    expect(result.byes).toEqual([]);
  });
});

describe("collectWithdrawnPairingNumbers", () => {
  it("returns the 1-based positions of withdrawn players (lockstep with buildIdMap)", () => {
    const players = [
      { id: "a", rating: 2000 },
      { id: "b", rating: 1900, withdrawn: true },
      { id: "c", rating: 1800 },
      { id: "d", rating: 1700, withdrawn: true },
    ];
    expect(collectWithdrawnPairingNumbers(players)).toEqual(new Set([2, 4]));
  });

  it("returns an empty set when nobody is withdrawn", () => {
    expect(
      collectWithdrawnPairingNumbers([
        { id: "a", rating: 2000 },
        { id: "b", rating: 1900 },
      ]),
    ).toEqual(new Set());
  });

  it("returns an empty set for an empty player list", () => {
    expect(collectWithdrawnPairingNumbers([])).toEqual(new Set());
  });

  it("withdrawn: false is treated as active", () => {
    expect(
      collectWithdrawnPairingNumbers([{ id: "a", rating: 2000, withdrawn: false }]),
    ).toEqual(new Set());
  });
});

describe("parsePairingOutput — unpairable round (zero-board output)", () => {
  // JaVaFo writes a "0" output file with exit 0 when no legal pairing exists
  // (C.04.1.b no-rematch saturation); without the guard the unlisted-player
  // fallback would turn that into a full-point bye for every active player.
  it("throws when the engine returns zero boards with ≥2 active players", () => {
    expect(() => parsePairingOutput("0\n", reverseIdMap, 4)).toThrow(
      "Pairing impossible: engine returned no pairings for 4 active players (arbiter intervention required)",
    );
  });

  it("counts only non-withdrawn players toward the threshold", () => {
    expect(() =>
      parsePairingOutput("0\n", reverseIdMap, 4, new Set([3, 4])),
    ).toThrow("Pairing impossible: engine returned no pairings for 2 active players");
  });

  it("still falls back to a bye when only one active player remains", () => {
    const result = parsePairingOutput("0\n", reverseIdMap, 4, new Set([1, 2, 3]));
    expect(result.pairings).toEqual([]);
    expect(result.byes).toEqual([{ player: "p4" }]);
  });

  it("does not throw when a parsed bye line accounts for the round", () => {
    const result = parsePairingOutput("1\n1 0\n", reverseIdMap, 1);
    expect(result.byes).toEqual([{ player: "p1" }]);
  });
});
