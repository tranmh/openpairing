/**
 * Arbiter cases for the team pairing editor (docs/plans/arbiter-flexibility.md,
 * Phase 2): re-pairing a round by hand — swapping opponents, giving a team a
 * bye, deleting a match, placing a withdrawn team, a knockout match of
 * several games.
 *
 * Rules (src/lib/team/manual-pairings.ts): edited matches belong to the
 * round, a team never meets itself, every team belongs to the tournament,
 * no team plays twice in the round after the edit; withdrawn teams the edit
 * seats are reported (TEAM_WITHDRAWN), not refused.
 */
import { describe, expect, it } from "vitest";
import {
  buildManualByeBoards,
  groupTeamMatches,
  knockoutGameRows,
  roundNotPairedBlock,
  TEAM_EDIT_ERROR_CODES,
  validateTeamPairingEdit,
  type TeamMatch,
  type TeamPairingMutation,
  type TeamPairingRow,
} from "../manual-pairings";

const match = (id: string, home: string, away: string | null): TeamMatch => ({
  id,
  homeTeamId: home,
  awayTeamId: away,
  rowIds: [id],
  koBracketSlot: null,
  isManual: false,
});

const teams = (ids: string, withdrawn = "") =>
  ids.split("").map((id) => ({ id, active: !withdrawn.includes(id) }));

const mut = (m: Partial<TeamPairingMutation>): TeamPairingMutation => ({
  additions: [],
  deletions: [],
  updates: [],
  ...m,
});

// Round of 5 teams: A–B, C–D, E has the bye.
const ROUND = [match("m1", "A", "B"), match("m2", "C", "D"), match("m3", "E", null)];
const ALL = teams("ABCDEF");

describe("validateTeamPairingEdit — accepted edits", () => {
  it("an empty save changes nothing", () => {
    expect(validateTeamPairingEdit(ROUND, mut({}), ALL)).toEqual({ error: null, withdrawnTeamIds: [] });
  });

  it("swapping opponents of two matches (A–C, B–D) with two updates", () => {
    const v = validateTeamPairingEdit(
      ROUND,
      mut({
        updates: [
          { teamPairingId: "m1", homeTeamId: "A", awayTeamId: "C" },
          { teamPairingId: "m2", homeTeamId: "B", awayTeamId: "D" },
        ],
      }),
      ALL,
    );
    expect(v.error).toBeNull();
  });

  it("moving the bye: E plays A, B gets the bye (two updates)", () => {
    const v = validateTeamPairingEdit(
      ROUND,
      mut({
        updates: [
          { teamPairingId: "m1", homeTeamId: "E", awayTeamId: "A" },
          { teamPairingId: "m3", homeTeamId: "B", awayTeamId: null },
        ],
      }),
      ALL,
    );
    expect(v.error).toBeNull();
  });

  it("deleting every match and pairing the round anew", () => {
    const v = validateTeamPairingEdit(
      ROUND,
      mut({
        deletions: ["m1", "m2", "m3"],
        additions: [
          { homeTeamId: "A", awayTeamId: "D" },
          { homeTeamId: "B", awayTeamId: "E" },
          { homeTeamId: "C", awayTeamId: null },
        ],
      }),
      ALL,
    );
    expect(v.error).toBeNull();
  });

  it("deleting a match and placing the very same pairing again", () => {
    expect(
      validateTeamPairingEdit(ROUND, mut({ deletions: ["m1"], additions: [{ homeTeamId: "A", awayTeamId: "B" }] }), ALL).error,
    ).toBeNull();
  });

  it("a late team (F) gets a bye of its own", () => {
    expect(validateTeamPairingEdit(ROUND, mut({ additions: [{ homeTeamId: "F", awayTeamId: null }] }), ALL).error).toBeNull();
  });

  it("deleting the bye match only (E sits out unpaired) is allowed", () => {
    expect(validateTeamPairingEdit(ROUND, mut({ deletions: ["m3"] }), ALL).error).toBeNull();
  });

  it("the same id deleted twice is still one deletion", () => {
    expect(validateTeamPairingEdit(ROUND, mut({ deletions: ["m2", "m2"] }), ALL).error).toBeNull();
  });

  it("an edit of a round without any match (every team placed by hand)", () => {
    const v = validateTeamPairingEdit(
      [],
      mut({ additions: [{ homeTeamId: "A", awayTeamId: "B" }, { homeTeamId: "C", awayTeamId: "D" }] }),
      ALL,
    );
    expect(v.error).toBeNull();
  });
});

