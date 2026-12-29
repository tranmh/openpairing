import { describe, it, expect } from "vitest";
import { GameResult, RoundStatus, TournamentStatus } from "@/generated/prisma/client";
import { MAX_PLAYERS, MAX_ROUNDS } from "@/lib/trf/validation";
import { HEADER_SIZE, OFF, decodeSwt, parseBirth, parseSwissChessTimeControl, parseSwt, type SwtParseErrorCode } from "..";
import { craft, putU16, type CardSpec, type EntrySpec, type HeaderSpec } from "./craft";

/**
 * The arbiter imports a SwissChess `.SWT` file (individual Swiss / round
 * robin). Crafted buffers only (layout of `../decode.ts`): card colour 1 / 3
 * white / black, 2 / 4 white / black of a forfeit; result 3 win, 2 draw,
 * 1 loss, 0 none; the bye is a game against the entry "spielfrei".
 */

function blank(n: number, rounds: number, extra: Partial<EntrySpec> = {}): EntrySpec[] {
  return Array.from({ length: n }, (_, i) => ({
    name: `Arb${i + 1},Player`,
    attributes: i % 2 ? "W" : "M",
    cards: Array.from({ length: rounds }, () => null as CardSpec | null),
    ...extra,
  }));
}

function game(es: EntrySpec[], r: number, w: number, b: number, board: number, wRes: number, bRes: number, opts: { wColour?: number; bColour?: number; noGame?: boolean } = {}) {
  es[w - 1]!.cards[r - 1] = { colour: opts.wColour ?? 1, opponent: b, result: wRes, board, noGame: opts.noGame };
  es[b - 1]!.cards[r - 1] = { colour: opts.bColour ?? 3, opponent: w, result: bRes, board, noGame: opts.noGame };
}

function dummy(rounds: number): EntrySpec {
  return { name: "spielfrei", attributes: "     f", cards: Array.from({ length: rounds }, () => null) };
}

function byeCard(es: EntrySpec[], r: number, p: number, d: number, result: number, board: number) {
  es[p - 1]!.cards[r - 1] = { colour: 1, opponent: d, result, board, noGame: true };
  es[d - 1]!.cards[r - 1] = { colour: 3, opponent: p, result: result === 0 ? 0 : 4 - result, board, noGame: true };
}

function ok(bytes: Uint8Array, opts: Parameters<typeof parseSwt>[1] = {}) {
  const r = parseSwt(bytes, opts);
  if (!r.ok) throw new Error(`refused: ${r.error.code} ${r.error.message}`);
  if (r.kind !== "individual") throw new Error("team");
  return r.input;
}

function refusal(bytes: Uint8Array): { code: SwtParseErrorCode; round?: number } {
  const r = parseSwt(bytes);
  if (r.ok) throw new Error("accepted");
  return { code: r.error.code, round: r.error.round };
}

/** Two players, one round, one game with the given cards. */
function oneGame(w: number, b: number, opts: { wColour?: number; bColour?: number; noGame?: boolean } = {}) {
  const es = blank(2, 1);
  game(es, 1, 1, 2, 1, w, b, opts);
  return craft(es, 1);
}

// ─────────────────────────────────────────────────────────── result bytes

