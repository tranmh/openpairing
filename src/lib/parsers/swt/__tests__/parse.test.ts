import { describe, it, expect } from "vitest";
import { GameResult, RoundStatus, TournamentStatus, TournamentType } from "@/generated/prisma/client";
import { MAX_PLAYERS, MAX_ROUNDS } from "@/lib/trf/validation";
import { CARD_SIZE, HEADER_SIZE, OFF, RECORD_SIZE, SwtParseError, decodeSwt, parseSwissChessTimeControl, parseSwt, type SwtParseErrorCode } from "..";
import { ENTRIES, cardAt, craft, type EntrySpec, type HeaderSpec } from "./craft";

/** `n` plain players (no cards yet) for `rounds` rounds. */
function players(n: number, rounds: number): EntrySpec[] {
  return Array.from({ length: n }, (_, i) => ({
    name: `Crafted${i + 1},Player`,
    attributes: i % 2 ? "W" : "M",
    cards: Array.from({ length: rounds }, () => null),
  }));
}

/**
 * Pairs entries `w` and `b` (1-based) in round `r` (1-based) on `board`:
 * result bytes as SwissChess writes them (3 win, 2 draw, 1 loss, 0 none);
 * `forfeit` uses the forfeit colours 2 / 4 and the no-game flag.
 */
function pair(
  es: EntrySpec[],
  r: number,
  w: number,
  b: number,
  board: number,
  wRes: number,
  bRes: number,
  forfeit = false,
): void {
  es[w - 1].cards[r - 1] = { colour: forfeit ? 2 : 1, opponent: b, result: wRes, board, noGame: forfeit };
  es[b - 1].cards[r - 1] = { colour: forfeit ? 4 : 3, opponent: w, result: bRes, board, noGame: forfeit };
}

/** Gives entry `p` a bye against the dummy entry `dummy` in round `r`. */
function bye(es: EntrySpec[], r: number, p: number, dummy: number, result: number, board = 9): void {
  es[p - 1].cards[r - 1] = { colour: 1, opponent: dummy, result, board, noGame: true };
  es[dummy - 1].cards[r - 1] = { colour: 3, opponent: p, result: 4 - result, board, noGame: true };
}

const DUMMY: EntrySpec = { name: "spielfrei", attributes: "     f", cards: [] };

function withDummy(es: EntrySpec[], rounds: number): EntrySpec[] {
  return [...es, { ...DUMMY, cards: Array.from({ length: rounds }, () => null) }];
}

function ok(bytes: Uint8Array, opts: Parameters<typeof parseSwt>[1] = {}) {
  const parsed = parseSwt(bytes, opts);
  if (!parsed.ok) throw new Error(`unexpected refusal: ${parsed.error.code} ${parsed.error.message}`);
  if (parsed.kind !== "individual") throw new Error("read as a team file");
  return parsed.input;
}

function refused(bytes: Uint8Array, code: SwtParseErrorCode, round?: number): SwtParseError {
  const parsed = parseSwt(bytes, {});
  expect(parsed.ok).toBe(false);
  if (parsed.ok) throw new Error("accepted");
  expect(parsed.error).toBeInstanceOf(SwtParseError);
  expect(parsed.error.code).toBe(code);
  if (round !== undefined) expect(parsed.error.round).toBe(round);
  return parsed.error;
}

/** 4 players, 2 rounds, round 1 played (1-2 1:0, 3-4 ½:½); round 2 as given. */
function twoRounds(round2: (es: EntrySpec[]) => void, header: HeaderSpec = {}): Uint8Array {
  const es = players(4, 3);
  pair(es, 1, 1, 2, 1, 3, 1);
  pair(es, 1, 3, 4, 2, 2, 2);
  round2(es);
  return craft(es, 3, { roundsPaired: 2, roundsPlayed: 1, ...header });
}

