import { describe, it, expect } from "vitest";
import { createTranslator } from "use-intl/core";
import en from "../../../../../messages/en.json";
import { GameResult, RoundStatus } from "@/generated/prisma/client";
import { deriveBoardColours, homeIsWhiteOn, parseSwt, type SwtParseErrorCode } from "..";
import { boardsFromLineups, HEADER_SIZE, OFF, type SwtEntry, type SwtFile } from "../decode";
import { detectTeamScoring } from "../team-transform";
import type { SwtTeamRound } from "../rounds";
import { SWT_EXPLAIN_NAMESPACE, explainSwtParseError, renderSwtExplanation, renderWhere, type ExplainTranslate } from "../explain";
import { TeamBuilder, craft, putU16, type EntrySpec } from "./craft";

/**
 * The arbiter imports a SwissChess team file, and reads why a file was
 * refused. Board colours follow the DSB rule of the real sample (home has
 * black on odd boards); results on the team scale 15 / 10 / 5 / 0.
 */

function team(bytes: Uint8Array, opts: Parameters<typeof parseSwt>[1] = {}) {
  const r = parseSwt(bytes, opts);
  if (!r.ok) throw new Error(`refused: ${r.error.code} ${r.error.message}`);
  if (r.kind !== "team") throw new Error("individual");
  return r.input;
}

function refusal(bytes: Uint8Array, opts: Parameters<typeof parseSwt>[1] = {}): SwtParseErrorCode {
  const r = parseSwt(bytes, opts);
  if (r.ok) throw new Error("accepted");
  return r.error.code;
}

// ─────────────────────────────────────────────────────────── board colour rules

describe("homeIsWhiteOn — the four board-colour rules", () => {
  it.each([
    ["WHITE", false, 1, true],
    ["WHITE", false, 2, false],
    ["BLACK", false, 1, false],
    ["BLACK", false, 2, true],
    ["WHITE", true, 1, true],
    ["WHITE", true, 2, true],
    ["BLACK", true, 1, false],
    ["BLACK", true, 4, false],
  ] as const)("home %s, all boards same %s, board %i → home white %s", (colorForHome, allBoardsSameColor, board, white) => {
    expect(homeIsWhiteOn({ colorForHome, allBoardsSameColor }, board)).toBe(white);
  });
});

describe("deriveBoardColours", () => {
  it("no board observed: no rule (the importer warns and uses the default)", () => {
    expect(deriveBoardColours([])).toBeNull();
  });

  it("the DSB rule (home black on 1, white on 2) is read as home BLACK alternating", () => {
    expect(deriveBoardColours([{ board: 1, homeWhite: false }, { board: 2, homeWhite: true }])).toEqual({ colorForHome: "BLACK", allBoardsSameColor: false });
  });

  it("only odd boards seen, home white: the alternating rule wins over 'all boards'", () => {
    expect(deriveBoardColours([{ board: 1, homeWhite: true }, { board: 3, homeWhite: true }])).toEqual({ colorForHome: "WHITE", allBoardsSameColor: false });
  });

  it("home white on boards 1 and 2: all boards the same colour", () => {
    expect(deriveBoardColours([{ board: 1, homeWhite: true }, { board: 2, homeWhite: true }])).toEqual({ colorForHome: "WHITE", allBoardsSameColor: true });
  });

  it("home black on boards 1 and 2: all boards black", () => {
    expect(deriveBoardColours([{ board: 1, homeWhite: false }, { board: 2, homeWhite: false }])).toEqual({ colorForHome: "BLACK", allBoardsSameColor: true });
  });

  it("board 1 seen both ways: no rule fits", () => {
    expect(deriveBoardColours([{ board: 1, homeWhite: true }, { board: 1, homeWhite: false }])).toBeNull();
  });
});

