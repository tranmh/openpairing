/**
 * Arbiter cases: the match editor of rounds made by hand — team against team
 * (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM) and player against player in a
 * knockout bracket (KNOCKOUT, single and double elimination). A match with a
 * result in a round under way is locked: never moved, changed, removed or
 * replaced (docs/plans/arbiter-flexibility.md, final review finding 5).
 */
import { describe, expect, it } from "vitest";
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
  type KoOriginalRow,
} from "../match-editor-logic";

const line = (id: string | null, home: string | null, away: string | null, locked = false): EditorMatch => ({
  key: id ?? `k-${home}`,
  id,
  home,
  away,
  ...(locked ? { locked } : {}),
});

describe("editorProblem", () => {
  it("an empty list can be saved (the round stays empty)", () => {
    expect(editorProblem([])).toBeNull();
  });
  it("a line without a home side is incomplete", () => {
    expect(editorProblem([line("m1", "A", "B"), line(null, null, "C")])).toBe("incompleteMatch");
  });
  it("a line with only an away side is incomplete too", () => {
    expect(editorProblem([line(null, null, "A")])).toBe("incompleteMatch");
  });
  it("a team against itself is a duplicate", () => {
    expect(editorProblem([line("m1", "A", "A")])).toBe("duplicateEntry");
  });
  it("a team on two lines is a duplicate (once home, once away)", () => {
    expect(editorProblem([line("m1", "A", "B"), line("m2", "C", "A")])).toBe("duplicateEntry");
  });
  it("two byes of the same team are a duplicate", () => {
    expect(editorProblem([line("m1", "A", null), line("m2", "A", null)])).toBe("duplicateEntry");
  });
  it("several byes of different teams are fine (odd field, made by hand)", () => {
    expect(editorProblem([line("m1", "A", null), line("m2", "B", null), line("m3", "C", "D")])).toBeNull();
  });
  it("incomplete wins over duplicate (the first thing the arbiter must fix)", () => {
    expect(editorProblem([line("m1", "A", "A"), line(null, null, null)])).toBe("incompleteMatch");
  });
});