describe("parseSwt — rounds and results", () => {
  it("the crafted reference file: games, a forfeit, byes, the withdrawn player", () => {
    const input = ok(craft(ENTRIES, 3));
    expect(input.players.map((p) => [p.name, p.pairingNumber, p.active])).toEqual([
      ["Testone,Anna", 1, undefined],
      ["Testtwo,Bernd", 2, undefined],
      ["Testthree,Carla", 3, false],
    ]);
    expect(input.rounds.map((r) => r.pairings)).toEqual([
      [
        { boardNumber: 1, whitePairingNumber: 1, blackPairingNumber: 2, result: "WHITE_WIN", isManual: false },
        { boardNumber: 2, whitePairingNumber: 3, blackPairingNumber: null, result: "BYE", isManual: false },
      ],
      [
        { boardNumber: 1, whitePairingNumber: 3, blackPairingNumber: 1, result: "BLACK_WIN_FORFEIT", isManual: false },
        { boardNumber: 2, whitePairingNumber: 2, blackPairingNumber: null, result: "BYE", isManual: false },
      ],
      [{ boardNumber: 1, whitePairingNumber: 2, blackPairingNumber: 1, result: "DRAW", isManual: false }],
    ]);
    expect(input.rounds.every((r) => r.status === RoundStatus.COMPLETED)).toBe(true);
    expect(input.inferredStatus).toBe(TournamentStatus.COMPLETED);
  });

  it("an open round without any result → PAIRED, the tournament IN_PROGRESS with the planned rounds", () => {
    const input = ok(
      twoRounds((es) => {
        pair(es, 2, 4, 1, 1, 0, 0);
        pair(es, 2, 2, 3, 2, 0, 0);
      }),
    );
    expect(input.rounds).toHaveLength(2);
    expect(input.rounds[1].status).toBe(RoundStatus.PAIRED);
    expect(input.rounds[1].pairings.map((p) => p.result)).toEqual([GameResult.NOT_PLAYED, GameResult.NOT_PLAYED]);
    expect(input.rounds[1].pairings[0]).toMatchObject({ whitePairingNumber: 4, blackPairingNumber: 1 });
    expect(input.tournament.rounds).toBe(3);
    expect(input.inferredStatus).toBe(TournamentStatus.IN_PROGRESS);
  });

  it("an open round with some results → IN_PROGRESS", () => {
    const input = ok(
      twoRounds((es) => {
        pair(es, 2, 4, 1, 1, 1, 3);
        pair(es, 2, 2, 3, 2, 0, 0);
      }),
    );
    expect(input.rounds[1].status).toBe(RoundStatus.IN_PROGRESS);
    expect(input.rounds[1].pairings.map((p) => p.result)).toEqual([GameResult.BLACK_WIN, GameResult.NOT_PLAYED]);
    expect(input.inferredStatus).toBe(TournamentStatus.IN_PROGRESS);
  });

  it("nothing played yet: round 1 paired → SETUP", () => {
    const es = players(2, 3);
    pair(es, 1, 1, 2, 1, 0, 0);
    const input = ok(craft(es, 3, { roundsPaired: 1, roundsPlayed: 0 }));
    expect(input.rounds[0].status).toBe(RoundStatus.PAIRED);
    expect(input.inferredStatus).toBe(TournamentStatus.SETUP);
  });

  it("forfeits: white / black win, draw and double forfeit", () => {
    const es = players(8, 1);
    pair(es, 1, 1, 2, 1, 3, 1, true);
    pair(es, 1, 3, 4, 2, 1, 3, true);
    pair(es, 1, 5, 6, 3, 2, 2, true);
    pair(es, 1, 7, 8, 4, 1, 1, true);
    const input = ok(craft(es, 1));
    expect(input.rounds[0].pairings.map((p) => p.result)).toEqual([
      GameResult.WHITE_WIN_FORFEIT,
      GameResult.BLACK_WIN_FORFEIT,
      GameResult.DRAW_FORFEIT,
      GameResult.DOUBLE_FORFEIT,
    ]);
  });

  it("a forfeit flagged only by the no-game byte on normal colours", () => {
    const es = players(2, 1);
    pair(es, 1, 1, 2, 1, 3, 1);
    es[0].cards[0]!.noGame = true;
    expect(ok(craft(es, 1)).rounds[0].pairings[0].result).toBe(GameResult.WHITE_WIN_FORFEIT);
  });

  it("byes: full, half and zero point; an open bye (result 0) is a full-point bye", () => {
    // One bye per round: the dummy can face one card per round, and two
    // full-point byes in one round are refused (decision D8, point 9).
    const es = withDummy(players(4, 4), 4);
    bye(es, 1, 1, 5, 3, 1);
    bye(es, 2, 2, 5, 2, 1);
    bye(es, 3, 3, 5, 1, 1);
    bye(es, 4, 4, 5, 0, 1);
    const input = ok(craft(es, 4));
    expect(input.players).toHaveLength(4);
    expect(input.rounds.map((r) => r.pairings.map((p) => [p.whitePairingNumber, p.blackPairingNumber, p.result]))).toEqual([
      [[1, null, GameResult.BYE]],
      [[2, null, GameResult.HALF_POINT_BYE]],
      [[3, null, GameResult.ZERO_POINT_BYE]],
      [[4, null, GameResult.BYE]],
    ]);
  });

  it("the bye dummy is not a player: the others are renumbered without it", () => {
    // Entry 2 is the dummy: entries 1, 3, 4 become players 1, 2, 3.
    const es = players(4, 1);
    es[1] = { ...DUMMY, cards: [null] };
    pair(es, 1, 3, 1, 1, 2, 2);
    bye(es, 1, 4, 2, 3, 2);
    const input = ok(craft(es, 1));
    expect(input.players.map((p) => [p.name, p.startingRank, p.pairingNumber])).toEqual([
      ["Crafted1,Player", 1, 1],
      ["Crafted3,Player", 2, 2],
      ["Crafted4,Player", 3, 3],
    ]);
    expect(input.rounds[0].pairings).toEqual([
      { boardNumber: 1, whitePairingNumber: 2, blackPairingNumber: 1, result: "DRAW", isManual: false },
      { boardNumber: 2, whitePairingNumber: 3, blackPairingNumber: null, result: "BYE", isManual: false },
    ]);
  });

  it("the dummy is recognized case-insensitively and trimmed", () => {
    const es = withDummy(players(1, 1), 1);
    es[1].name = "  SpielFrei ";
    bye(es, 1, 1, 2, 3);
    expect(ok(craft(es, 1)).players).toHaveLength(1);
  });

  it("an absent player (no card) gets no pairing row and does not make the round incomplete", () => {
    const es = players(3, 1);
    pair(es, 1, 1, 2, 1, 3, 1);
    const input = ok(craft(es, 1));
    expect(input.rounds[0].pairings).toHaveLength(1);
    expect(input.rounds[0].status).toBe(RoundStatus.COMPLETED);
    expect(input.inferredStatus).toBe(TournamentStatus.COMPLETED);
  });
});