describe("SWT — the result bytes of one game", () => {
  it.each([
    [3, 1, GameResult.WHITE_WIN],
    [1, 3, GameResult.BLACK_WIN],
    [2, 2, GameResult.DRAW],
    [0, 0, GameResult.NOT_PLAYED],
    [1, 1, GameResult.DOUBLE_FORFEIT],
  ])("played colours, %i / %i → %s", (w, b, expected) => {
    expect(ok(oneGame(w, b)).rounds[0]!.pairings[0]!.result).toBe(expected);
  });

  it.each([
    [3, 1, GameResult.WHITE_WIN_FORFEIT],
    [1, 3, GameResult.BLACK_WIN_FORFEIT],
    [2, 2, GameResult.DRAW_FORFEIT],
    [1, 1, GameResult.DOUBLE_FORFEIT],
    [3, 0, GameResult.WHITE_WIN_FORFEIT],
    [0, 3, GameResult.BLACK_WIN_FORFEIT],
    [0, 0, GameResult.NOT_PLAYED],
  ])("forfeit colours 2 / 4, %i / %i → %s", (w, b, expected) => {
    expect(ok(oneGame(w, b, { wColour: 2, bColour: 4, noGame: true })).rounds[0]!.pairings[0]!.result).toBe(expected);
  });

  it.each([
    [2, 4, "forfeit colour on white only"],
    [1, 4, "forfeit colour on black only"],
  ])("the forfeit is read from either card (colours %i / %i: %s)", (wColour, bColour) => {
    expect(ok(oneGame(3, 1, { wColour, bColour })).rounds[0]!.pairings[0]!.result).toBe(GameResult.WHITE_WIN_FORFEIT);
  });

  it.each([
    [3, 3],
    [1, 2],
    [2, 1],
    [3, 2],
    [2, 0],
    [0, 1],
    [3, 0],
    [0, 3],
    [1, 0],
  ])("unmirrored results on a played game %i / %i are refused (RESULT_MISMATCH)", (w, b) => {
    expect(refusal(oneGame(w, b))).toEqual({ code: "RESULT_MISMATCH", round: 1 });
  });

  it.each([[4, 0], [0, 4], [9, 9], [255, 1]])("result byte outside 0-3 (%i / %i) is refused", (w, b) => {
    expect(refusal(oneGame(w, b)).code).toBe("RESULT_MISMATCH");
  });

  it("a forfeit where the present player lost (1 / 0) is a contradiction: refused", () => {
    expect(refusal(oneGame(1, 0, { wColour: 2, bColour: 4, noGame: true })).code).toBe("RESULT_MISMATCH");
  });
});

describe("SWT — colours and opponents of a card", () => {
  it.each([5, 6, 200])("colour code %i is refused (BAD_COLOUR)", (colour) => {
    expect(refusal(oneGame(3, 1, { wColour: colour }))).toEqual({ code: "BAD_COLOUR", round: 1 });
  });

  it.each([
    [1, 1],
    [3, 3],
    [2, 1],
    [4, 3],
  ])("both cards white or both black (%i / %i): SAME_COLOUR", (wColour, bColour) => {
    expect(refusal(oneGame(3, 1, { wColour, bColour })).code).toBe("SAME_COLOUR");
  });

  it("opponent 0 with a colour is refused (UNKNOWN_OPPONENT)", () => {
    const es = blank(2, 1);
    es[0]!.cards[0] = { colour: 1, opponent: 0, result: 3, board: 1 };
    expect(refusal(craft(es, 1)).code).toBe("UNKNOWN_OPPONENT");
  });

  it("opponent one past the last entry is refused; the last entry itself is fine", () => {
    const es = blank(3, 1);
    game(es, 1, 1, 3, 1, 3, 1);
    expect(ok(craft(es, 1)).rounds[0]!.pairings).toHaveLength(1);
    const bad = blank(3, 1);
    bad[0]!.cards[0] = { colour: 1, opponent: 4, result: 3, board: 1 };
    expect(refusal(craft(bad, 1)).code).toBe("UNKNOWN_OPPONENT");
  });

  it("a player paired against himself is refused (OPPONENT_MISMATCH)", () => {
    const es = blank(2, 1);
    es[0]!.cards[0] = { colour: 1, opponent: 1, result: 3, board: 1 };
    expect(refusal(craft(es, 1)).code).toBe("OPPONENT_MISMATCH");
  });

  it("the opponent has no card in the round: OPPONENT_MISMATCH", () => {
    const es = blank(2, 1);
    es[0]!.cards[0] = { colour: 1, opponent: 2, result: 3, board: 1 };
    expect(refusal(craft(es, 1)).code).toBe("OPPONENT_MISMATCH");
  });

  it("the two cards of a game name different boards: BOARD_MISMATCH", () => {
    const es = blank(2, 1);
    es[0]!.cards[0] = { colour: 1, opponent: 2, result: 3, board: 1 };
    es[1]!.cards[0] = { colour: 3, opponent: 1, result: 1, board: 2 };
    expect(refusal(craft(es, 1)).code).toBe("BOARD_MISMATCH");
  });

  it("a paired round in which nobody has a card: EMPTY_ROUND with its number", () => {
    const es = blank(2, 2);
    game(es, 1, 1, 2, 1, 3, 1);
    expect(refusal(craft(es, 2))).toEqual({ code: "EMPTY_ROUND", round: 2 });
  });

  it("cards of rounds not yet paired are not read, even when they hold garbage", () => {
    const es = blank(2, 3);
    game(es, 1, 1, 2, 1, 3, 1);
    es[0]!.cards[2] = { colour: 9, opponent: 77, result: 9, board: 3 };
    const input = ok(craft(es, 3, { roundsPaired: 1, roundsPlayed: 1 }));
    expect(input.rounds.map((r) => r.roundNumber)).toEqual([1]);
    expect(input.tournament.rounds).toBe(3);
    expect(input.inferredStatus).toBe(TournamentStatus.IN_PROGRESS);
  });
});