describe("boardsFromLineups — boards per team when the header holds 0", () => {
  const entry = (lineups: number[], colour = 1): SwtEntry =>
    ({ cards: lineups.map((lineup) => ({ colour, opponent: 1, result: 0, board: 1, noGame: false, lineup })) }) as unknown as SwtEntry;

  it("places 1-4 played every round: 4 boards", () => {
    expect(boardsFromLineups([entry([1, 1]), entry([2, 2]), entry([3, 3]), entry([4, 4])])).toBe(4);
  });

  it("a reserve seated once on place 5 does not make a fifth board", () => {
    expect(boardsFromLineups([entry([1, 1, 1, 1]), entry([2, 2, 2, 2]), entry([5])])).toBe(2);
  });

  it("place 2 played in half of the rounds of place 1 still counts", () => {
    expect(boardsFromLineups([entry([1, 1, 1, 1]), entry([2, 2])])).toBe(2);
  });

  it("cards without a colour (reserves) are not counted", () => {
    expect(boardsFromLineups([entry([1, 1]), entry([2, 2], 0)])).toBe(1);
  });

  it("no line-up place at all: 0 (the file is refused later)", () => {
    expect(boardsFromLineups([entry([0, 0])])).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────── scoring detection

describe("detectTeamScoring — corner cases", () => {
  const board = (result: GameResult, whiteIsHome = true) => ({ board: 1, white: 0, black: 0, result, whiteIsHome });
  const file = (ranks: number[], names?: string[]) =>
    ({ teams: ranks.map((rank, i) => ({ number: i + 1, name: names?.[i] ?? `T${i + 1}`, rank })) }) as unknown as SwtFile;
  const round = (matches: SwtTeamRound["matches"], status: RoundStatus = RoundStatus.COMPLETED): SwtTeamRound => ({ number: 1, status, matches, absentTeams: [] });

  it("a single team: NOT_RANKED (nothing to compare)", () => {
    expect(detectTeamScoring(file([1]), [round([])])).toEqual({ scoring: null, reason: "NOT_RANKED" });
  });

  it("one team without a stored rank: NOT_RANKED", () => {
    expect(detectTeamScoring(file([1, 0]), [round([])])).toEqual({ scoring: null, reason: "NOT_RANKED" });
  });

  it("a completed round with a board that has no result: treated as in progress", () => {
    const m = { table: 1, home: 1, away: 2, boards: [board(GameResult.NOT_PLAYED)] };
    expect(detectTeamScoring(file([1, 2]), [round([m])])).toEqual({ scoring: null, reason: "IN_PROGRESS" });
  });

  it("a team with a bye is left out of the comparison (its bye value is not in the file)", () => {
    const rounds = [round([{ table: 1, home: 1, away: 2, boards: [board(GameResult.WHITE_WIN)] }, { table: 2, home: 3, away: null, boards: [] }])];
    // T3 (bye) ranked first: ignored; T1 above T2 fits every system → ambiguous, not contradicted
    expect(detectTeamScoring(file([2, 3, 1]), rounds).reason).toBe("AMBIGUOUS");
  });

  it("the spielfrei team is not a team of the ranking", () => {
    const rounds = [round([{ table: 1, home: 1, away: 2, boards: [board(GameResult.WHITE_WIN)] }])];
    expect(detectTeamScoring(file([1, 2, 0], ["A", "B", "spielfrei"]), rounds).reason).toBe("AMBIGUOUS");
  });
});

// ─────────────────────────────────────────────────────────── team files end to end

describe("SWT team files — arbiter cases", () => {
  it("board results 15 / 10 / 5 from the home player's side, colours by the DSB rule", () => {
    const b = new TeamBuilder([2, 2], 1, 2).match(1, 1, 2, 1, [15, 5]);
    const input = team(b.build({ title: "Liga" }));
    const m = input.rounds[0]!.matches[0]!;
    // board 1: home black → white is the away player 3, home (1) won → BLACK_WIN
    // board 2: home white → white is the home player 2, home lost → BLACK_WIN
    expect(m.boards.map((x) => [x.boardNumber, x.whitePairingNumber, x.blackPairingNumber, x.result, x.whiteIsHome])).toEqual([
      [1, 3, 1, GameResult.BLACK_WIN, false],
      [2, 2, 4, GameResult.BLACK_WIN, true],
    ]);
    expect(input.tournament.colorForHome).toBe("BLACK");
  });

  it("both boards drawn: two DRAWs and the round COMPLETED", () => {
    const input = team(new TeamBuilder([2, 2], 1, 2).match(1, 1, 2, 1, [10, 10]).build({ title: "Liga" }));
    expect(input.rounds[0]!.matches[0]!.boards.map((x) => x.result)).toEqual([GameResult.DRAW, GameResult.DRAW]);
    expect(input.rounds[0]!.status).toBe(RoundStatus.COMPLETED);
  });

  it("three teams: the third has a bye; its first two members are seated with the bye result", () => {
    const b = new TeamBuilder([2, 2, 3], 1, 2).match(1, 1, 2, 1, [15, 15]).bye(1, 3, 2);
    const input = team(b.build({ title: "Liga" }));
    const byeMatch = input.rounds[0]!.matches.find((m) => m.awayTeam === null)!;
    expect(byeMatch.homeTeam).toBe(3);
    expect(byeMatch.boards.map((x) => [x.boardNumber, x.whitePairingNumber, x.blackPairingNumber])).toEqual([
      [1, 5, null],
      [2, 6, null],
    ]);
    const defaults = input.warnings.find((w) => w.code === "TEAM_SCORING_DEFAULTS")!;
    expect(defaults.message).toMatch(/team bye counts/);
  });

  it("team sizes 2, 3 and 4 (uneven rosters) keep every member, in roster order", () => {
    const b = new TeamBuilder([2, 3, 4], 1, 2).match(1, 2, 3, 1, [15, 5]).bye(1, 1, 2);
    const input = team(b.build({ title: "Liga" }));
    expect(input.teams.map((t) => t.members)).toEqual([[1, 2], [3, 4, 5], [6, 7, 8, 9]]);
  });

  it("an absent team (no team card) has no match in that round", () => {
    const b = new TeamBuilder([2, 2, 2], 1, 2).match(1, 1, 2, 1, [15, 15]);
    const input = team(b.build({ title: "Liga" }));
    expect(input.rounds[0]!.matches.map((m) => [m.homeTeam, m.awayTeam])).toEqual([[1, 2]]);
  });

  it("a board whose two results do not mirror (both 15) is refused", () => {
    const b = new TeamBuilder([2, 2], 1, 2).match(1, 1, 2, 1, [15, 15]);
    b.entries[2]!.cards[0]!.result = 15; // the away player of board 1 also claims the win
    expect(refusal(b.build())).toBe("RESULT_MISMATCH");
  });

  it("a player result on the individual scale (3) in a team file is refused", () => {
    const b = new TeamBuilder([2, 2], 1, 2).match(1, 1, 2, 1, [15, 15]);
    b.entries[0]!.cards[0]!.result = 3;
    expect(refusal(b.build())).toBe("RESULT_MISMATCH");
  });

  it("a match result on the team card is an encoding the importer does not guess", () => {
    const b = new TeamBuilder([2, 2], 1, 2).match(1, 1, 2, 1, [15, 15]);
    b.teams[0]!.cards[0]!.result = 2;
    expect(refusal(b.build())).toBe("UNSUPPORTED_TEAM_ENCODING");
  });

  it("team colour 2 is refused (known: 1 home, 3 away)", () => {
    const b = new TeamBuilder([2, 2], 1, 2).match(1, 1, 2, 1, [15, 15]);
    b.teams[0]!.cards[0]!.colour = 2;
    expect(refusal(b.build())).toBe("UNSUPPORTED_TEAM_ENCODING");
  });

  it("a team paired against itself is refused", () => {
    const b = new TeamBuilder([2, 2], 1, 2).match(1, 1, 2, 1, [15, 15]);
    b.teams[0]!.cards[0]!.opponent = 1;
    expect(refusal(b.build())).toBe("TEAM_MISMATCH");
  });

  it("an opponent with no team colour but an opponent field is refused", () => {
    const b = new TeamBuilder([2, 2, 2], 1, 2).match(1, 1, 2, 1, [15, 15]);
    b.teams[2]!.cards[0] = { colour: 0, opponent: 1, table: 2 };
    expect(refusal(b.build())).toBe("TEAM_MISMATCH");
  });

  it("two players of one team on line-up place 1 are refused", () => {
    const b = new TeamBuilder([2, 2], 1, 2).match(1, 1, 2, 1, [15, 15]);
    b.entries[1]!.cards[0]!.lineup = 1;
    expect(refusal(b.build())).toBe("TEAM_MISMATCH");
  });

  it("100 boards per team is above the schema's limit of 99: refused", () => {
    const b = new TeamBuilder([2, 2], 1, 2).match(1, 1, 2, 1, [15, 15]);
    expect(refusal(b.build({ boards: 100 }))).toBe("UNSUPPORTED_TEAM_ENCODING");
  });

  it("an individual type override on a team file is refused", () => {
    const b = new TeamBuilder([2, 2], 1, 2).match(1, 1, 2, 1, [15, 15]);
    expect(refusal(b.build(), { typeOverride: "SWISS" })).toBe("TYPE_OVERRIDE_MISMATCH");
  });

  it("the RR_TEAM override keeps every board and team", () => {
    const b = new TeamBuilder([2, 2], 1, 2).match(1, 1, 2, 1, [15, 5]);
    const input = team(b.build({ title: "Liga" }), { typeOverride: "RR_TEAM" });
    expect(input.tournament.type).toBe("RR_TEAM");
    expect(input.rounds[0]!.matches[0]!.boards).toHaveLength(2);
  });

  it("a team without a name is imported as 'Team <n>'", () => {
    const b = new TeamBuilder([2, 2], 1, 2).match(1, 1, 2, 1, [15, 15]);
    b.teams[1]!.name = "";
    expect(team(b.build({ title: "Liga" })).teams.map((t) => t.name)).toEqual(["Crafted Team 1", "Team 2"]);
  });

  it("a withdrawn member of a bye team is not seated on the bye's boards", () => {
    const b = new TeamBuilder([2, 2, 3], 1, 2).match(1, 1, 2, 1, [15, 15]).bye(1, 3, 2);
    b.entries[4]!.attributes = "* X   M"; // player 5, first of team 3
    const input = team(b.build({ title: "Liga" }));
    const byeMatch = input.rounds[0]!.matches.find((m) => m.awayTeam === null)!;
    expect(byeMatch.boards.map((x) => x.whitePairingNumber)).not.toContain(5);
  });
});

// ─────────────────────────────────────────────────────────── explanations of refusals

function translator(): ExplainTranslate {
  const t = createTranslator({ locale: "en", messages: en, namespace: SWT_EXPLAIN_NAMESPACE as never });
  return (key, params) => (t as unknown as (k: string, p?: Record<string, string | number>) => string)(key, params);
}

function explained(bytes: Uint8Array, opts: Parameters<typeof parseSwt>[1] = {}) {
  const r = parseSwt(bytes, opts);
  if (r.ok) throw new Error("accepted");
  const x = explainSwtParseError(r.error.toJSON());
  return { x, out: renderSwtExplanation(x, translator()) };
}

describe("explainSwtParseError — what the arbiter reads", () => {
  it("TOO_SHORT: the file as a whole (no where), the size found and the size expected", () => {
    const { x, out } = explained(new Uint8Array(100));
    expect(x.where).toBeNull();
    expect(x.params).toMatchObject({ found: 100, expected: HEADER_SIZE });
    expect(out.reason).toContain("100");
    expect(out.where).toBeUndefined();
  });

  it("BAD_COLOUR names the round, the player and the colour found", () => {
    const es: EntrySpec[] = [
      { name: "Kaya,Ali", attributes: "M", cards: [{ colour: 7, opponent: 2, result: 3, board: 4 }] },
      { name: "Lund,Bo", attributes: "M", cards: [{ colour: 3, opponent: 1, result: 1, board: 4 }] },
    ];
    const { x, out } = explained(craft(es, 1));
    expect(x.code).toBe("BAD_COLOUR");
    expect(x.where).toEqual({ round: 1, board: 4, players: ["Kaya,Ali (#1)"], teams: [] });
    expect(x.params.found).toBe(7);
    expect(out.where).toBe("Round 1 · board 4 · players: Kaya,Ali (#1)");
  });

  it("UNKNOWN_OPPONENT says which number was found and how many entries the file has", () => {
    const es: EntrySpec[] = [
      { name: "Kaya,Ali", attributes: "M", cards: [{ colour: 1, opponent: 9, result: 3, board: 1 }] },
      { name: "Lund,Bo", attributes: "M", cards: [null] },
    ];
    const { x } = explained(craft(es, 1));
    expect(x.params).toMatchObject({ found: 9, expected: 2, a: "Kaya,Ali (#1)", b: "?" });
  });

  it("EMPTY_ROUND names the round but no player", () => {
    const es: EntrySpec[] = [
      { name: "Kaya,Ali", attributes: "M", cards: [{ colour: 1, opponent: 2, result: 3, board: 1 }, null] },
      { name: "Lund,Bo", attributes: "M", cards: [{ colour: 3, opponent: 1, result: 1, board: 1 }, null] },
    ];
    const { x, out } = explained(craft(es, 2));
    expect(x.where).toEqual({ round: 2, players: [], teams: [] });
    expect(out.where).toBe("Round 2");
  });

  it("a player without a name is shown by number only", () => {
    const x = explainSwtParseError({ code: "SAME_COLOUR", message: "", round: 1, context: { entries: [{ number: 3, name: "" }, { number: 4, name: "Lund,Bo" }] } });
    expect(x.params).toMatchObject({ a: "#3", b: "Lund,Bo (#4)" });
  });

  it("teams are named with their numbers, joined in the team parameter", () => {
    const x = explainSwtParseError({ code: "TEAM_MISMATCH", message: "", context: { teams: [{ number: 1, name: "SK Alpha" }, { number: 2, name: "" }] } });
    expect(x.params.team).toBe("SK Alpha (#1), #2");
    expect(x.where).toEqual({ players: [], teams: ["SK Alpha (#1)", "#2"] });
  });

  it("a found value of 0 stays 0, it is not replaced by '?'", () => {
    const x = explainSwtParseError({ code: "UNSUPPORTED_TEAM_ENCODING", message: "", context: { found: 0, expected: "1-99" } });
    expect(x.params).toMatchObject({ found: 0, expected: "1-99" });
  });

  it("the explanation keys follow the code and its group", () => {
    const x = explainSwtParseError({ code: "TOO_MANY_ROUNDS", message: "" });
    expect([x.group, x.reasonKey, x.expectedKey, x.whatToDoKey]).toEqual(["limits", "reason.TOO_MANY_ROUNDS", "expected.limits", "whatToDo.limits"]);
  });

  it("TYPE_OVERRIDE_MISMATCH of a team file explains without a place in the file", () => {
    const b = new TeamBuilder([2, 2], 1, 2).match(1, 1, 2, 1, [15, 15]);
    const { x, out } = explained(b.build(), { typeOverride: "ROUND_ROBIN" });
    expect(x.code).toBe("TYPE_OVERRIDE_MISMATCH");
    expect(x.where).toBeNull();
    expect(out.reason.length).toBeGreaterThan(10);
  });
});

describe("renderWhere", () => {
  const t: ExplainTranslate = (key, p) => `${key}:${JSON.stringify(p)}`;

  it("null → undefined", () => {
    expect(renderWhere(null, t)).toBeUndefined();
  });

  it("an empty place (no round, board, teams, players) → undefined", () => {
    expect(renderWhere({ players: [], teams: [] }, t)).toBeUndefined();
  });

  it("round, board, teams, players in that order, joined by ' · '", () => {
    const out = renderWhere({ round: 3, board: 2, players: ["A (#1)", "B (#2)"], teams: ["T (#1)"] }, t)!;
    expect(out.split(" · ").map((s) => s.split(":")[0])).toEqual(["where.round", "where.board", "where.teams", "where.players"]);
    expect(out).toContain('"players":"A (#1), B (#2)"');
  });

  it("round 0 is still a round (only undefined is left out)", () => {
    expect(renderWhere({ round: 0, players: [], teams: [] }, t)).toBe('where.round:{"round":0}');
  });
});

describe("SWT header counts read little-endian", () => {
  it("rounds 258 (0x0102) are read as 258, refused over the limit, never as 2 or 513", () => {
    const buf = new Uint8Array(HEADER_SIZE);
    putU16(buf, OFF.rounds, 258);
    putU16(buf, OFF.entries, 2);
    expect(buf[OFF.rounds]).toBe(0x02);
    expect(buf[OFF.rounds + 1]).toBe(0x01);
    expect(refusal(buf)).toBe("TOO_MANY_ROUNDS");
  });
});