describe("parseSwt — players", () => {
  it("maps ratings, club, ids, federation, sex and birth year", () => {
    const es = players(2, 1);
    es[0] = {
      ...es[0],
      name: "Šustr,Zoë",
      club: "SK € Königsspringer",
      elo: "1550",
      dwz: "1500",
      federation: "CRO",
      birthYear: "2014      ",
      zps: "C0999",
      memberNumber: "1004",
      fideId: "999000111",
      dsbId: "19900011",
      attributes: "W",
    };
    pair(es, 1, 1, 2, 1, 3, 1);
    const [p1, p2] = ok(craft(es, 1)).players;
    expect(p1).toEqual({
      name: "Šustr,Zoë",
      club: "SK € Königsspringer",
      ratingInternational: 1550,
      ratingNational: 1500,
      federation: "CRO",
      birthDate: "2014-01-01",
      nationalId: "C0999-1004",
      pkz: "19900011",
      fideId: "999000111",
      sex: "F",
      startingRank: 1,
      pairingNumber: 1,
    });
    // No club, no ids, unrated: only the defaults.
    expect(p2).toEqual({
      name: "Crafted2,Player",
      ratingInternational: 0,
      ratingNational: 0,
      sex: "F",
      startingRank: 2,
      pairingNumber: 2,
    });
  });

  it("a full birth date is a date, not a day number; a ZPS without a member number gives no nationalId", () => {
    const es = players(2, 1);
    es[0] = { ...es[0], birthYear: "14.06.2014", zps: "C0999" };
    pair(es, 1, 1, 2, 1, 3, 1);
    const f = decodeSwt(craft(es, 1));
    expect(f.entries[0]).toMatchObject({ birthYear: 2014, birthDate: "2014-06-14" });
    const [p1] = ok(craft(es, 1)).players;
    expect(p1.birthDate).toBe("2014-06-14");
    expect(p1.nationalId).toBeUndefined();
  });

  it("a withdrawn player is inactive, with a warning", () => {
    const input = ok(craft(ENTRIES, 3));
    expect(input.players[2]).toMatchObject({ active: false, sex: "F" });
    expect(input.warnings).toContainEqual(
      expect.objectContaining({ code: "WITHDRAWN_PLAYERS", context: { count: 1, pairingNumbers: [3] } }),
    );
  });
});