// ─────────────────────────────────────────────────────────── byes, absent, withdrawn

describe("SWT — byes, absent and withdrawn players", () => {
  it.each([
    [3, GameResult.BYE],
    [2, GameResult.HALF_POINT_BYE],
    [1, GameResult.ZERO_POINT_BYE],
    [0, GameResult.BYE],
  ])("a bye with result byte %i → %s", (res, expected) => {
    const es = [...blank(3, 1), dummy(1)];
    game(es, 1, 1, 2, 1, 3, 1);
    byeCard(es, 1, 3, 4, res, 2);
    const p = ok(craft(es, 1)).rounds[0]!.pairings;
    expect(p[1]).toEqual({ boardNumber: 2, whitePairingNumber: 3, blackPairingNumber: null, result: expected, isManual: false });
  });

  it("the dummy in the middle of the list: the players after it move up one pairing number", () => {
    const es = [blank(1, 1)[0]!, dummy(1), ...blank(2, 1).map((e, i) => ({ ...e, name: `Late${i},X` }))];
    // entries: 1 player, 2 dummy, 3 Late0, 4 Late1
    game(es, 1, 3, 4, 1, 2, 2);
    byeCard(es, 1, 1, 2, 3, 2);
    const input = ok(craft(es, 1));
    expect(input.players.map((p) => [p.pairingNumber, p.name])).toEqual([
      [1, "Arb1,Player"],
      [2, "Late0,X"],
      [3, "Late1,X"],
    ]);
    expect(input.rounds[0]!.pairings.map((p) => [p.whitePairingNumber, p.blackPairingNumber])).toEqual([
      [2, 3],
      [1, null],
    ]);
  });

  it("two byes in one round are listed after the games, by pairing number", () => {
    const es = [...blank(4, 1), dummy(1)];
    game(es, 1, 1, 2, 1, 3, 1);
    // the dummy can face only one card per round: the second bye of a round is a half-point bye card against it
    es[3]!.cards[0] = { colour: 1, opponent: 5, result: 2, board: 3, noGame: true };
    byeCard(es, 1, 3, 5, 3, 2);
    const p = ok(craft(es, 1)).rounds[0]!.pairings;
    expect(p.map((x) => [x.boardNumber, x.whitePairingNumber, x.result])).toEqual([
      [1, 1, GameResult.WHITE_WIN],
      [2, 3, GameResult.BYE],
      [3, 4, GameResult.HALF_POINT_BYE],
    ]);
  });

  it("a player without a card (withdrawn after round 1) gets no row and the round is still complete", () => {
    const es = blank(3, 2);
    game(es, 1, 1, 2, 1, 3, 1);
    es[2]!.cards[0] = null;
    game(es, 2, 2, 1, 1, 2, 2);
    const input = ok(craft(es, 2));
    expect(input.rounds.map((r) => r.status)).toEqual([RoundStatus.COMPLETED, RoundStatus.COMPLETED]);
    expect(input.rounds.flatMap((r) => r.pairings).some((p) => p.whitePairingNumber === 3 || p.blackPairingNumber === 3)).toBe(false);
  });

  it.each([
    ["* X   M", true, "M"],
    ["* X   W", true, "F"],
    ["*", true, undefined],
    ["  X", true, undefined],
    ["W", false, "F"],
    ["M", false, "M"],
    ["", false, undefined],
  ])("attribute text %j → withdrawn %s, sex %s", (attributes, withdrawn, sex) => {
    const es = blank(2, 1, { attributes });
    game(es, 1, 1, 2, 1, 3, 1);
    const p = ok(craft(es, 1)).players[0]!;
    expect(p.active === false).toBe(withdrawn);
    expect(p.sex).toBe(sex);
  });

  it("every player withdrawn: imported, all inactive, one warning naming all pairing numbers", () => {
    const es = blank(3, 1, { attributes: "* X   M" });
    game(es, 1, 1, 2, 1, 3, 1);
    es[2]!.cards[0] = null;
    const input = ok(craft(es, 1));
    expect(input.players.every((p) => p.active === false)).toBe(true);
    expect(input.warnings.filter((w) => w.code === "WITHDRAWN_PLAYERS")).toEqual([
      expect.objectContaining({ context: { count: 3, pairingNumbers: [1, 2, 3] } }),
    ]);
  });

  it("a file of the dummy only is NO_PLAYERS", () => {
    expect(refusal(craft([dummy(1)], 1, { roundsPaired: 0, roundsPlayed: 0 })).code).toBe("NO_PLAYERS");
  });
});