describe("validateTeamPairingEdit — refusals", () => {
  it("one update only (A–C) while C still plays D: C twice", () => {
    expect(
      validateTeamPairingEdit(ROUND, mut({ updates: [{ teamPairingId: "m1", homeTeamId: "A", awayTeamId: "C" }] }), ALL).error,
    ).toEqual({ code: "duplicateTeamInRound", params: { teamId: "C" } });
  });

  it("a bye for a team that already plays: duplicate", () => {
    expect(validateTeamPairingEdit(ROUND, mut({ additions: [{ homeTeamId: "A", awayTeamId: null }] }), ALL).error?.code).toBe(
      "duplicateTeamInRound",
    );
  });

  it("a second bye for the team that already has the bye: duplicate", () => {
    expect(validateTeamPairingEdit(ROUND, mut({ additions: [{ homeTeamId: "E", awayTeamId: null }] }), ALL).error).toEqual({
      code: "duplicateTeamInRound",
      params: { teamId: "E" },
    });
  });

  it("two additions seating F twice", () => {
    const v = validateTeamPairingEdit(
      [],
      mut({ additions: [{ homeTeamId: "F", awayTeamId: "A" }, { homeTeamId: "B", awayTeamId: "F" }] }),
      ALL,
    );
    expect(v.error).toEqual({ code: "duplicateTeamInRound", params: { teamId: "F" } });
  });

  it("an update making a team play itself", () => {
    expect(
      validateTeamPairingEdit(ROUND, mut({ updates: [{ teamPairingId: "m1", homeTeamId: "B", awayTeamId: "B" }] }), ALL).error,
    ).toEqual({ code: "teamCannotPlayItself" });
  });

  it("a bye for a team of another tournament", () => {
    expect(validateTeamPairingEdit(ROUND, mut({ additions: [{ homeTeamId: "Z", awayTeamId: null }] }), ALL).error?.code).toBe(
      "teamsNotInTournament",
    );
  });

  it("an update of a match of another round", () => {
    expect(
      validateTeamPairingEdit(ROUND, mut({ updates: [{ teamPairingId: "other", homeTeamId: "A", awayTeamId: "B" }] }), ALL).error,
    ).toEqual({ code: "teamPairingNotInRound", params: { teamPairingId: "other" } });
  });

  it("a match not in the round wins over a team playing itself (checked first)", () => {
    const v = validateTeamPairingEdit(
      ROUND,
      mut({ deletions: ["nope"], additions: [{ homeTeamId: "A", awayTeamId: "A" }] }),
      ALL,
    );
    expect(v.error?.code).toBe("teamPairingNotInRound");
  });

  it("a team playing itself wins over an unknown team", () => {
    const v = validateTeamPairingEdit(
      ROUND,
      mut({ additions: [{ homeTeamId: "Z", awayTeamId: "Y" }, { homeTeamId: "F", awayTeamId: "F" }] }),
      ALL,
    );
    expect(v.error?.code).toBe("teamCannotPlayItself");
  });

  it("a refused edit reports no withdrawn team", () => {
    const v = validateTeamPairingEdit(
      ROUND,
      mut({ additions: [{ homeTeamId: "F", awayTeamId: "A" }] }),
      teams("ABCDEF", "F"),
    );
    expect(v).toEqual({ error: { code: "duplicateTeamInRound", params: { teamId: "A" } }, withdrawnTeamIds: [] });
  });

  it("the second game row of a knockout match is not a match id", () => {
    const ko: TeamMatch[] = [{ id: "g1", homeTeamId: "A", awayTeamId: "B", rowIds: ["g1", "g2"], koBracketSlot: 1, isManual: false }];
    expect(validateTeamPairingEdit(ko, mut({ deletions: ["g2"] }), ALL).error?.code).toBe("teamPairingNotInRound");
  });
});

