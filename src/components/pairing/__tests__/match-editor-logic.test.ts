import { describe, expect, test } from "vitest";
import {
  addMatch,
  canMoveMatch,
  editorProblem,
  isEmptyTeamPairingsDiff,
  koPairingsBody,
  koRoundToEditor,
  moveMatch,
  placedIds,
  removeMatch,
  setSide,
  teamPairingsDiff,
  teamRoundToEditor,
  type EditorMatch,
} from "../match-editor-logic";

/** The match editor of rounds made by hand (docs/plans/arbiter-flexibility.md, Phase 2). */
const m = (id: string | null, home: string | null, away: string | null): EditorMatch => ({
  key: id ?? `k-${home}`,
  id,
  home,
  away,
});

describe("starting lists", () => {
  test("a team round: one line per match; knockout: one per slot, game 1's sides", () => {
    expect(
      teamRoundToEditor([
        { id: "a", homeTeam: { id: "A" }, awayTeam: { id: "B" } },
        { id: "b", homeTeam: { id: "C" }, awayTeam: null },
      ]).map((x) => [x.id, x.home, x.away]),
    ).toEqual([
      ["a", "A", "B"],
      ["b", "C", null],
    ]);
    expect(
      teamRoundToEditor([
        { id: "g2", homeTeam: { id: "B" }, awayTeam: { id: "A" }, koBracketSlot: 1, koMatchNumber: 2 },
        { id: "x", homeTeam: { id: "C" }, awayTeam: null, koBracketSlot: 2, koMatchNumber: 1 },
        { id: "g1", homeTeam: { id: "A" }, awayTeam: { id: "B" }, koBracketSlot: 1, koMatchNumber: 1 },
      ]).map((x) => [x.id, x.home, x.away]),
    ).toEqual([
      ["g1", "A", "B"],
      ["x", "C", null],
    ]);
  });

  test("a knockout round of players: one line per slot", () => {
    expect(
      koRoundToEditor([
        { id: "2", boardNumber: 2, koBracketSlot: 1, koMatchNumber: 2, whitePlayer: { id: "q" }, blackPlayer: { id: "p" } },
        { id: "1", boardNumber: 1, koBracketSlot: 1, koMatchNumber: 1, whitePlayer: { id: "p" }, blackPlayer: { id: "q" } },
        { id: "3", boardNumber: 3, koBracketSlot: 2, koMatchNumber: 1, whitePlayer: { id: "r" }, blackPlayer: null },
      ]).map((x) => [x.id, x.home, x.away]),
    ).toEqual([
      ["1", "p", "q"],
      ["3", "r", null],
    ]);
  });
});

describe("editing", () => {
  test("add, set, move, remove", () => {
    let list = addMatch([]);
    list = setSide(list, 0, "home", "A");
    list = setSide(list, 0, "away", "B");
    list = addMatch(list);
    list = setSide(list, 1, "home", "C");
    list = moveMatch(list, 1, -1);
    expect(list.map((x) => [x.home, x.away])).toEqual([
      ["C", null],
      ["A", "B"],
    ]);
    expect(moveMatch(list, 0, -1)).toEqual(list);
    expect(removeMatch(list, 0).map((x) => x.home)).toEqual(["A"]);
  });

  test("placedIds leaves the line's own choices selectable", () => {
    const list = [m("1", "A", "B"), m("2", "C", null)];
    expect([...placedIds(list, 0)]).toEqual(["C"]);
    expect([...placedIds(list, 1)].sort()).toEqual(["A", "B"]);
  });

  test("editorProblem", () => {
    expect(editorProblem([m(null, null, "B")])).toBe("incompleteMatch");
    expect(editorProblem([m(null, "A", "B"), m(null, "B", null)])).toBe("duplicateEntry");
    expect(editorProblem([m(null, "A", "A")])).toBe("duplicateEntry");
    expect(editorProblem([m(null, "A", "B"), m(null, "C", null)])).toBeNull();
    expect(editorProblem([])).toBeNull();
  });
});