describe("list editing with locked lines", () => {
  const list = [line("m1", "A", "B"), line("m2", "C", "D", true), line("m3", "E", "F")];

  it("addMatch appends an empty new line with a unique key", () => {
    const a = addMatch(addMatch([]));
    expect(a).toHaveLength(2);
    expect(a[0].key).not.toBe(a[1].key);
    expect(a[0]).toMatchObject({ id: null, home: null, away: null });
  });

  it("a line next to a locked line cannot move onto it", () => {
    expect(canMoveMatch(list, 0, 1)).toBe(false);
    expect(canMoveMatch(list, 2, -1)).toBe(false);
  });

  it("the locked line itself cannot move", () => {
    expect(canMoveMatch(list, 1, -1)).toBe(false);
    expect(canMoveMatch(list, 1, 1)).toBe(false);
  });

  it("the first line cannot move up, the last cannot move down", () => {
    const free = [line("a", "A", "B"), line("b", "C", "D")];
    expect(canMoveMatch(free, 0, -1)).toBe(false);
    expect(canMoveMatch(free, 1, 1)).toBe(false);
    expect(canMoveMatch(free, 0, 1)).toBe(true);
  });

  it("moveMatch past a locked line returns an unchanged copy", () => {
    const out = moveMatch(list, 0, 1);
    expect(out).toEqual(list);
    expect(out).not.toBe(list);
  });

  it("moveMatch swaps two free neighbours", () => {
    const free = [line("a", "A", "B"), line("b", "C", "D")];
    expect(moveMatch(free, 1, -1).map((m) => m.id)).toEqual(["b", "a"]);
  });

  it("removeMatch refuses a locked line, removes a free one", () => {
    expect(removeMatch(list, 1).map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
    expect(removeMatch(list, 0).map((m) => m.id)).toEqual(["m2", "m3"]);
  });

  it("removeMatch out of range is a no-op", () => {
    expect(removeMatch(list, 9)).toHaveLength(3);
  });

  it("setSide on a locked line changes nothing; on a free line only that side", () => {
    expect(setSide(list, 1, "home", "Z")[1].home).toBe("C");
    const out = setSide(list, 0, "away", null);
    expect(out[0]).toMatchObject({ home: "A", away: null });
    expect(out[2]).toBe(list[2]);
  });

  it("placedIds: everyone placed elsewhere, byes' empty side not counted", () => {
    const l = [line("a", "A", null), line("b", "C", "D"), line(null, null, null)];
    expect([...placedIds(l, 1)].sort()).toEqual(["A"]);
    expect([...placedIds(l, 2)].sort()).toEqual(["A", "C", "D"]);
  });
});

describe("teamPairingsDiff", () => {
  const original = [line("m1", "A", "B"), line("m2", "C", "D"), line("m3", "E", null)];

  it("unchanged list: an empty diff", () => {
    expect(isEmptyTeamPairingsDiff(teamPairingsDiff(original, original))).toBe(true);
  });

  it("removing everything: every match deleted, nothing else", () => {
    expect(teamPairingsDiff(original, [])).toEqual({ additions: [], deletions: ["m1", "m2", "m3"], updates: [] });
  });

  it("the bye given an opponent is an update of that line", () => {
    const local = [original[0], original[1], { ...original[2], away: "F" }];
    expect(teamPairingsDiff(original, local).updates).toEqual([
      { teamPairingId: "m3", homeTeamId: "E", awayTeamId: "F", position: 3 },
    ]);
  });

  it("removing line 1 shifts lines 2 and 3 up: both are updates with their new position (knockout slot order)", () => {
    const body = teamPairingsDiff(original, original.slice(1));
    expect(body.deletions).toEqual(["m1"]);
    expect(body.updates.map((u) => [u.teamPairingId, u.position])).toEqual([
      ["m2", 1],
      ["m3", 2],
    ]);
  });

  it("an incomplete new line (no home) is not sent", () => {
    const body = teamPairingsDiff(original, [...original, line(null, null, "X")]);
    expect(body.additions).toEqual([]);
  });

  it("a locked match changed by mistake is still sent (the server refuses it, PAIRING_HAS_RESULT)", () => {
    const orig = [line("m1", "A", "B", true)];
    const body = teamPairingsDiff(orig, [{ ...orig[0], away: "C" }]);
    expect(body.updates).toHaveLength(1);
  });

  it("deleting a locked match is sent as a deletion (the server explains the refusal)", () => {
    expect(teamPairingsDiff([line("m1", "A", "B", true)], []).deletions).toEqual(["m1"]);
  });

  it("swapping home and away is an update (colours of the boards depend on it)", () => {
    expect(teamPairingsDiff([line("m1", "A", "B")], [line("m1", "B", "A")]).updates).toEqual([
      { teamPairingId: "m1", homeTeamId: "B", awayTeamId: "A", position: 1 },
    ]);
  });
});

describe("teamRoundToEditor / koRoundToEditor", () => {
  it("a team round with a bye match: away null", () => {
    const out = teamRoundToEditor([{ id: "tp", homeTeam: { id: "H" }, awayTeam: null }]);
    expect(out).toEqual([{ key: "tp", id: "tp", home: "H", away: null }]);
  });

  it("a team round without boards loaded is never locked", () => {
    expect(teamRoundToEditor([{ id: "tp", homeTeam: { id: "H" }, awayTeam: { id: "A" } }])[0].locked).toBeUndefined();
  });

  it("a KNOCKOUT_TEAM match of 2 games: one line, game 1's sides, locked by game 2's board result", () => {
    const out = teamRoundToEditor([
      { id: "g2", homeTeam: { id: "B" }, awayTeam: { id: "A" }, koBracketSlot: 1, koMatchNumber: 2, boardPairings: [{ result: "DRAW", blackPlayerId: "x" }] },
      { id: "g1", homeTeam: { id: "A" }, awayTeam: { id: "B" }, koBracketSlot: 1, koMatchNumber: 1, boardPairings: [] },
      { id: "s2", homeTeam: { id: "C" }, awayTeam: { id: "D" }, koBracketSlot: 2, koMatchNumber: 1, boardPairings: [] },
    ]);
    expect(out).toEqual([
      { key: "g1", id: "g1", home: "A", away: "B", locked: true },
      { key: "s2", id: "s2", home: "C", away: "D" },
    ]);
  });

  it("a knockout round of players: the line follows the slot order, not the board order", () => {
    const p = (id: string, slot: number | null, board: number, w: string, b: string | null, result = "NOT_PLAYED") => ({
      id,
      boardNumber: board,
      koBracketSlot: slot,
      koMatchNumber: 1,
      whitePlayer: { id: w },
      blackPlayer: b ? { id: b } : null,
      result,
    });
    const out = koRoundToEditor([p("x", 2, 1, "C", "D"), p("y", 1, 2, "A", null, "BYE")]);
    expect(out.map((m) => [m.id, m.home, m.away, m.locked ?? false])).toEqual([
      ["y", "A", null, false],
      ["x", "C", "D", false],
    ]);
  });

  it("a knockout game with a forfeit result locks its line; a bye result never does", () => {
    const out = koRoundToEditor([
      { id: "a", boardNumber: 1, koBracketSlot: 1, koMatchNumber: 1, whitePlayer: { id: "A" }, blackPlayer: { id: "B" }, result: "BLACK_WIN_FORFEIT" },
      { id: "c", boardNumber: 2, koBracketSlot: 2, koMatchNumber: 1, whitePlayer: { id: "C" }, blackPlayer: null, result: "BYE" },
    ]);
    expect(out.map((m) => m.locked ?? false)).toEqual([true, false]);
  });

  it("rows without a slot are one line each; a row without a white player is skipped", () => {
    const out = koRoundToEditor([
      { id: "a", boardNumber: 1, koBracketSlot: null, koMatchNumber: null, whitePlayer: { id: "A" }, blackPlayer: { id: "B" } },
      { id: "b", boardNumber: 2, koBracketSlot: null, koMatchNumber: null, whitePlayer: { id: "C" }, blackPlayer: { id: "D" } },
      { id: "z", boardNumber: 3, koBracketSlot: null, koMatchNumber: null, whitePlayer: null, blackPlayer: { id: "E" } },
    ]);
    expect(out.map((m) => m.id)).toEqual(["a", "b"]);
  });
});

describe("koPairingsBody — the body of a knockout round edited in the match editor", () => {
  const orig: KoOriginalRow[] = [
    { id: "o1", boardNumber: 1, koBracketSlot: 1, koMatchNumber: 1, whitePlayer: { id: "A" }, blackPlayer: { id: "B" } },
    { id: "o2", boardNumber: 2, koBracketSlot: 1, koMatchNumber: 2, whitePlayer: { id: "B" }, blackPlayer: { id: "A" } },
    { id: "o3", boardNumber: 3, koBracketSlot: 2, koMatchNumber: 1, whitePlayer: { id: "C" }, blackPlayer: null },
  ];

  it("3 games per match: one board, colours alternate home, away, home", () => {
    const body = koPairingsBody([], [line(null, "X", "Y")], 3);
    expect(body.additions).toEqual([
      { whitePlayerId: "X", blackPlayerId: "Y", boardNumber: 1 },
      { whitePlayerId: "Y", blackPlayerId: "X", boardNumber: 1 },
      { whitePlayerId: "X", blackPlayerId: "Y", boardNumber: 1 },
    ]);
  });

  it("games per match 0 (unset) still writes one game", () => {
    expect(koPairingsBody([], [line(null, "X", "Y")], 0).additions).toHaveLength(1);
  });

  it("a bye is one row whatever the games per match", () => {
    expect(koPairingsBody([], [line(null, "X", null)], 4).additions).toEqual([
      { whitePlayerId: "X", blackPlayerId: null, boardNumber: 1 },
    ]);
  });

  it("nothing locked: every original row is deleted and the matches written anew", () => {
    const body = koPairingsBody(orig, [line("o1", "A", "B"), line("o3", "C", null)], 2);
    expect(body.deletions).toEqual(["o1", "o2", "o3"]);
    expect(body.updates).toEqual([]);
    expect(body.additions.map((a) => a.boardNumber)).toEqual([1, 1, 2]);
  });

  it("a locked two-game match moved below a bye keeps both its rows, renumbered after the bye", () => {
    const body = koPairingsBody(orig, [line("o3", "C", null), line("o1", "A", "B", true)], 2);
    expect(body.deletions).toEqual(["o3"]);
    expect(body.additions).toEqual([{ whitePlayerId: "C", blackPlayerId: null, boardNumber: 1 }]);
    expect(body.updates).toEqual([
      { pairingId: "o1", whitePlayerId: "A", blackPlayerId: "B", boardNumber: 2 },
      { pairingId: "o2", whitePlayerId: "B", blackPlayerId: "A", boardNumber: 2 },
    ]);
  });

  it("an empty list deletes every row", () => {
    expect(koPairingsBody(orig, [], 2)).toEqual({ updates: [], deletions: ["o1", "o2", "o3"], additions: [] });
  });

  it("a line without a home side is skipped (no board number used)", () => {
    const body = koPairingsBody([], [line(null, null, "Q"), line(null, "X", null)], 1);
    expect(body.additions).toEqual([{ whitePlayerId: "X", blackPlayerId: null, boardNumber: 1 }]);
  });
});