// ─────────────────────────────────────────────────────────── round and tournament status

describe("SWT — round status and tournament status", () => {
  function fourPlayers(r1: [number, number], r2: [number, number]) {
    const es = blank(4, 1);
    game(es, 1, 1, 2, 1, ...r1);
    game(es, 1, 3, 4, 2, ...r2);
    return ok(craft(es, 1));
  }

  it("no result yet on either board: the round PAIRED, nothing played → the tournament SETUP", () => {
    const input = fourPlayers([0, 0], [0, 0]);
    expect(input.rounds[0]!.status).toBe(RoundStatus.PAIRED);
    expect(input.inferredStatus).toBe(TournamentStatus.SETUP);
  });

  it("one board with a result: IN_PROGRESS", () => {
    expect(fourPlayers([3, 1], [0, 0]).rounds[0]!.status).toBe(RoundStatus.IN_PROGRESS);
  });

  it("all boards with results, the only planned round: COMPLETED and the end date is the start date", () => {
    const es = blank(2, 1);
    game(es, 1, 1, 2, 1, 2, 2);
    const input = ok(craft(es, 1, { startDate: "14.06.2026" }));
    expect(input.rounds[0]!.status).toBe(RoundStatus.COMPLETED);
    expect(input.inferredStatus).toBe(TournamentStatus.COMPLETED);
    expect(input.tournament).toMatchObject({ dateFrom: "2026-06-14", dateTo: "2026-06-14" });
  });

  it("every round complete but fewer than planned: IN_PROGRESS", () => {
    const es = blank(2, 5);
    game(es, 1, 1, 2, 1, 3, 1);
    game(es, 2, 2, 1, 1, 3, 1);
    expect(ok(craft(es, 5, { roundsPaired: 2, roundsPlayed: 2 })).inferredStatus).toBe(TournamentStatus.IN_PROGRESS);
  });

  it("games are numbered by board, whatever the file order of the players", () => {
    const es = blank(4, 1);
    game(es, 1, 4, 1, 1, 3, 1);
    game(es, 1, 2, 3, 2, 1, 3);
    const p = ok(craft(es, 1)).rounds[0]!.pairings;
    expect(p.map((x) => [x.boardNumber, x.whitePairingNumber, x.blackPairingNumber])).toEqual([
      [1, 4, 1],
      [2, 2, 3],
    ]);
  });
});