describe("teamPairingsDiff", () => {
  const original = [m("1", "A", "B"), m("2", "C", "D")];

  test("nothing changed", () => {
    expect(isEmptyTeamPairingsDiff(teamPairingsDiff(original, original))).toBe(true);
  });

  test("new line → addition with its position; removed → deletion; changed → update", () => {
    const local = [m("1", "A", "C"), m(null, "D", null)];
    expect(teamPairingsDiff(original, local)).toEqual({
      additions: [{ homeTeamId: "D", awayTeamId: null, position: 2 }],
      deletions: ["2"],
      updates: [{ teamPairingId: "1", homeTeamId: "A", awayTeamId: "C", position: 1 }],
    });
  });

  test("a moved line is an update (its position is its bracket slot in knockout)", () => {
    const local = [original[1], original[0]];
    expect(teamPairingsDiff(original, local).updates.map((u) => [u.teamPairingId, u.position])).toEqual([
      ["2", 1],
      ["1", 2],
    ]);
  });
});

describe("koPairingsBody", () => {
  test("replaces every row; games alternate colours; a bye is one row; a board per match in editor order", () => {
    const rows = ["old1", "old2"].map((id, i) => ({
      id,
      boardNumber: i + 1,
      koBracketSlot: i + 1,
      koMatchNumber: 1,
      whitePlayer: { id: `w${i}` },
      blackPlayer: { id: `b${i}` },
      result: "NOT_PLAYED",
    }));
    expect(koPairingsBody(rows, [m(null, "p", "q"), m(null, "r", null)], 2)).toEqual({
      updates: [],
      deletions: ["old1", "old2"],
      additions: [
        { whitePlayerId: "p", blackPlayerId: "q", boardNumber: 1 },
        { whitePlayerId: "q", blackPlayerId: "p", boardNumber: 1 },
        { whitePlayerId: "r", blackPlayerId: null, boardNumber: 2 },
      ],
    });
  });
});