describe("validateTeamPairingEdit — withdrawn teams (TEAM_WITHDRAWN)", () => {
  it("a withdrawn team placed in a match is named", () => {
    const v = validateTeamPairingEdit(ROUND, mut({ additions: [{ homeTeamId: "F", awayTeamId: null }] }), teams("ABCDEF", "F"));
    expect(v).toEqual({ error: null, withdrawnTeamIds: ["F"] });
  });

  it("a withdrawn team only already in the round (not edited) is not named", () => {
    const v = validateTeamPairingEdit(ROUND, mut({ additions: [{ homeTeamId: "F", awayTeamId: null }] }), teams("ABCDEF", "C"));
    expect(v.withdrawnTeamIds).toEqual([]);
  });

  it("both teams of a placed match withdrawn: both named, in seat order", () => {
    const v = validateTeamPairingEdit(
      ROUND,
      mut({ updates: [{ teamPairingId: "m2", homeTeamId: "D", awayTeamId: "C" }] }),
      teams("ABCDEF", "CD"),
    );
    expect(v.withdrawnTeamIds).toEqual(["D", "C"]);
  });

  it("a withdrawn team named once even when it appears in an update and its match is re-placed", () => {
    const v = validateTeamPairingEdit(
      ROUND,
      mut({ deletions: ["m3"], updates: [{ teamPairingId: "m1", homeTeamId: "E", awayTeamId: "A" }], additions: [{ homeTeamId: "B", awayTeamId: null }] }),
      teams("ABCDEF", "E"),
    );
    expect(v).toEqual({ error: null, withdrawnTeamIds: ["E"] });
  });
});

describe("groupTeamMatches", () => {
  const row = (id: string, home: string, away: string | null, slot: number | null, game: number | null, isManual = false): TeamPairingRow => ({
    id,
    homeTeamId: home,
    awayTeamId: away,
    koBracketSlot: slot,
    koMatchNumber: game,
    isManual,
  });

  it("outside knockout every row is a match of its own, in the given order", () => {
    const m = groupTeamMatches([row("r2", "C", "D", 1, 1), row("r1", "A", "B", 1, 2)], false);
    expect(m.map((x) => [x.id, x.rowIds])).toEqual([
      ["r2", ["r2"]],
      ["r1", ["r1"]],
    ]);
  });

  it("knockout: two games of a slot are one match under game 1, even when game 2 comes first", () => {
    const m = groupTeamMatches([row("g2", "B", "A", 1, 2), row("g1", "A", "B", 1, 1)], true);
    expect(m).toEqual([{ id: "g1", homeTeamId: "A", awayTeamId: "B", rowIds: ["g1", "g2"], koBracketSlot: 1, isManual: false }]);
  });

  it("knockout: matches come in slot order", () => {
    const m = groupTeamMatches([row("s3", "E", "F", 3, 1), row("s1", "A", "B", 1, 1), row("s2", "C", "D", 2, 1)], true);
    expect(m.map((x) => x.koBracketSlot)).toEqual([1, 2, 3]);
  });

  it("knockout: a match is hand-made only if every game is", () => {
    const m = groupTeamMatches([row("g1", "A", "B", 1, 1, true), row("g2", "B", "A", 1, 2, false)], true);
    expect(m[0].isManual).toBe(false);
    const all = groupTeamMatches([row("g1", "A", "B", 1, 1, true), row("g2", "B", "A", 1, 2, true)], true);
    expect(all[0].isManual).toBe(true);
  });

  it("knockout: rows without a slot stay separate matches", () => {
    const m = groupTeamMatches([row("x", "A", "B", null, 1), row("y", "C", "D", null, 1)], true);
    expect(m.map((x) => x.rowIds)).toEqual([["x"], ["y"]]);
  });

  it("knockout: a legacy row without a game number counts as game 1", () => {
    const m = groupTeamMatches([row("g2", "B", "A", 2, 2), row("old", "A", "B", 2, null)], true);
    expect(m[0].id).toBe("old");
    expect(m[0].rowIds).toEqual(["old", "g2"]);
  });

  it("knockout: a bye slot is one match of one row", () => {
    const m = groupTeamMatches([row("bye", "A", null, 4, 1)], true);
    expect(m).toEqual([{ id: "bye", homeTeamId: "A", awayTeamId: null, rowIds: ["bye"], koBracketSlot: 4, isManual: false }]);
  });

  it("no rows: no matches", () => {
    expect(groupTeamMatches([], true)).toEqual([]);
    expect(groupTeamMatches([], false)).toEqual([]);
  });
});