describe("parseSwt — header", () => {
  const es = () => {
    const list = players(2, 1);
    pair(list, 1, 1, 2, 1, 3, 1);
    return list;
  };

  it("reads title, place, arbiters, dates, federation and time control", () => {
    const input = ok(
      craft(es(), 1, {
        title: "Crafted Open 2026",
        shortTitle: "Crafted",
        place: "Crafted Town",
        chiefArbiter: "Crafted Arbiter",
        deputyArbiter: "Crafted Deputy",
        startDate: "13.06.2026",
        endDate: "14.06.2026",
        federation: "GER",
        timeControl: "alle/0,5",
        timeControlExtra: "plus 30 Sekunden Bronstein pro Zug",
      }),
      { ratedNational: true },
    );
    expect(input.tournament).toMatchObject({
      name: "Crafted Open 2026",
      location: "Crafted Town",
      chiefArbiter: "Crafted Arbiter",
      deputyChiefArbiter: "Crafted Deputy",
      dateFrom: "2026-06-13",
      dateTo: "2026-06-14",
      federation: "GER",
      timeControl: "alle/0,5 plus 30 Sekunden Bronstein pro Zug",
      timeControlType: "STANDARD",
      type: TournamentType.SWISS,
      rounds: 1,
      ratedNational: true,
      ratedFide: false,
      remarks: "Imported from SwissChess (.SWT) | time control: alle/0,5 plus 30 Sekunden Bronstein pro Zug",
    });
    expect(input.warnings).toEqual([]);
  });

  it("an addendum that is not an increment is not part of the time control", () => {
    const input = ok(craft(es(), 1, { timeControl: "20 min", timeControlExtra: "U8-U12 below 1100" }));
    expect(input.tournament).toMatchObject({ timeControl: "20 min", timeControlType: "RAPID" });
  });

  it("name: title, else short title, else fallbackName, else the file name, else a default", () => {
    expect(ok(craft(es(), 1, { title: "Long", shortTitle: "Short" })).tournament.name).toBe("Long");
    expect(ok(craft(es(), 1, { shortTitle: "Short" })).tournament.name).toBe("Short");
    const fallback = ok(craft(es(), 1), { fallbackName: " Given ", fileName: "file.SWT" });
    expect(fallback.tournament.name).toBe("Given");
    expect(fallback.warnings).toContainEqual(expect.objectContaining({ code: "NAME_FROM_FALLBACK" }));
    expect(ok(craft(es(), 1), { fileName: "Club Open 2026.SWT" }).tournament.name).toBe("Club Open 2026");
    expect(ok(craft(es(), 1)).tournament.name).toBe("Imported Tournament");
  });

  it("dates: a missing or unreadable start date warns; a finished event gets dateTo = dateFrom", () => {
    expect(ok(craft(es(), 1)).warnings).toContainEqual(expect.objectContaining({ code: "MISSING_DATE" }));
    const bad = ok(craft(es(), 1, { startDate: "sometime" }));
    expect(bad.warnings).toContainEqual(expect.objectContaining({ code: "MISSING_DATE", context: { raw: "sometime" } }));
    expect(bad.tournament.dateFrom).toBeUndefined();
    expect(ok(craft(es(), 1, { startDate: "14.06.2026" })).tournament.dateTo).toBe("2026-06-14");
  });

  it("type: the round-robin flag, overridden by typeOverride", () => {
    expect(ok(craft(es(), 1, { roundRobin: true })).tournament.type).toBe(TournamentType.ROUND_ROBIN);
    expect(ok(craft(es(), 1, { roundRobin: true }), { typeOverride: TournamentType.SWISS }).tournament.type).toBe(
      TournamentType.SWISS,
    );
    expect(ok(craft(es(), 1), { typeOverride: TournamentType.ROUND_ROBIN }).tournament.type).toBe(
      TournamentType.ROUND_ROBIN,
    );
  });

  it("cp1252 text in the header", () => {
    const input = ok(craft(es(), 1, { title: "Šachy € Turnier", place: "Göppingen" }));
    expect(input.tournament).toMatchObject({ name: "Šachy € Turnier", location: "Göppingen" });
  });
});