/** Final review, finding 5: a match with a result is locked in a round under way. */
describe("locked matches (a round with results)", () => {
  test("team round: a match whose boards hold a result is locked", () => {
    const list = teamRoundToEditor([
      { id: "a", homeTeam: { id: "A" }, awayTeam: { id: "B" }, boardPairings: [{ result: "WHITE_WIN" }, { result: "NOT_PLAYED" }] },
      { id: "b", homeTeam: { id: "C" }, awayTeam: { id: "D" }, boardPairings: [{ result: "NOT_PLAYED" }] },
      { id: "c", homeTeam: { id: "E" }, awayTeam: null, boardPairings: [{ result: "BYE" }] },
    ]);
    expect(list.map((x) => [x.id, x.locked === true])).toEqual([
      ["a", true],
      ["b", false],
      ["c", false],
    ]);
  });

  test("team round: the generated forfeit of an unseated board (no black player) does not lock the match", () => {
    const list = teamRoundToEditor([
      {
        id: "s",
        homeTeam: { id: "A" },
        awayTeam: { id: "B" },
        boardPairings: [
          { result: "NOT_PLAYED", blackPlayerId: "b1" },
          { result: "WHITE_WIN_FORFEIT", blackPlayerId: null },
        ],
      },
    ]);
    expect(list.map((x) => [x.id, x.locked === true])).toEqual([["s", false]]);
    // The round GET's board shape: the black player as an object, null when unseated.
    const fromApi = teamRoundToEditor([
      {
        id: "s",
        homeTeam: { id: "A" },
        awayTeam: { id: "B" },
        boardPairings: [
          { result: "NOT_PLAYED", blackPlayer: { id: "b1" } },
          { result: "WHITE_WIN_FORFEIT", blackPlayer: null },
        ],
      },
      { id: "t", homeTeam: { id: "C" }, awayTeam: { id: "D" }, boardPairings: [{ result: "DRAW", blackPlayer: { id: "d1" } }] },
    ]);
    expect(fromApi.map((x) => [x.id, x.locked === true])).toEqual([
      ["s", false],
      ["t", true],
    ]);
  });

  test("knockout round of players: a result in any game of the slot locks the line", () => {
    const list = koRoundToEditor([
      { id: "1", boardNumber: 1, koBracketSlot: 1, koMatchNumber: 1, whitePlayer: { id: "p" }, blackPlayer: { id: "q" }, result: "NOT_PLAYED" },
      { id: "2", boardNumber: 2, koBracketSlot: 1, koMatchNumber: 2, whitePlayer: { id: "q" }, blackPlayer: { id: "p" }, result: "DRAW" },
      { id: "3", boardNumber: 3, koBracketSlot: 2, koMatchNumber: 1, whitePlayer: { id: "r" }, blackPlayer: { id: "s" }, result: "NOT_PLAYED" },
    ]);
    expect(list.map((x) => [x.id, x.locked === true])).toEqual([
      ["1", true],
      ["3", false],
    ]);
  });

  test("a locked line is never moved, changed or removed by the editing helpers", () => {
    const locked = { ...m("1", "A", "B"), locked: true };
    const list = [locked, m("2", "C", "D")];
    expect(moveMatch(list, 0, 1)).toEqual(list);
    expect(moveMatch(list, 1, -1)).toEqual(list);
    expect(setSide(list, 0, "away", "C")).toEqual(list);
    expect(removeMatch(list, 0)).toEqual(list);
    expect(canMoveMatch(list, 1, -1)).toBe(false);
    expect(canMoveMatch(list, 1, 1)).toBe(false);
  });

  test("teamPairingsDiff never replaces a locked match whose place shifted", () => {
    const original = [m("0", "X", "Y"), { ...m("1", "A", "B"), locked: true }, m("2", "C", "D")];
    // The first line was removed: the locked match moved up one place.
    const local = [original[1], original[2]];
    expect(teamPairingsDiff(original, local)).toEqual({
      additions: [],
      deletions: ["0"],
      updates: [{ teamPairingId: "2", homeTeamId: "C", awayTeamId: "D", position: 2 }],
    });
  });

  test("koPairingsBody keeps the rows of a locked match (board order only) and replaces the rest", () => {
    const rows = [
      { id: "k1", boardNumber: 1, koBracketSlot: 1, koMatchNumber: 1, whitePlayer: { id: "p" }, blackPlayer: { id: "q" }, result: "WHITE_WIN" },
      { id: "k2", boardNumber: 2, koBracketSlot: 1, koMatchNumber: 2, whitePlayer: { id: "q" }, blackPlayer: { id: "p" }, result: "NOT_PLAYED" },
      { id: "k3", boardNumber: 3, koBracketSlot: 2, koMatchNumber: 1, whitePlayer: { id: "r" }, blackPlayer: { id: "s" }, result: "NOT_PLAYED" },
      { id: "k4", boardNumber: 4, koBracketSlot: 2, koMatchNumber: 2, whitePlayer: { id: "s" }, blackPlayer: { id: "r" }, result: "NOT_PLAYED" },
    ];
    const local = [m(null, "t", "u"), { ...m("k1", "p", "q"), locked: true }, m("k3", "r", "s")];
    expect(koPairingsBody(rows, local, 2)).toEqual({
      updates: [
        { pairingId: "k1", whitePlayerId: "p", blackPlayerId: "q", boardNumber: 2 },
        { pairingId: "k2", whitePlayerId: "q", blackPlayerId: "p", boardNumber: 2 },
      ],
      deletions: ["k3", "k4"],
      additions: [
        { whitePlayerId: "t", blackPlayerId: "u", boardNumber: 1 },
        { whitePlayerId: "u", blackPlayerId: "t", boardNumber: 1 },
        { whitePlayerId: "r", blackPlayerId: "s", boardNumber: 3 },
        { whitePlayerId: "s", blackPlayerId: "r", boardNumber: 3 },
      ],
    });
  });
});
