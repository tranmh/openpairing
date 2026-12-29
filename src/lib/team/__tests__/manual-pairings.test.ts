import { describe, expect, test } from "vitest";
import {
  buildManualByeBoards,
  buildManualMatchBoards,
  groupTeamMatches,
  knockoutGameRows,
  roundNotPairedBlock,
  validateTeamPairingEdit,
  type TeamPairingRow,
} from "../manual-pairings";

/**
 * The team pairing editor's rules (docs/plans/arbiter-flexibility.md, Phase 2).
 */
const roster = (team: string, n: number, inactive: number[] = []) =>
  Array.from({ length: n }, (_, i) => ({
    playerId: `${team}${i + 1}`,
    boardNumber: i + 1,
    active: !inactive.includes(i + 1),
  }));

const SETTINGS = { boardCount: 4, colorForHome: "WHITE" as const, allBoardsSameColor: false };

describe("buildManualMatchBoards", () => {
  test("full rosters: one board each, colours alternate from the home side", () => {
    const { boards, shortHome, shortAway } = buildManualMatchBoards(roster("H", 4), roster("A", 4), SETTINGS);
    expect(boards).toEqual([
      { boardNumber: 1, whitePlayerId: "H1", blackPlayerId: "A1", result: "NOT_PLAYED", whiteIsHome: true },
      { boardNumber: 2, whitePlayerId: "A2", blackPlayerId: "H2", result: "NOT_PLAYED", whiteIsHome: false },
      { boardNumber: 3, whitePlayerId: "H3", blackPlayerId: "A3", result: "NOT_PLAYED", whiteIsHome: true },
      { boardNumber: 4, whitePlayerId: "A4", blackPlayerId: "H4", result: "NOT_PLAYED", whiteIsHome: false },
    ]);
    expect([shortHome, shortAway]).toEqual([0, 0]);
  });

  test("a withdrawn member is skipped and the reserve moves up", () => {
    const { boards } = buildManualMatchBoards(roster("H", 5, [2]), roster("A", 4), SETTINGS);
    expect(boards.map((b) => [b.whitePlayerId, b.blackPlayerId])).toEqual([
      ["H1", "A1"],
      ["A2", "H3"],
      ["H4", "A3"],
      ["A4", "H5"],
    ]);
  });

  // Final review, finding 12: a board the short side cannot staff is lost by
  // forfeit (DSB / FIDE practice) — a board row with the present player as
  // white, no black, the forfeit win already entered; the match score counts it.
  test("a short roster: every board without a player is lost by forfeit, and says how many", () => {
    const result = buildManualMatchBoards(roster("H", 4), roster("A", 4, [3, 4]), SETTINGS);
    expect(result.boards).toEqual([
      { boardNumber: 1, whitePlayerId: "H1", blackPlayerId: "A1", result: "NOT_PLAYED", whiteIsHome: true },
      { boardNumber: 2, whitePlayerId: "A2", blackPlayerId: "H2", result: "NOT_PLAYED", whiteIsHome: false },
      { boardNumber: 3, whitePlayerId: "H3", blackPlayerId: null, result: "WHITE_WIN_FORFEIT", whiteIsHome: true },
      { boardNumber: 4, whitePlayerId: "H4", blackPlayerId: null, result: "WHITE_WIN_FORFEIT", whiteIsHome: true },
    ]);
    expect([result.shortHome, result.shortAway]).toEqual([0, 2]);
    expect([result.homeScore, result.awayScore]).toEqual([2, 0]);
  });

  test("the home side short: the away player present wins the empty board by forfeit", () => {
    const result = buildManualMatchBoards(roster("H", 3), roster("A", 4), SETTINGS);
    expect(result.boards[3]).toEqual({ boardNumber: 4, whitePlayerId: "A4", blackPlayerId: null, result: "WHITE_WIN_FORFEIT", whiteIsHome: false });
    expect([result.shortHome, result.shortAway]).toEqual([1, 0]);
    expect([result.homeScore, result.awayScore]).toEqual([0, 1]);
  });

  test("a board neither side can staff has no row (0–0, a double forfeit)", () => {
    const result = buildManualMatchBoards(roster("H", 3), roster("A", 3), SETTINGS);
    expect(result.boards.map((b) => b.boardNumber)).toEqual([1, 2, 3]);
    expect([result.shortHome, result.shortAway, result.homeScore, result.awayScore]).toEqual([1, 1, 0, 0]);
  });

  test("a full match has no score before results are entered", () => {
    const result = buildManualMatchBoards(roster("H", 4), roster("A", 4), SETTINGS);
    expect([result.homeScore, result.awayScore]).toEqual([0, 0]);
  });

  test("all boards in the home colour when the tournament says so", () => {
    const { boards } = buildManualMatchBoards(roster("H", 2), roster("A", 2), {
      boardCount: 2,
      colorForHome: "BLACK",
      allBoardsSameColor: true,
    });
    expect(boards.map((b) => b.blackPlayerId)).toEqual(["H1", "H2"]);
  });
});

