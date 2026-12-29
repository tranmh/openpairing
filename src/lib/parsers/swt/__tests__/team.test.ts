import { describe, it, expect } from "vitest";
import { GameResult, RoundStatus, TournamentStatus, TournamentType } from "@/generated/prisma/client";
import {
  HEADER_SIZE,
  OFF,
  SwtParseError,
  decodeSwt,
  deriveBoardColours,
  expectedSize,
  parseSwt,
  type SwtParseErrorCode,
} from "..";
import { ENTRIES, TeamBuilder, craft } from "./craft";
import { detectTeamScoring } from "../team-transform";
import type { SwtFile } from "../decode";
import type { SwtTeamRound } from "../rounds";

/** 4 teams of 2 players (+ the given extra players per team), 2 boards, `rounds` rounds. */
function four(rounds = 1, sizes = [2, 2, 2, 2]): TeamBuilder {
  return new TeamBuilder(sizes, rounds, 2);
}

function team(bytes: Uint8Array, opts: Parameters<typeof parseSwt>[1] = {}) {
  const parsed = parseSwt(bytes, opts);
  if (!parsed.ok) throw new Error(`unexpected refusal: ${parsed.error.code} ${parsed.error.message}`);
  if (parsed.kind !== "team") throw new Error("read as an individual file");
  return parsed.input;
}

function refused(bytes: Uint8Array, code: SwtParseErrorCode, opts: Parameters<typeof parseSwt>[1] = {}): SwtParseError {
  const parsed = parseSwt(bytes, opts);
  if (parsed.ok) throw new Error(`accepted as ${parsed.kind}`);
  expect(parsed.error).toBeInstanceOf(SwtParseError);
  expect(parsed.error.code, parsed.error.message).toBe(code);
  return parsed.error;
}

const boards = (input: ReturnType<typeof team>, round: number) =>
  input.rounds[round - 1].matches.map((m) => [
    m.homeTeam,
    m.awayTeam,
    m.boards.map((b) => [b.boardNumber, b.whitePairingNumber, b.blackPairingNumber, b.result, b.whiteIsHome]),
  ]);

const inferredKinds = (input: ReturnType<typeof team>) =>
  Object.keys(
    (input.warnings.find((w) => w.code === "INFERRED_TEAM_ENCODING")?.context?.rounds as Record<string, number[]>) ?? {},
  );

describe("decodeSwt — team layout", () => {
  it("the size formula counts team cards and team records", () => {
    expect(expectedSize(87, 7, 18)).toBe(13384 + 87 * 7 * 19 + 18 * 7 * 19 + 87 * 655 + 18 * 655);
    expect(expectedSize(4, 3)).toBe(expectedSize(4, 3, 0));
  });

  it("an individual file is kind individual, without teams", () => {
    const f = decodeSwt(craft(ENTRIES, 3));
    expect(f).toMatchObject({ kind: "individual", boardsPerTeam: 0, teams: [] });
    expect(f.entries[0].team).toBeUndefined();
    expect(f.entries[0].cards[0].lineup).toBeUndefined();
  });

  it("reads the team count, boards, team cards and records, player → team", () => {
    const b = four().match(1, 1, 2, 1, [15, 10]).match(1, 3, 4, 2, [5, 15]);
    const f = decodeSwt(b.build({ title: "Crafted team" }));
    expect(f.kind).toBe("team");
    expect(f.boardsPerTeam).toBe(2);
    expect(f.teams.map((t) => [t.number, t.name, t.recordNumber, t.firstPlayer, t.playerCount])).toEqual([
      [1, "Crafted Team 1", 1, 0, 2],
      [2, "Crafted Team 2", 2, 2, 2],
      [3, "Crafted Team 3", 3, 4, 2],
      [4, "Crafted Team 4", 4, 6, 2],
    ]);
    expect(f.teams[0].cards[0]).toEqual({ colour: 1, opponent: 1000, result: 0, table: 1 });
    expect(f.entries[2]).toMatchObject({ team: { number: 2, position: 1 } });
    expect(f.entries[0].cards[0]).toMatchObject({ colour: 3, opponent: 3, result: 15, lineup: 1 });
  });

  it("a size mismatch of a team file is SIZE_MISMATCH and names the teams", () => {
    const bytes = four().match(1, 1, 2, 1, [15, 15]).match(1, 3, 4, 2, [15, 15]).build();
    const error = refused(bytes.subarray(0, bytes.length - 655), "SIZE_MISMATCH");
    expect(error.message).toMatch(/4 teams/);
    // Read without the team block (count cleared), the size does not fit either.
    const cleared = bytes.slice();
    cleared[OFF.teams] = 0;
    refused(cleared, "SIZE_MISMATCH");
  });
});