describe("parseSwissChessTimeControl", () => {
  it.each([
    ["alle/0,5", { baseMinutes: 30, incrementSeconds: 0 }],
    ["alle/1 plus 30 Sekunden Bronstein pro Zug", { baseMinutes: 60, incrementSeconds: 30 }],
    ["alle/1. + 30 Sek.", { baseMinutes: 60, incrementSeconds: 30 }],
    ["20 min", { baseMinutes: 20, incrementSeconds: 0 }],
    ["5 Minuten plus 3 Sekunden", { baseMinutes: 5, incrementSeconds: 3 }],
    ["Blitz", null],
    ["", null],
  ])("%s", (text, expected) => {
    expect(parseSwissChessTimeControl(text)).toEqual(expected);
  });

  it("classifies blitz / rapid / standard, keywords in the name when the text has no base", () => {
    const es = players(2, 1);
    pair(es, 1, 1, 2, 1, 3, 1);
    const type = (h: HeaderSpec) => ok(craft(es, 1, h)).tournament.timeControlType;
    expect(type({ timeControl: "5 min", timeControlExtra: "plus 3 Sekunden" })).toBe("BLITZ");
    expect(type({ timeControl: "alle/0,25" })).toBe("RAPID");
    expect(type({ timeControl: "alle/1", timeControlExtra: "plus 30 Sekunden" })).toBe("STANDARD");
    expect(type({ timeControl: "nach Absprache", title: "Vereins-Blitzturnier" })).toBe("BLITZ");
    expect(type({ timeControl: "nach Absprache" })).toBe("STANDARD");
  });
});

describe("parseSwt — shorter layouts SwissChess writes", () => {
  it("no round paired yet: the file holds no pairing cards", () => {
    const full = craft(players(3, 5), 5, { roundsPaired: 0, roundsPlayed: 0 });
    const cards = 3 * 5 * CARD_SIZE;
    const cardless = new Uint8Array(full.length - cards);
    cardless.set(full.subarray(0, HEADER_SIZE));
    cardless.set(full.subarray(HEADER_SIZE + cards), HEADER_SIZE);
    const input = ok(cardless);
    expect(input.players.map((p) => p.name)).toEqual(["Crafted1,Player", "Crafted2,Player", "Crafted3,Player"]);
    expect(input.rounds).toEqual([]);
    expect(ok(full)).toEqual(input);
    // Cardless only while nothing is paired.
    const paired = new Uint8Array(cardless);
    paired[OFF.roundsPaired] = 1;
    refused(paired, "SIZE_MISMATCH");
  });

  it("an individual tournament with teams for a team ranking: team records, no team cards", () => {
    const es = players(2, 1);
    pair(es, 1, 1, 2, 1, 3, 1);
    const plain = craft(es, 1);
    const withTeam = new Uint8Array(plain.length + RECORD_SIZE);
    withTeam.set(plain);
    withTeam[OFF.teams] = 1;
    const input = ok(withTeam);
    expect(input.players).toHaveLength(2);
    expect(input.rounds[0].pairings[0].result).toBe(GameResult.WHITE_WIN);
  });

  it("both players lost a game without the no-game flag: 0-0, read as a double forfeit", () => {
    const es = players(2, 1);
    pair(es, 1, 1, 2, 1, 1, 1);
    expect(ok(craft(es, 1)).rounds[0].pairings[0].result).toBe(GameResult.DOUBLE_FORFEIT);
  });
});