describe("buildManualByeBoards", () => {
  test("active members on boards 1..n with the bye result", () => {
    expect(buildManualByeBoards(roster("B", 3, [1]), 2, "BYE")).toEqual([
      { boardNumber: 1, whitePlayerId: "B2", blackPlayerId: null, result: "BYE", whiteIsHome: true },
      { boardNumber: 2, whitePlayerId: "B3", blackPlayerId: null, result: "BYE", whiteIsHome: true },
    ]);
  });
});

describe("knockoutGameRows", () => {
  test("games alternate home and away", () => {
    expect(knockoutGameRows({ homeTeamId: "A", awayTeamId: "B" }, 3)).toEqual([
      { homeTeamId: "A", awayTeamId: "B", koMatchNumber: 1 },
      { homeTeamId: "B", awayTeamId: "A", koMatchNumber: 2 },
      { homeTeamId: "A", awayTeamId: "B", koMatchNumber: 3 },
    ]);
  });
  test("a bye is one row", () => {
    expect(knockoutGameRows({ homeTeamId: "A", awayTeamId: null }, 2)).toEqual([
      { homeTeamId: "A", awayTeamId: null, koMatchNumber: 1 },
    ]);
  });
});

const row = (id: string, h: string, a: string | null, slot: number | null = null, game: number | null = null): TeamPairingRow => ({
  id,
  homeTeamId: h,
  awayTeamId: a,
  koBracketSlot: slot,
  koMatchNumber: game,
  isManual: true,
});

describe("groupTeamMatches", () => {
  test("outside knockout every row is a match", () => {
    expect(groupTeamMatches([row("1", "A", "B"), row("2", "C", null)], false).map((m) => m.rowIds)).toEqual([
      ["1"],
      ["2"],
    ]);
  });
  test("in knockout the games of one slot are one match, addressed by game 1", () => {
    const matches = groupTeamMatches([row("g2", "B", "A", 1, 2), row("g1", "A", "B", 1, 1), row("x", "C", "D", 2, 1)], true);
    expect(matches.map((m) => [m.id, m.homeTeamId, m.rowIds])).toEqual([
      ["g1", "A", ["g1", "g2"]],
      ["x", "C", ["x"]],
    ]);
  });
});

describe("validateTeamPairingEdit", () => {
  const teams = ["A", "B", "C", "D"].map((id) => ({ id, active: id !== "D" }));
  const matches = groupTeamMatches([row("m1", "A", "B")], false);

  test("a valid edit, with a team bye", () => {
    expect(
      validateTeamPairingEdit(matches, { additions: [{ homeTeamId: "C", awayTeamId: null }], deletions: [], updates: [] }, teams),
    ).toEqual({ error: null, withdrawnTeamIds: [] });
  });

  test("a match that is not in the round", () => {
    expect(validateTeamPairingEdit(matches, { additions: [], deletions: ["zz"], updates: [] }, teams).error).toEqual({
      code: "teamPairingNotInRound",
      params: { teamPairingId: "zz" },
    });
  });

  test("a team against itself", () => {
    expect(
      validateTeamPairingEdit(matches, { additions: [{ homeTeamId: "C", awayTeamId: "C" }], deletions: [], updates: [] }, teams).error?.code,
    ).toBe("teamCannotPlayItself");
  });

  test("a team of another tournament", () => {
    expect(
      validateTeamPairingEdit(matches, { additions: [{ homeTeamId: "C", awayTeamId: "X" }], deletions: [], updates: [] }, teams).error?.code,
    ).toBe("teamsNotInTournament");
  });

  test("a team twice in the round — also against an unchanged match", () => {
    expect(
      validateTeamPairingEdit(matches, { additions: [{ homeTeamId: "C", awayTeamId: "A" }], deletions: [], updates: [] }, teams).error,
    ).toEqual({ code: "duplicateTeamInRound", params: { teamId: "A" } });
  });

  test("replacing a match frees its teams", () => {
    expect(
      validateTeamPairingEdit(
        matches,
        { additions: [], deletions: [], updates: [{ teamPairingId: "m1", homeTeamId: "B", awayTeamId: "A" }] },
        teams,
      ).error,
    ).toBeNull();
  });

  test("a withdrawn team is reported for the acknowledgeable block, not refused", () => {
    expect(
      validateTeamPairingEdit(matches, { additions: [{ homeTeamId: "C", awayTeamId: "D" }], deletions: [], updates: [] }, teams),
    ).toEqual({ error: null, withdrawnTeamIds: ["D"] });
  });
});

describe("roundNotPairedBlock", () => {
  test("ROUND_NOT_PAIRED naming the round, enter results as the way out", () => {
    expect(roundNotPairedBlock(4, "COMPLETED")).toEqual({
      code: "ROUND_NOT_PAIRED",
      error: { ns: "tournamentApi", key: "editPairingsOnlyWhenPaired" },
      params: { roundNumber: 4 },
      workaroundParams: { enterResults: { roundNumber: 4 } },
    });
  });

  test("a PENDING placeholder: no way out (it has no results to enter)", () => {
    expect(roundNotPairedBlock(4, "PENDING")).toMatchObject({ code: "ROUND_NOT_PAIRED", workarounds: [] });
  });
});