describe("parseSwt — team files", () => {
  it("a finished Swiss team round: teams, rosters, boards, home / away and colours", () => {
    const b = four(1, [2, 3, 2, 2]).match(1, 1, 2, 1, [15, 10]).match(1, 3, 4, 2, [5, 15]);
    const input = team(b.build({ title: "Crafted team", startDate: "19.09.2026" }));
    expect(input.tournament).toMatchObject({
      type: TournamentType.SWISS_TEAM,
      name: "Crafted team",
      rounds: 1,
      boardCount: 2,
      colorForHome: "BLACK",
      dateFrom: "2026-09-19",
    });
    expect(input.allBoardsSameColor).toBe(false);
    expect(input.inferredStatus).toBe(TournamentStatus.COMPLETED);
    expect(input.players).toHaveLength(9);
    expect(input.teams).toEqual([
      { name: "Crafted Team 1", startingRank: 1, members: [1, 2] },
      { name: "Crafted Team 2", startingRank: 2, members: [3, 4, 5] },
      { name: "Crafted Team 3", startingRank: 3, members: [6, 7] },
      { name: "Crafted Team 4", startingRank: 4, members: [8, 9] },
    ]);
    // Home (team colour 1) has black on board 1, white on board 2.
    expect(boards(input, 1)).toEqual([
      [1, 2, [[1, 3, 1, GameResult.BLACK_WIN, false], [2, 2, 4, GameResult.DRAW, true]]],
      [3, 4, [[1, 8, 6, GameResult.WHITE_WIN, false], [2, 7, 9, GameResult.WHITE_WIN, true]]],
    ]);
    expect(input.rounds[0].status).toBe(RoundStatus.COMPLETED);
    // The crafted file stores no team ranks: the scoring is assumed (2-1-0) and warned about.
    expect(input.tournament.pairingsAccordingTo).toBe("MATCH_POINTS_2_1_0");
    expect(input.warnings.map((w) => w.code)).toEqual(["TEAM_SCORING_DEFAULTS"]);
    expect(input.warnings[0].context).toMatchObject({
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      scoringFromFile: false,
      scoringDetection: "NOT_RANKED",
      matchPointsForBye: 0,
      colorForHome: "BLACK",
      coloursFromFile: true,
    });
  });

  it("a reserve: line-up places decide the boards, not the roster; a reserve's stale result is ignored", () => {
    const b = four(2, [3, 2, 2, 2]);
    b.match(1, 1, 2, 1, [15, 15]).match(1, 3, 4, 2, [15, 15]);
    // Round 2: team 1 plays its roster places 3 and 1; place 2 sits out with a stale result byte.
    b.match(2, 1, 3, 1, [10, 5], { homeLineup: [3, 1, 2] }).match(2, 2, 4, 2, [15, 15]);
    b.entries[1].cards[1]!.result = 5;
    const input = team(b.build());
    expect(input.teams[0].members).toEqual([1, 2, 3]);
    expect(boards(input, 2)[0]).toEqual([
      1,
      3,
      [[1, 6, 3, GameResult.DRAW, false], [2, 1, 7, GameResult.BLACK_WIN, true]],
    ]);
  });

  it("the RR flag makes a team round robin; the override picks the other team type", () => {
    const bytes = () => four().match(1, 1, 2, 1, [15, 15]).match(1, 3, 4, 2, [15, 15]).build({ roundRobin: true });
    expect(team(bytes()).tournament.type).toBe(TournamentType.RR_TEAM);
    expect(team(bytes(), { typeOverride: "SWISS_TEAM" }).tournament.type).toBe(TournamentType.SWISS_TEAM);
    const swiss = four().match(1, 1, 2, 1, [15, 15]).match(1, 3, 4, 2, [15, 15]).build();
    expect(team(swiss, { typeOverride: "RR_TEAM" }).tournament.type).toBe(TournamentType.RR_TEAM);
  });

  it("an override across the individual / team line is refused", () => {
    const teamFile = four().match(1, 1, 2, 1, [15, 15]).match(1, 3, 4, 2, [15, 15]).build();
    expect(refused(teamFile, "TYPE_OVERRIDE_MISMATCH", { typeOverride: "SWISS" }).message).toMatch(/team tournament/);
    refused(teamFile, "TYPE_OVERRIDE_MISMATCH", { typeOverride: "ROUND_ROBIN" });
    expect(refused(craft(ENTRIES, 3), "TYPE_OVERRIDE_MISMATCH", { typeOverride: "SWISS_TEAM" }).message).toMatch(
      /individual tournament/,
    );
    refused(craft(ENTRIES, 3), "TYPE_OVERRIDE_MISMATCH", { typeOverride: "RR_TEAM" });
  });

  it("an open team round: no result → PAIRED, some → IN_PROGRESS; the tournament IN_PROGRESS", () => {
    const b = four(3);
    b.match(1, 1, 2, 1, [15, 10]).match(1, 3, 4, 2, [5, 15]);
    b.match(2, 1, 3, 1, [0, 0]).match(2, 2, 4, 2, [0, 0]);
    const paired = team(b.build({ roundsPaired: 2, roundsPlayed: 1 }));
    expect(paired.rounds.map((r) => r.status)).toEqual([RoundStatus.COMPLETED, RoundStatus.PAIRED]);
    expect(paired.rounds[1].matches.flatMap((m) => m.boards.map((x) => x.result))).toEqual(
      Array(4).fill(GameResult.NOT_PLAYED),
    );
    expect(paired.inferredStatus).toBe(TournamentStatus.IN_PROGRESS);
    expect(paired.tournament.rounds).toBe(3);
    expect(inferredKinds(paired)).toEqual(["OPEN_ROUND"]);

    b.match(2, 2, 4, 2, [15, 0]);
    const some = team(b.build({ roundsPaired: 2, roundsPlayed: 1 }));
    expect(some.rounds[1].status).toBe(RoundStatus.IN_PROGRESS);
    expect(some.inferredStatus).toBe(TournamentStatus.IN_PROGRESS);
  });

  it("a team bye (team card with a colour and opponent 0) seats the roster with the bye result (inferred)", () => {
    const b = new TeamBuilder([2, 2, 3], 1, 2);
    b.match(1, 1, 2, 1, [15, 15]).bye(1, 3, 2);
    const input = team(b.build());
    expect(input.rounds[0].matches[1]).toEqual({
      homeTeam: 3,
      awayTeam: null,
      boards: [
        { boardNumber: 1, whitePairingNumber: 5, blackPairingNumber: null, result: GameResult.BYE, whiteIsHome: true },
        { boardNumber: 2, whitePairingNumber: 6, blackPairingNumber: null, result: GameResult.BYE, whiteIsHome: true },
      ],
    });
    expect(input.rounds[0].status).toBe(RoundStatus.COMPLETED);
    expect(inferredKinds(input)).toEqual(["TEAM_BYE"]);
  });

  it("a team bye against a team named spielfrei (inferred); the dummy team is no team", () => {
    const b = new TeamBuilder([2, 2, 2, 0], 1, 2);
    b.teams[3].name = "spielfrei";
    b.match(1, 1, 2, 1, [15, 15]);
    b.teams[2].cards[0] = { colour: 1, opponent: 4, table: 2 };
    b.teams[3].cards[0] = { colour: 3, opponent: 3, table: 2 };
    const input = team(b.build());
    expect(input.teams.map((t) => t.name)).toEqual(["Crafted Team 1", "Crafted Team 2", "Crafted Team 3"]);
    expect(input.rounds[0].matches[1]).toMatchObject({ homeTeam: 3, awayTeam: null });
    expect(inferredKinds(input)).toEqual(["TEAM_BYE"]);
  });

  it("forfeited boards: the forfeit colours 2 / 4 (inferred)", () => {
    const b = four().match(1, 1, 2, 1, [15, 5], { forfeitBoards: [1, 2] }).match(1, 3, 4, 2, [5, 5], { forfeitBoards: [2] });
    b.entries[7].cards[0]!.result = 5; // both lose board 2 of 3-4: a double forfeit
    const input = team(b.build());
    expect(boards(input, 1)).toEqual([
      [1, 2, [[1, 3, 1, GameResult.BLACK_WIN_FORFEIT, false], [2, 2, 4, GameResult.BLACK_WIN_FORFEIT, true]]],
      [3, 4, [[1, 7, 5, GameResult.WHITE_WIN, false], [2, 6, 8, GameResult.DOUBLE_FORFEIT, true]]],
    ]);
    expect(inferredKinds(input)).toEqual(["FORFEIT_BOARD"]);
  });

  it("a team short of players: the board only one side staffs is won by forfeit (inferred)", () => {
    const b = four(1, [2, 1, 2, 2]);
    b.match(1, 1, 2, 1, [15]).match(1, 3, 4, 2, [15, 15]);
    // Board 2 of team 1: present, nobody against, won by forfeit.
    b.entries[1].cards[0] = { colour: 0, opponent: 0, result: 15, board: 1, lineup: 2 };
    const input = team(b.build());
    expect(boards(input, 1)[0]).toEqual([
      1,
      2,
      [[1, 3, 1, GameResult.BLACK_WIN, false], [2, 2, null, GameResult.WHITE_WIN_FORFEIT, true]],
    ]);
    expect(inferredKinds(input)).toEqual(["SHORT_TEAM"]);
    // A board of the away side alone: the present player is white, for the away team.
    const away = four(1, [1, 2, 2, 2]);
    away.match(1, 1, 2, 1, [15]).match(1, 3, 4, 2, [15, 15]);
    away.entries[2].cards[0] = { colour: 4, opponent: 0, result: 0, board: 1, lineup: 2 };
    expect(boards(team(away.build()), 1)[0][2]).toEqual([
      [1, 2, 1, GameResult.BLACK_WIN, false],
      [2, 3, null, GameResult.WHITE_WIN_FORFEIT, false],
    ]);
  });

  it("boards with results but no colours (as in the sample): colours from the file's rule (inferred)", () => {
    const b = four().match(1, 1, 2, 1, [15, 10]).match(1, 3, 4, 2, [5, 15]);
    for (const e of b.entries) if (e.team >= 3) Object.assign(e.cards[0]!, { colour: 0, opponent: 0 });
    const input = team(b.build());
    // Match 3-4 read by the rule match 1-2 shows (home black on board 1).
    expect(boards(input, 1)[1]).toEqual([3, 4, [[1, 7, 5, GameResult.WHITE_WIN, false], [2, 6, 8, GameResult.WHITE_WIN, true]]]);
    expect(inferredKinds(input)).toEqual(["BOARD_WITHOUT_COLOURS"]);
  });

  it("the colour rule: derived from the boards, the default when none shows one", () => {
    const white = four().match(1, 1, 2, 1, [15, 15], { homeWhiteOdd: true }).match(1, 3, 4, 2, [5, 5], { homeWhiteOdd: true });
    const input = team(white.build());
    expect(input.tournament.colorForHome).toBe("WHITE");
    expect(boards(input, 1)[0][2]).toEqual([
      [1, 1, 3, GameResult.WHITE_WIN, true],
      [2, 4, 2, GameResult.BLACK_WIN, false],
    ]);
    expect(deriveBoardColours([])).toBeNull();
    expect(deriveBoardColours([{ board: 1, homeWhite: true }])).toEqual({ colorForHome: "WHITE", allBoardsSameColor: false });
    expect(deriveBoardColours([{ board: 1, homeWhite: false }, { board: 2, homeWhite: false }])).toEqual({
      colorForHome: "BLACK",
      allBoardsSameColor: true,
    });
    expect(
      deriveBoardColours([
        { board: 1, homeWhite: true },
        { board: 3, homeWhite: false },
      ]),
    ).toBeNull();
  });

  it("the board count the header declares but no match uses is warned about", () => {
    const b = new TeamBuilder([3, 3], 1, 3);
    b.match(1, 1, 2, 1, [15, 15]);
    // Board 3: nobody on either side.
    for (const p of [3, 6]) b.entries[p - 1].cards[0] = { colour: 0, opponent: 0, result: 0, board: 1, lineup: 4 };
    const input = team(b.build());
    expect(input.warnings.map((w) => w.code)).toContain("BOARD_COUNT_MISMATCH");
  });
});