// ─────────────────────────────────────────────────────────── limits and layout

describe("SWT — limits and layout", () => {
  function header(rounds: number, entries: number, roundsPaired = 0): Uint8Array {
    const buf = new Uint8Array(HEADER_SIZE);
    putU16(buf, OFF.rounds, rounds);
    putU16(buf, OFF.entries, entries);
    putU16(buf, OFF.roundsPaired, roundsPaired);
    return buf;
  }

  it(`${MAX_ROUNDS} rounds are fine, ${MAX_ROUNDS + 1} are refused`, () => {
    const es = blank(2, MAX_ROUNDS);
    game(es, 1, 1, 2, 1, 3, 1);
    expect(ok(craft(es, MAX_ROUNDS, { roundsPaired: 1, roundsPlayed: 1 })).tournament.rounds).toBe(MAX_ROUNDS);
    expect(refusal(header(MAX_ROUNDS + 1, 2)).code).toBe("TOO_MANY_ROUNDS");
  });

  it(`${MAX_PLAYERS} players plus the dummy are fine; ${MAX_PLAYERS + 1} real players are refused`, () => {
    const withDummy = [...blank(MAX_PLAYERS, 1), dummy(1)];
    expect(ok(craft(withDummy, 1, { roundsPaired: 0, roundsPlayed: 0 })).players).toHaveLength(MAX_PLAYERS);
    const tooMany = blank(MAX_PLAYERS + 1, 1);
    expect(refusal(craft(tooMany, 1, { roundsPaired: 0, roundsPlayed: 0 })).code).toBe("TOO_MANY_PLAYERS");
  });

  it("an entry count above the limit plus the dummy is refused from the header alone", () => {
    expect(refusal(header(1, MAX_PLAYERS + 2)).code).toBe("TOO_MANY_PLAYERS");
  });

  it("0 rounds / 0 entries in the header: NO_ROUNDS / NO_PLAYERS", () => {
    expect(refusal(header(0, 4)).code).toBe("NO_ROUNDS");
    expect(refusal(header(3, 0)).code).toBe("NO_PLAYERS");
  });

  it("more rounds paired than planned is refused; as many as planned is fine", () => {
    expect(refusal(header(3, 2, 4)).code).toBe("ROUNDS_PAIRED_EXCEED_ROUNDS");
    const es = blank(2, 2);
    game(es, 1, 1, 2, 1, 3, 1);
    game(es, 2, 2, 1, 1, 3, 1);
    expect(ok(craft(es, 2, { roundsPaired: 2 })).rounds).toHaveLength(2);
  });

  it("one byte too many or too few: SIZE_MISMATCH with found and expected", () => {
    const es = blank(2, 1);
    game(es, 1, 1, 2, 1, 3, 1);
    const good = craft(es, 1);
    const longer = new Uint8Array(good.length + 1);
    longer.set(good);
    const r1 = parseSwt(longer);
    expect(!r1.ok && r1.error.toJSON()).toMatchObject({ code: "SIZE_MISMATCH", context: { found: good.length + 1, expected: good.length } });
    expect(refusal(good.subarray(0, good.length - 1)).code).toBe("SIZE_MISMATCH");
  });

  it("a file shorter than the header: TOO_SHORT (an empty upload too)", () => {
    expect(refusal(new Uint8Array(0)).code).toBe("TOO_SHORT");
    expect(refusal(new Uint8Array(HEADER_SIZE - 1)).code).toBe("TOO_SHORT");
  });

  it("a cardless file whose header claims a paired round is a size mismatch, not an empty round", () => {
    const es = blank(2, 1);
    const cardless = craft(es, 1, { roundsPaired: 0, roundsPlayed: 0 });
    // the cardless layout is what SwissChess writes before round 1 is paired
    const short = cardless.subarray(0, HEADER_SIZE + 2 * 655);
    putU16(short, OFF.roundsPaired, 0);
    expect(ok(short).players).toHaveLength(2);
    const claimed = Uint8Array.from(short);
    putU16(claimed, OFF.roundsPaired, 1);
    expect(refusal(claimed).code).toBe("SIZE_MISMATCH");
  });

  it("decodeSwt reads the round-robin flag only as exactly 1", () => {
    const es = blank(2, 1);
    const bytes = craft(es, 1, { roundsPaired: 0, roundsPlayed: 0 });
    bytes[OFF.roundRobinFlag] = 2;
    expect(decodeSwt(bytes).roundRobin).toBe(false);
    bytes[OFF.roundRobinFlag] = 1;
    expect(decodeSwt(bytes).roundRobin).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────── player fields

describe("SWT — player fields", () => {
  function one(e: Partial<EntrySpec>) {
    const es = blank(2, 1);
    es[0] = { ...es[0]!, ...e };
    return ok(craft(es, 1, { roundsPaired: 0, roundsPlayed: 0 })).players[0]!;
  }

  it.each([
    ["1500", 1500],
    ["0", 0],
    ["", 0],
    ["15a0", 0],
    ["-200", 0],
    ["2850", 2850],
  ])("DWZ %j → national rating %i", (dwz, rating) => {
    expect(one({ dwz }).ratingNational).toBe(rating);
  });

  it("Elo goes to the international rating, DWZ to the national one", () => {
    expect(one({ elo: "2100", dwz: "2050" })).toMatchObject({ ratingInternational: 2100, ratingNational: 2050 });
  });

  it("ZPS and member number make the national id ZPS-member; either alone makes none", () => {
    expect(one({ zps: "C0101", memberNumber: "17" }).nationalId).toBe("C0101-17");
    expect(one({ zps: "C0101" }).nationalId).toBeUndefined();
    expect(one({ memberNumber: "17" }).nationalId).toBeUndefined();
  });

  it("the DSB person id is the PKZ, the FIDE id the FIDE id", () => {
    expect(one({ dsbId: "10234567", fideId: "4611111" })).toMatchObject({ pkz: "10234567", fideId: "4611111" });
  });

  it("cp1252 umlauts in the name and club are decoded", () => {
    const es = blank(2, 1);
    const bytes = craft(es, 1, { roundsPaired: 0, roundsPlayed: 0 });
    // name slot of record 0: "Müller,Jörg" in cp1252
    const rec = bytes.length - 2 * 655;
    const name = [0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72, 0x2c, 0x4a, 0xf6, 0x72, 0x67, 0];
    name.forEach((b, i) => (bytes[rec + i] = b));
    expect(ok(bytes).players[0]!.name).toBe("Müller,Jörg");
  });

  it("a 33-byte name without a NUL stops at its slot and does not run into the club", () => {
    const name = "N".repeat(40);
    expect(one({ name, club: "Club" }).name).toBe("N".repeat(33));
  });

  it("an empty name stays empty (the import does not invent one)", () => {
    expect(one({ name: "" }).name).toBe("");
  });
});

describe("parseBirth", () => {
  it.each([
    ["2014", { year: 2014, date: "2014-01-01" }],
    ["2014      ", { year: 2014, date: "2014-01-01" }],
    ["14.06.2014", { year: 2014, date: "2014-06-14" }],
    ["1.2.2000", { year: 2000, date: "2000-02-01" }],
    ["29.02.2024", { year: 2024, date: "2024-02-29" }],
    ["29.02.2023", { year: null, date: null }],
    ["31.04.2010", { year: null, date: null }],
    ["00.00.2010", { year: null, date: null }],
    ["0000", { year: null, date: null }],
    ["2014-06-14", { year: null, date: null }],
    ["14.06.14", { year: null, date: null }],
    ["", { year: null, date: null }],
  ])("%j → %j", (raw, expected) => {
    expect(parseBirth(raw)).toEqual(expected);
  });
});

// ─────────────────────────────────────────────────────────── header and time control

describe("SWT — header: name, dates, time control", () => {
  function hdr(h: HeaderSpec, opts: Parameters<typeof parseSwt>[1] = {}) {
    const es = blank(2, 1);
    game(es, 1, 1, 2, 1, 3, 1);
    return ok(craft(es, 1, h), opts);
  }

  it.each([
    ["10 min", "BLITZ"],
    ["11 min", "RAPID"],
    ["59 min", "RAPID"],
    ["60 min", "STANDARD"],
    ["alle/0,25", "RAPID"],
    ["alle/1,5", "STANDARD"],
    ["3 min + 2 Sek.", "BLITZ"],
    ["5 min + 5 Sek.", "BLITZ"],
    ["5 min + 6 Sek.", "RAPID"],
    ["10' + 5''", "RAPID"],
    ["3' + 2\"", "BLITZ"],
    ["50 min + 10 sec", "STANDARD"],
  ])("%j → %s (FIDE: base minutes + increment seconds; ≤10 blitz, <60 rapid)", (timeControl, type) => {
    expect(hdr({ timeControl }).tournament.timeControlType).toBe(type);
  });

  it("an addendum starting with 'plus ' is part of the time control and counts", () => {
    const t = hdr({ timeControl: "alle/0,5", timeControlExtra: "plus 30 Sekunden Bronstein pro Zug" }).tournament;
    expect(t.timeControl).toBe("alle/0,5 plus 30 Sekunden Bronstein pro Zug");
    expect(t.timeControlType).toBe("STANDARD");
  });

  it("no time control at all: undefined, the type from the title keyword", () => {
    const t = hdr({ timeControl: " ", title: "Schnellschach-Open" }).tournament;
    expect(t.timeControl).toBeUndefined();
    expect(t.timeControlType).toBe("RAPID");
  });

  it.each([
    ["05.12.2026", "2026-12-05"],
    ["5.1.2026", "2026-01-05"],
    ["2026/12/05", "2026-12-05"],
  ])("start date %j → %s", (startDate, iso) => {
    expect(hdr({ startDate }).tournament.dateFrom).toBe(iso);
  });

  it.each(["31.02.2026", "32.01.2026", "Sommer 2026"])("an impossible start date %j is dropped with MISSING_DATE, never rolled over", (startDate) => {
    const input = hdr({ startDate });
    expect(input.tournament.dateFrom).toBeUndefined();
    expect(input.warnings.find((w) => w.code === "MISSING_DATE")!.context).toEqual({ raw: startDate });
  });

  it("the file name is the last fallback for the name, its .SWT extension dropped (any case)", () => {
    const input = hdr({}, { fileName: "Vereinsmeisterschaft 2026.SwT" });
    expect(input.tournament.name).toBe("Vereinsmeisterschaft 2026");
    expect(input.warnings.map((w) => w.code)).toContain("NAME_FROM_FALLBACK");
  });

  it("a short title alone is the name, with no fallback warning", () => {
    const input = hdr({ shortTitle: "VM 2026" });
    expect(input.tournament.name).toBe("VM 2026");
    expect(input.warnings.map((w) => w.code)).not.toContain("NAME_FROM_FALLBACK");
  });

  it("the deputy arbiter and the federation reach the tournament", () => {
    expect(hdr({ chiefArbiter: "Hauptschiri", deputyArbiter: "Stellv", federation: "GER" }).tournament).toMatchObject({
      chiefArbiter: "Hauptschiri",
      deputyChiefArbiter: "Stellv",
      federation: "GER",
    });
  });

  it("a team type override on an individual file is refused (TYPE_OVERRIDE_MISMATCH)", () => {
    const es = blank(2, 1);
    const r = parseSwt(craft(es, 1, { roundsPaired: 0 }), { typeOverride: "SWISS_TEAM" });
    expect(!r.ok && r.error.code).toBe("TYPE_OVERRIDE_MISMATCH");
  });
});

describe("parseSwissChessTimeControl — notations", () => {
  it.each([
    ["90 Min. + 30 Sek.", { baseMinutes: 90, incrementSeconds: 30 }],
    ["15'", { baseMinutes: 15, incrementSeconds: 0 }],
    ["10' + 5''", { baseMinutes: 10, incrementSeconds: 5 }],
    ["all/2", { baseMinutes: 120, incrementSeconds: 0 }],
    ["alle / 0,5", { baseMinutes: 30, incrementSeconds: 0 }],
    ["0 min", null],
    ["alle/0", null],
  ])("%j → %j", (text, expected) => {
    expect(parseSwissChessTimeControl(text)).toEqual(expected);
  });
});

// Decision D8 (9): every card against the bye dummy is checked. The dummy
// names the pairing-allocated bye (its card points back, same board); a
// further card against it is a requested bye (half / zero point) or, with a
// full point, a second pairing-allocated bye no pairing gives: refused with
// the existing explain codes.
describe("decision: every bye card of a round is checked", () => {
  /** 5 players + dummy (entry 6), one round: 1-2 played, 3 has the bye the dummy names. */
  function base() {
    const es = [...blank(5, 1), dummy(1)];
    game(es, 1, 1, 2, 1, 3, 1);
    byeCard(es, 1, 3, 6, 3, 3);
    return es;
  }

  it("a second bye card worth half a point (requested bye): accepted", () => {
    const es = base();
    es[3]!.cards[0] = { colour: 1, opponent: 6, result: 2, board: 4, noGame: true };
    es[4]!.cards[0] = { colour: 1, opponent: 6, result: 1, board: 5, noGame: true };
    const p = ok(craft(es, 1)).rounds[0]!.pairings;
    expect(p.filter((x) => x.blackPairingNumber === null).map((x) => [x.whitePairingNumber, x.result])).toEqual([
      [3, GameResult.BYE],
      [4, GameResult.HALF_POINT_BYE],
      [5, GameResult.ZERO_POINT_BYE],
    ]);
  });

  it.each([3, 0])("a second full-point bye card (result %i) the dummy does not name: OPPONENT_MISMATCH in that round", (result) => {
    const es = base();
    es[3]!.cards[0] = { colour: 1, opponent: 6, result, board: 4, noGame: true };
    expect(refusal(craft(es, 1))).toEqual({ code: "OPPONENT_MISMATCH", round: 1 });
  });

  it("the dummy names a player whose card points elsewhere: OPPONENT_MISMATCH", () => {
    const es = [...blank(4, 1), dummy(1)];
    game(es, 1, 1, 2, 1, 3, 1);
    game(es, 1, 3, 4, 2, 2, 2);
    es[4]!.cards[0] = { colour: 3, opponent: 3, result: 1, board: 3, noGame: true };
    expect(refusal(craft(es, 1))).toEqual({ code: "OPPONENT_MISMATCH", round: 1 });
  });

  it("the dummy and its bye on different boards: BOARD_MISMATCH", () => {
    const es = base();
    es[5]!.cards[0] = { ...es[5]!.cards[0]!, board: 7 };
    expect(refusal(craft(es, 1))).toEqual({ code: "BOARD_MISMATCH", round: 1 });
  });

  it("the same check in every round, not only the first", () => {
    const es = [...blank(3, 2), dummy(2)];
    game(es, 1, 1, 2, 1, 3, 1);
    byeCard(es, 1, 3, 4, 3, 2);
    game(es, 2, 3, 1, 1, 2, 2);
    byeCard(es, 2, 2, 4, 3, 2);
    expect(ok(craft(es, 2)).rounds).toHaveLength(2);
    es[0]!.cards[1] = { colour: 1, opponent: 4, result: 3, board: 3, noGame: true };
    es[2]!.cards[1] = null;
    expect(refusal(craft(es, 2))).toEqual({ code: "OPPONENT_MISMATCH", round: 2 });
  });
});