describe("knockoutGameRows", () => {
  it.each([
    [1, ["A-B"]],
    [2, ["A-B", "B-A"]],
    [3, ["A-B", "B-A", "A-B"]],
    [4, ["A-B", "B-A", "A-B", "B-A"]],
  ])("%d games alternate home and away, game 1 as placed", (games, expected) => {
    const rows = knockoutGameRows({ homeTeamId: "A", awayTeamId: "B" }, games);
    expect(rows.map((r) => `${r.homeTeamId}-${r.awayTeamId}`)).toEqual(expected);
    expect(rows.map((r) => r.koMatchNumber)).toEqual(expected.map((_, i) => i + 1));
  });

  it.each([0, -3])("an invalid games-per-match (%d) still plays one game", (games) => {
    expect(knockoutGameRows({ homeTeamId: "A", awayTeamId: "B" }, games)).toEqual([{ homeTeamId: "A", awayTeamId: "B", koMatchNumber: 1 }]);
  });

  it("a bye is one row however many games a match has", () => {
    expect(knockoutGameRows({ homeTeamId: "A", awayTeamId: null }, 4)).toEqual([{ homeTeamId: "A", awayTeamId: null, koMatchNumber: 1 }]);
  });

  it("each team is home in half of an even number of games", () => {
    const rows = knockoutGameRows({ homeTeamId: "A", awayTeamId: "B" }, 6);
    expect(rows.filter((r) => r.homeTeamId === "A")).toHaveLength(3);
  });
});

describe("buildManualByeBoards", () => {
  const roster = (n: number, inactive: number[] = []) =>
    Array.from({ length: n }, (_, i) => ({ playerId: `p${i + 1}`, boardNumber: i + 1, active: !inactive.includes(i + 1) }));

  it("a half-point bye result is written on every board", () => {
    const rows = buildManualByeBoards(roster(4), 4, "HALF_POINT_BYE");
    expect(rows.map((r) => r.result)).toEqual(["HALF_POINT_BYE", "HALF_POINT_BYE", "HALF_POINT_BYE", "HALF_POINT_BYE"]);
  });

  it("a short team's bye has only its active players' boards", () => {
    expect(buildManualByeBoards(roster(4, [1, 3]), 4, "BYE").map((r) => [r.boardNumber, r.whitePlayerId])).toEqual([
      [1, "p2"],
      [2, "p4"],
    ]);
  });

  it("every bye board has no Black player and is the home team's", () => {
    for (const r of buildManualByeBoards(roster(6), 4, "BYE")) {
      expect(r.blackPlayerId).toBeNull();
      expect(r.whiteIsHome).toBe(true);
    }
  });

  it("reserves beyond the board count get no bye board", () => {
    expect(buildManualByeBoards(roster(8), 4, "BYE")).toHaveLength(4);
  });

  it("a team without anyone: no bye boards", () => {
    expect(buildManualByeBoards([], 4, "BYE")).toEqual([]);
  });
});

describe("roundNotPairedBlock / the error code list", () => {
  it("a COMPLETED round offers entering its results as the way out", () => {
    expect(roundNotPairedBlock(3, "COMPLETED")).toEqual({
      code: "ROUND_NOT_PAIRED",
      error: { ns: "tournamentApi", key: "editPairingsOnlyWhenPaired" },
      params: { roundNumber: 3 },
      workaroundParams: { enterResults: { roundNumber: 3 } },
    });
  });

  it("a PENDING placeholder offers no way out", () => {
    expect(roundNotPairedBlock(1, "PENDING").workarounds).toEqual([]);
  });

  it("the error code list names each refusal once", () => {
    expect(new Set(TEAM_EDIT_ERROR_CODES).size).toBe(TEAM_EDIT_ERROR_CODES.length);
    expect([...TEAM_EDIT_ERROR_CODES].sort()).toEqual(
      ["duplicateTeamInRound", "koTiebreakPairNotInMatch", "teamCannotPlayItself", "teamPairingNotInRound", "teamsNotInTournament"],
    );
  });
});