describe("parseSwt — team encodings of older SwissChess files (the WVMM files of 2024-2026)", () => {
  it("boards per team 0 in the header: read from the line-up places", () => {
    const b = four(1, [3, 2, 2, 2]).match(1, 1, 2, 1, [15, 5]).match(1, 3, 4, 2, [10, 10]);
    expect(decodeSwt(b.build({ boards: 0 })).boardsPerTeam).toBe(2);
    expect(team(b.build({ boards: 0 })).tournament.boardCount).toBe(2);
  });

  it("a board flagged 0x22 is a forfeit, not a game", () => {
    const b = four(1).match(1, 1, 2, 1, [15, 15]).match(1, 3, 4, 2, [15, 5]);
    // Board 1 of 1-2: home player 1 (black on odd boards) wins by forfeit.
    for (const p of [1, 3]) b.entries[p - 1].cards[0]!.noGameByte = 0x22;
    const board = team(b.build()).rounds[0].matches[0].boards[0];
    expect([board.boardNumber, board.whitePairingNumber, board.blackPairingNumber, board.result, board.whiteIsHome]).toEqual([
      1, 3, 1, GameResult.BLACK_WIN_FORFEIT, false,
    ]);
  });

  it("a forfeit whose absent side holds no result code", () => {
    const b = four(1).match(1, 1, 2, 1, [15, 15]).match(1, 3, 4, 2, [15, 5]);
    for (const p of [1, 3]) b.entries[p - 1].cards[0]!.noGameByte = 0x22;
    b.entries[2].cards[0]!.result = 0;
    const board = team(b.build()).rounds[0].matches[0].boards[0];
    expect([board.boardNumber, board.whitePairingNumber, board.blackPairingNumber, board.result, board.whiteIsHome]).toEqual([
      1, 3, 1, GameResult.BLACK_WIN_FORFEIT, false,
    ]);
  });

  it('a "spielfrei" team with "spielfrei" players: a team bye, the dummies are no players', () => {
    // Team 2 is the bye team (players 3, 4); team 4 meets it in round 1.
    const b = four(1).match(1, 1, 3, 1, [15, 5]);
    b.teams[1].name = "spielfrei";
    for (const p of [3, 4]) {
      b.entries[p - 1].name = "spielfrei";
      b.entries[p - 1].attributes = "     f";
      b.entries[p - 1].cards[0] = { colour: 0, opponent: 0, result: 5, board: 0, noGame: true, lineup: 0 };
    }
    b.teams[3].cards[0] = { colour: 1, opponent: 2, table: 2 };
    b.teams[1].cards[0] = { colour: 3, opponent: 4, table: 2 };
    // The bye team's opponent: its players hold colour 2, no opponent, code 13, no game.
    for (const p of [7, 8]) b.entries[p - 1].cards[0] = { colour: 2, opponent: 0, result: 13, board: 2, noGame: true, lineup: p - 6 };
    const input = team(b.build());
    expect(input.players).toHaveLength(6);
    expect(input.players.map((p) => p.pairingNumber)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(input.teams.map((t) => t.members)).toEqual([[1, 2], [3, 4], [5, 6]]);
    const [match, byeMatch] = input.rounds[0].matches;
    expect(match.boards.map((x) => [x.whitePairingNumber, x.blackPairingNumber])).toEqual([[3, 1], [2, 4]]);
    expect(byeMatch.awayTeam).toBeNull();
    expect(byeMatch.homeTeam).toBe(3);
    expect(byeMatch.boards.map((x) => x.whitePairingNumber)).toEqual([5, 6]);
  });

  it('a "spielfrei" player outside a "spielfrei" team is refused', () => {
    const b = four(1).match(1, 1, 2, 1, [15, 15]).match(1, 3, 4, 2, [15, 15]);
    b.entries[0].name = "spielfrei";
    refused(b.build(), "UNSUPPORTED_TEAM_ENCODING");
  });
});

describe("parseSwt — team file refusals", () => {
  const valid = () => four().match(1, 1, 2, 1, [15, 15]).match(1, 3, 4, 2, [15, 15]);

  it("team cards that do not name each other: TEAM_MISMATCH", () => {
    const b = valid();
    b.teams[1].cards[0] = { colour: 3, opponent: 3, table: 1 };
    refused(b.build(), "TEAM_MISMATCH");
    const table = valid();
    table.teams[1].cards[0]!.table = 5;
    refused(table.build(), "TEAM_MISMATCH");
    const colour = valid();
    colour.teams[1].cards[0]!.colour = 1;
    refused(colour.build(), "TEAM_MISMATCH");
    const unknown = valid();
    unknown.teams[0].cards[0]!.rawOpponent = 2000;
    refused(unknown.build(), "TEAM_MISMATCH");
  });

  it("records and rosters that disagree: TEAM_MISMATCH", () => {
    const count = valid();
    count.teams[1].playerCount = 3;
    expect(refused(count.build(), "TEAM_MISMATCH").message).toMatch(/declares 3 players/);
    const first = valid();
    first.teams[2].firstPlayer = 3;
    refused(first.build(), "TEAM_MISMATCH");
    const number = valid();
    number.teams[0].recordNumber = 7;
    refused(number.build(), "TEAM_MISMATCH");
    const place = valid();
    place.entries[1].position = 1;
    refused(place.build(), "TEAM_MISMATCH");
    const lineup = valid();
    lineup.entries[1].cards[0]!.lineup = 1;
    refused(lineup.build(), "TEAM_MISMATCH");
    const outside = valid();
    outside.entries[0].team = 9;
    refused(outside.build(), "TEAM_MISMATCH");
  });

  it("a board game outside its match: BOARD_OUTSIDE_MATCH", () => {
    // Team 1's board 1 player is paired against a player of team 3.
    const b = valid();
    b.entries[0].cards[0]!.opponent = 5;
    refused(b.build(), "BOARD_OUTSIDE_MATCH");
    // A reserve with a game.
    const reserve = four(1, [3, 2, 2, 2]).match(1, 1, 2, 1, [15, 15]).match(1, 3, 4, 2, [15, 15]);
    reserve.entries[2].cards[0] = { colour: 1, opponent: 4, result: 15, board: 1, lineup: 3 };
    refused(reserve.build(), "BOARD_OUTSIDE_MATCH");
  });

  it("an unknown encoding: UNSUPPORTED_TEAM_ENCODING, never a guess", () => {
    const colour = valid();
    colour.teams[0].cards[0]!.colour = 2;
    refused(colour.build(), "UNSUPPORTED_TEAM_ENCODING");
    const score = valid();
    score.teams[0].cards[0]!.result = 15;
    refused(score.build(), "UNSUPPORTED_TEAM_ENCODING");
    const half = valid();
    half.entries[0].cards[0]!.colour = 0;
    refused(half.build(), "UNSUPPORTED_TEAM_ENCODING");
    const noTeam = valid();
    noTeam.entries[0].team = 0;
    refused(noTeam.build(), "UNSUPPORTED_TEAM_ENCODING");
    // Boards per team 0 and no line-up place to derive them from.
    const noLineups = valid();
    for (const e of noLineups.entries) for (const c of e.cards) if (c) c.lineup = 0;
    refused(noLineups.build({ boards: 0 }), "UNSUPPORTED_TEAM_ENCODING");
    // A lone player who lost the board nobody else staffs.
    const lone = four(1, [2, 1, 2, 2]).match(1, 1, 2, 1, [15]).match(1, 3, 4, 2, [15, 15]);
    lone.entries[1].cards[0] = { colour: 0, opponent: 0, result: 5, board: 1, lineup: 2 };
    refused(lone.build(), "UNSUPPORTED_TEAM_ENCODING");
  });

  it("result codes outside the team scale and unmirrored results: RESULT_MISMATCH", () => {
    const scale = valid();
    scale.entries[0].cards[0]!.result = 3;
    refused(scale.build(), "RESULT_MISMATCH");
    const mirror = valid();
    mirror.entries[2].cards[0]!.result = 15;
    refused(mirror.build(), "RESULT_MISMATCH");
  });

  it("a paired round without any team card: EMPTY_ROUND", () => {
    const b = four(2).match(1, 1, 2, 1, [15, 15]).match(1, 3, 4, 2, [15, 15]);
    refused(b.build(), "EMPTY_ROUND");
  });

  it("decodes only within the buffer", () => {
    expect(() => decodeSwt(new Uint8Array(HEADER_SIZE))).toThrow(SwtParseError);
  });
});

describe("detectTeamScoring", () => {
  // 4 boards. R1: 1-2 2:2, 3-4 4:0. R2: 1-4 2:2, 2-3 2.5:1.5.
  // Totals (2-1-0 / 3-1-0 / board points): T1 2/2/4, T2 3/4/4.5, T3 2/3/5.5, T4 1/1/2.
  const pts: Record<string, GameResult[]> = {
    "2:2": [GameResult.WHITE_WIN, GameResult.WHITE_WIN, GameResult.BLACK_WIN, GameResult.BLACK_WIN],
    "4:0": [GameResult.WHITE_WIN, GameResult.WHITE_WIN, GameResult.WHITE_WIN, GameResult.WHITE_WIN],
    "2.5:1.5": [GameResult.WHITE_WIN, GameResult.WHITE_WIN, GameResult.DRAW, GameResult.BLACK_WIN],
  };
  const match = (home: number, away: number, score: string) => ({
    table: 1,
    home,
    away,
    boards: pts[score].map((result, k) => ({ board: k + 1, white: 0, black: 0, result, whiteIsHome: true })),
  });
  const rounds = (status: RoundStatus = RoundStatus.COMPLETED): SwtTeamRound[] => [
    { number: 1, status: RoundStatus.COMPLETED, matches: [match(1, 2, "2:2"), match(3, 4, "4:0")], absentTeams: [] },
    { number: 2, status, matches: [match(1, 4, "2:2"), match(2, 3, "2.5:1.5")], absentTeams: [] },
  ];
  /** A file whose teams 1-4 hold the given final ranks. */
  const file = (ranks: number[]) => ({ teams: ranks.map((rank, i) => ({ number: i + 1, name: `T${i + 1}`, rank })) }) as unknown as SwtFile;

  it("reads 2-1-0 match points when only they fit the ranks (T1 above T3 despite fewer board points)", () => {
    expect(detectTeamScoring(file([2, 1, 3, 4]), rounds())).toEqual({ scoring: "MATCH_POINTS_2_1_0", reason: "RANKS" });
  });

  it("reads board points when only they fit", () => {
    expect(detectTeamScoring(file([3, 2, 1, 4]), rounds())).toEqual({ scoring: "GAME_POINTS_1_HALF_0", reason: "RANKS" });
  });

  it("is unknown when several systems fit, none fits, the file is not ranked or a round is open", () => {
    expect(detectTeamScoring(file([3, 1, 2, 4]), rounds())).toEqual({ scoring: null, reason: "AMBIGUOUS" });
    expect(detectTeamScoring(file([4, 3, 2, 1]), rounds())).toEqual({ scoring: null, reason: "CONTRADICTED" });
    expect(detectTeamScoring(file([0, 0, 0, 0]), rounds())).toEqual({ scoring: null, reason: "NOT_RANKED" });
    expect(detectTeamScoring(file([2, 1, 3, 4]), rounds(RoundStatus.IN_PROGRESS))).toEqual({ scoring: null, reason: "IN_PROGRESS" });
  });

  it("reads the stored ranks of a file: one round ranks every system alike, so the scoring stays assumed", () => {
    const b = four(1, [2, 3, 2, 2]).match(1, 1, 2, 1, [15, 10]).match(1, 3, 4, 2, [5, 15]);
    // 1-2: 1.5-0.5, 3-4: 1-1 → ranks 1, 3, 4, 2 fit 2-1-0, 3-1-0 and board points.
    [1, 4, 2, 3].forEach((rank, i) => (b.teams[i].rank = rank));
    const input = team(b.build({ title: "Crafted team", startDate: "19.09.2026" }));
    expect(input.tournament.pairingsAccordingTo).toBe("MATCH_POINTS_2_1_0");
    expect(input.warnings.find((w) => w.code === "TEAM_SCORING_DEFAULTS")?.context).toMatchObject({
      scoringFromFile: false,
      scoringDetection: "AMBIGUOUS",
    });
  });
});