describe("parseSwt — refusals", () => {
  const valid = () => {
    const es = players(2, 2);
    pair(es, 1, 1, 2, 1, 3, 1);
    pair(es, 2, 2, 1, 1, 2, 2);
    return es;
  };

  it("a truncated file and a size mismatch", () => {
    refused(new Uint8Array(100), "TOO_SHORT");
    const bytes = craft(valid(), 2);
    refused(bytes.subarray(0, bytes.length - 1), "SIZE_MISMATCH");
    const longer = new Uint8Array(bytes.length + 1);
    longer.set(bytes);
    refused(longer, "SIZE_MISMATCH");
    // A text file renamed .SWT: refused with an explained code (its "counts" are text bytes).
    const text = parseSwt(new TextEncoder().encode("012 Not a SwissChess file\n".repeat(1000)));
    expect(text.ok).toBe(false);
  });

  it("no rounds, no entries, only the bye dummy", () => {
    refused(craft([], 2), "NO_PLAYERS");
    refused(craft([{ name: "A", cards: [] }], 0), "NO_ROUNDS");
    refused(craft([{ ...DUMMY, cards: [null] }], 1, { roundsPaired: 0 }), "NO_PLAYERS");
  });

  it("over the limits", () => {
    refused(craft(valid(), 2, { entries: MAX_PLAYERS + 2 }), "TOO_MANY_PLAYERS");
    const many = craft(players(MAX_PLAYERS + 1, 1), 1, { roundsPaired: 0 });
    expect(refused(many, "TOO_MANY_PLAYERS").message).toMatch(String(MAX_PLAYERS));
    // MAX_PLAYERS players plus the dummy are fine.
    const atLimit = [...players(MAX_PLAYERS, 1), { ...DUMMY, cards: [null] }];
    expect(ok(craft(atLimit, 1, { roundsPaired: 0 })).players).toHaveLength(MAX_PLAYERS);
    const tooManyRounds = craft([{ name: "A", cards: [] }], 1);
    tooManyRounds[OFF.rounds] = MAX_ROUNDS + 1;
    refused(tooManyRounds, "TOO_MANY_ROUNDS");
  });

  it("more rounds paired than planned", () => {
    refused(craft(valid(), 2, { roundsPaired: 3 }), "ROUNDS_PAIRED_EXCEED_ROUNDS");
  });

  it("a bad colour code", () => {
    const bytes = craft(valid(), 2);
    bytes[cardAt(2, 0, 1) + OFF.card.colour] = 5;
    refused(bytes, "BAD_COLOUR", 2);
  });

  it("an opponent out of range, or not pointing back", () => {
    const out = valid();
    out[0].cards[1] = { colour: 3, opponent: 9, result: 2, board: 1 };
    refused(craft(out, 2), "UNKNOWN_OPPONENT", 2);
    const zero = valid();
    zero[0].cards[0] = { colour: 1, opponent: 0, result: 3, board: 1 };
    refused(craft(zero, 2), "UNKNOWN_OPPONENT", 1);

    const es = players(3, 1);
    pair(es, 1, 1, 2, 1, 3, 1);
    es[2].cards[0] = { colour: 1, opponent: 1, result: 3, board: 2 };
    refused(craft(es, 1), "OPPONENT_MISMATCH", 1);
    const self = players(2, 1);
    pair(self, 1, 1, 2, 1, 3, 1);
    self[0].cards[0]!.opponent = 1;
    refused(craft(self, 1), "OPPONENT_MISMATCH", 1);
  });

  it("cards that disagree: colour, board, result", () => {
    const colour = valid();
    colour[1].cards[0]!.colour = 1;
    refused(craft(colour, 2), "SAME_COLOUR", 1);
    const board = valid();
    board[1].cards[0]!.board = 2;
    refused(craft(board, 2), "BOARD_MISMATCH", 1);
    const result = valid();
    result[1].cards[0]!.result = 3;
    refused(craft(result, 2), "RESULT_MISMATCH", 1);
    const half = valid();
    half[1].cards[0]!.result = 0;
    refused(craft(half, 2), "RESULT_MISMATCH", 1);
    const code = valid();
    code[0].cards[0]!.result = 7;
    refused(craft(code, 2), "RESULT_MISMATCH", 1);
  });

  it("a paired round in which nobody has a card", () => {
    const es = players(2, 2);
    pair(es, 1, 1, 2, 1, 3, 1);
    refused(craft(es, 2), "EMPTY_ROUND", 2);
  });

  it("the error serializes to { code, message, round, context }", () => {
    const bytes = craft(valid(), 2);
    bytes[cardAt(2, 1, 0) + OFF.card.colour] = 9;
    const error = refused(bytes, "BAD_COLOUR");
    expect(JSON.parse(JSON.stringify(error))).toEqual({
      code: "BAD_COLOUR",
      message: "Round 1: entry 2 has the unknown colour code 9.",
      round: 1,
      context: { entries: [{ number: 2, name: valid()[1].name }], board: 1, found: 9 },
    });
    expect(new SwtParseError("TOO_SHORT", "x").toJSON()).toEqual({ code: "TOO_SHORT", message: "x" });
  });

  it("decodes only the header-declared size, never past the buffer", () => {
    expect(HEADER_SIZE).toBe(13384);
    expect(() => decodeSwt(new Uint8Array(HEADER_SIZE))).toThrow(SwtParseError);
  });
});
