import { describe, it, expect } from "vitest";
import { GameResult, RoundStatus, TournamentStatus } from "@/generated/prisma/client";
import { normalizeTrfText } from "@/lib/ingest/trf-normalize";
import { decodeTrfBytes } from "../decode-text";
import type { TrfImportInput } from "../transform";

/**
 * The arbiter imports a TRF16 file (FIDE C.04 Annex-2). Every case builds the
 * file from the spec's columns (1-based): 001 code 1-3, pairing number 5-8,
 * sex 10, title 11-13, name 15-47, rating 49-52, federation 54-56, FIDE id
 * 58-68, birth date 70-79, points 81-84, rank 86-89, then per round a 10-char
 * slot from column 92: opponent (4), blank, colour, blank, result.
 * Expected values come from the spec's result table, not from the code.
 */

interface RowOpts {
  sex?: string;
  title?: string;
  rating?: number;
  fed?: string;
  fideId?: string;
  birth?: string;
  points?: string;
  slots?: string[];
}

function row(pn: number, name: string, o: RowOpts = {}): string {
  const a = Array<string>(91).fill(" ");
  const put = (col1: number, s: string) => {
    for (let i = 0; i < s.length; i++) a[col1 - 1 + i] = s[i]!;
  };
  put(1, "001");
  put(5, String(pn).padStart(4));
  if (o.sex) put(10, o.sex);
  if (o.title) put(11, o.title.padStart(3));
  put(15, name);
  if (o.rating !== undefined) put(49, String(o.rating).padStart(4));
  if (o.fed) put(54, o.fed);
  if (o.fideId) put(58, o.fideId.padStart(11));
  if (o.birth) put(70, o.birth);
  put(81, (o.points ?? "0.0").padStart(4));
  put(86, String(pn).padStart(4));
  return (a.join("") + (o.slots ?? []).map((s) => s.padEnd(10)).join("")).trimEnd();
}

/** A game slot: opponent, colour, result. */
const g = (opp: number, colour: string, result: string) => `${String(opp).padStart(4)} ${colour} ${result}`;
/** A main-form bye slot ("0000 - H"). */
const bye = (result: string) => `0000 - ${result}`;
/** An alternative-form bye slot (blank opponent and colour, Lichess). */
const alt = (result: string) => `       ${result}`;
const empty = "          ";

const HEAD = ["012 Arbiter Cup 2026", "042 2026/03/01", "092 Individual: Swiss-System"];

function file(players: string[], extra: string[] = []): string {
  return [...HEAD, ...extra, ...players].join("\n");
}

const OPTS = { ratedFide: false, ratedNational: false };

function ok(text: string, opts: Partial<typeof OPTS> & { typeOverride?: "SWISS" | "ROUND_ROBIN"; fallbackName?: string } = {}): TrfImportInput {
  const r = normalizeTrfText(text, { ...OPTS, ...opts });
  if (!r.ok) throw new Error(`refused: ${JSON.stringify(r)}`);
  return r.input;
}

const codes = (input: TrfImportInput) => input.warnings.map((w) => w.code);

// ─────────────────────────────────────────────────────────── result codes

describe("TRF import — every result code of a game (player 1 has white)", () => {
  // [player 1's code, player 2's code, the game's result]
  it.each([
    ["1", "0", GameResult.WHITE_WIN],
    ["0", "1", GameResult.BLACK_WIN],
    ["=", "=", GameResult.DRAW],
    ["+", "-", GameResult.WHITE_WIN_FORFEIT],
    ["-", "+", GameResult.BLACK_WIN_FORFEIT],
    ["W", "L", GameResult.WHITE_WIN_FORFEIT],
    ["L", "W", GameResult.BLACK_WIN_FORFEIT],
    ["D", "D", GameResult.DRAW_FORFEIT],
    ["-", "-", GameResult.DOUBLE_FORFEIT],
    ["L", "L", GameResult.DOUBLE_FORFEIT],
    ["-", "L", GameResult.DOUBLE_FORFEIT],
  ])("%s / %s → %s, no asymmetry warning", (c1, c2, expected) => {
    const input = ok(file([row(1, "Alpha", { rating: 2000, slots: [g(2, "w", c1)] }), row(2, "Beta", { rating: 1900, slots: [g(1, "b", c2)] })]));
    expect(input.rounds).toHaveLength(1);
    expect(input.rounds[0]!.pairings).toEqual([
      { boardNumber: 1, whitePairingNumber: 1, blackPairingNumber: 2, result: expected, isManual: false },
    ]);
    expect(codes(input)).not.toContain("ASYMMETRIC_RESULT");
  });
});

describe("TRF import — every result code of a game (player 1 has black)", () => {
  it.each([
    ["1", "0", GameResult.BLACK_WIN],
    ["0", "1", GameResult.WHITE_WIN],
    ["=", "=", GameResult.DRAW],
    ["+", "-", GameResult.BLACK_WIN_FORFEIT],
    ["-", "+", GameResult.WHITE_WIN_FORFEIT],
    ["-", "-", GameResult.DOUBLE_FORFEIT],
    ["D", "D", GameResult.DRAW_FORFEIT],
  ])("%s / %s → white is player 2, %s", (c1, c2, expected) => {
    const input = ok(file([row(1, "Alpha", { slots: [g(2, "b", c1)] }), row(2, "Beta", { slots: [g(1, "w", c2)] })]));
    expect(input.rounds[0]!.pairings).toEqual([
      { boardNumber: 1, whitePairingNumber: 2, blackPairingNumber: 1, result: expected, isManual: false },
    ]);
    expect(codes(input)).not.toContain("ASYMMETRIC_RESULT");
  });
});

describe("TRF import — byes, main form and alternative form", () => {
  // 3 players: 1-2 decisive, player 3 has the bye. TRF16: H half-point bye,
  // F full-point bye, U pairing-allocated bye (1 point), Z zero-point bye.
  const cases = [
    ["H", GameResult.HALF_POINT_BYE],
    ["F", GameResult.BYE],
    ["U", GameResult.BYE],
    ["Z", GameResult.ZERO_POINT_BYE],
    ["+", GameResult.BYE],
    ["-", GameResult.ZERO_POINT_BYE],
  ] as const;
  for (const [form, slot] of [
    ["main form 0000 - X", bye],
    ["alternative form (blank opponent)", alt],
  ] as const) {
    it.each(cases)(`${form}: %s → %s`, (code, expected) => {
      const input = ok(
        file([
          row(1, "Alpha", { slots: [g(2, "w", "1")] }),
          row(2, "Beta", { slots: [g(1, "b", "0")] }),
          row(3, "Gamma", { slots: [slot(code)] }),
        ]),
      );
      const round = input.rounds[0]!;
      expect(round.pairings).toHaveLength(2);
      expect(round.pairings[1]).toEqual({ boardNumber: 2, whitePairingNumber: 3, blackPairingNumber: null, result: expected, isManual: false });
      // every player has an entry: the round is complete
      expect(round.status).toBe(RoundStatus.COMPLETED);
      expect(codes(input).includes("BARE_DASH_AS_WITHDRAWAL")).toBe(code === "-");
    });
  }

  it("the full-point bye F keeps the point the source event awarded: the tournament is complete", () => {
    const input = ok(
      file(
        [
          row(1, "Alpha", { points: "1.0", slots: [g(2, "w", "1")] }),
          row(2, "Beta", { slots: [g(1, "b", "0")] }),
          row(3, "Gamma", { points: "1.0", slots: [bye("F")] }),
        ],
        ["XXR 1"],
      ),
    );
    expect(input.inferredStatus).toBe(TournamentStatus.COMPLETED);
    expect(input.rounds[0]!.pairings.find((p) => p.whitePairingNumber === 3)!.result).toBe(GameResult.BYE);
  });

  it("a requested half-point bye in round 2 and a zero-point bye (withdrawn) in round 3 of one player", () => {
    const input = ok(
      file([
        row(1, "Alpha", { slots: [g(2, "w", "1"), bye("H"), bye("Z")] }),
        row(2, "Beta", { slots: [g(1, "b", "0"), bye("U"), bye("U")] }),
      ]),
    );
    expect(input.rounds.map((r) => r.pairings.map((p) => p.result))).toEqual([
      [GameResult.WHITE_WIN],
      [GameResult.HALF_POINT_BYE, GameResult.BYE],
      [GameResult.ZERO_POINT_BYE, GameResult.BYE],
    ]);
  });

  it("the same player with a bye twice in one tournament is imported as two byes, not merged", () => {
    const input = ok(file([row(1, "Alpha", { slots: [bye("U"), bye("U")] }), row(2, "Beta", { slots: [bye("Z"), bye("Z")] })]));
    expect(input.rounds).toHaveLength(2);
    for (const r of input.rounds) expect(r.pairings.map((p) => p.whitePairingNumber)).toEqual([1, 2]);
  });
});

describe("TRF import — the two rows of a game disagree", () => {
  it("both players claim the win: one game, the lower number's claim, ASYMMETRIC_RESULT names both", () => {
    const input = ok(file([row(1, "Alpha", { slots: [g(2, "w", "1")] }), row(2, "Beta", { slots: [g(1, "b", "1")] })]));
    expect(input.rounds[0]!.pairings).toHaveLength(1);
    expect(input.rounds[0]!.pairings[0]!.result).toBe(GameResult.WHITE_WIN);
    const w = input.warnings.find((x) => x.code === "ASYMMETRIC_RESULT")!;
    expect(w.context).toMatchObject({ round: 1, lower: { pairingNumber: 1 }, higher: { pairingNumber: 2 } });
  });

  it("a played draw against an unplayed draw is a real disagreement", () => {
    const input = ok(file([row(1, "Alpha", { slots: [g(2, "w", "=")] }), row(2, "Beta", { slots: [g(1, "b", "D")] })]));
    expect(codes(input)).toContain("ASYMMETRIC_RESULT");
    expect(input.rounds[0]!.pairings[0]!.result).toBe(GameResult.DRAW);
  });

  it("a forfeit win against a played loss disagrees (rated vs not rated)", () => {
    const input = ok(file([row(1, "Alpha", { slots: [g(2, "w", "+")] }), row(2, "Beta", { slots: [g(1, "b", "0")] })]));
    expect(codes(input)).toContain("ASYMMETRIC_RESULT");
  });

  it("only the higher number reports the game: its colours and result are used", () => {
    const input = ok(file([row(1, "Alpha"), row(2, "Beta", { slots: [g(1, "w", "=")] })]));
    expect(input.rounds[0]!.pairings[0]).toMatchObject({ whitePairingNumber: 2, blackPairingNumber: 1, result: GameResult.DRAW });
    expect(input.rounds[0]!.status).toBe(RoundStatus.COMPLETED);
  });
});

// ─────────────────────────────────────────────────────────── malformed lines

describe("TRF import — malformed, truncated and wrong-column lines", () => {
  it("an empty file is refused at the parse stage", () => {
    const r = normalizeTrfText("", OPTS);
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.stage).toBe("parse");
  });

  it("a file of blank lines and spaces is refused at the parse stage", () => {
    const r = normalizeTrfText("\n  \r\n\t\n", OPTS);
    expect(r.ok === false && r.stage).toBe("parse");
  });

  it("a header without any 001 line: no players", () => {
    const r = normalizeTrfText(HEAD.join("\n"), OPTS);
    expect(r).toMatchObject({ ok: false, stage: "structure", code: "EMPTY_PLAYERS" });
  });

  it("a team record (310) refuses the file: team tournaments are not imported via TRF", () => {
    const team = "310   1 Crafted Team A                    CTA                   0.0    0.0   1    1    2";
    const r = normalizeTrfText(file([row(1, "Alpha"), row(2, "Beta")], [team]), OPTS);
    expect(r).toMatchObject({ ok: false, stage: "structure", code: "TEAM_TOURNAMENT" });
  });

  it.each(["Individual: Knock-out", "Knockout", "Single elimination", "Double-Elim", "Bracket"])(
    "092 %s refuses the file (TRF cannot carry a bracket)",
    (type) => {
      const text = ["012 Cup", `092 ${type}`, row(1, "Alpha"), row(2, "Beta")].join("\n");
      expect(normalizeTrfText(text, OPTS)).toMatchObject({ ok: false, code: "KNOCKOUT_TOURNAMENT" });
    },
  );

  it("two 001 lines with the same pairing number are refused: the games cannot be told apart", () => {
    const r = normalizeTrfText(
      file([row(1, "Alpha", { slots: [g(2, "w", "1")] }), row(2, "Beta", { slots: [g(1, "b", "0")] }), row(1, "Alpha Twin", { slots: [g(2, "w", "1")] })]),
      OPTS,
    );
    expect(r).toMatchObject({ ok: false, stage: "structure", code: "DUPLICATE_PAIRING_NUMBER" });
  });

  it("a line cut after the name: the player is imported without rating (MISSING_RATING)", () => {
    const input = ok(file(["001    1      Alpha", row(2, "Beta", { rating: 1800 })]));
    expect(input.players.map((p) => [p.name, p.ratingInternational])).toEqual([
      ["Alpha", 0],
      ["Beta", 1800],
    ]);
    expect(input.warnings.find((w) => w.code === "MISSING_RATING")!.context).toMatchObject({ pairingNumbers: [1] });
  });

  it("a slot cut before its result: the game is still read from the opponent's row", () => {
    const input = ok(file([row(1, "Alpha") + "     2 w", row(2, "Beta", { slots: [g(1, "b", "0")] })]));
    expect(input.rounds[0]!.pairings).toEqual([
      { boardNumber: 1, whitePairingNumber: 1, blackPairingNumber: 2, result: GameResult.WHITE_WIN, isManual: false },
    ]);
  });

  it("an unknown result code is named in a warning (UNREADABLE_RESULT) with its line, never dropped silently", () => {
    const input = ok(file([row(1, "Alpha", { slots: [g(2, "w", "X")] }), row(2, "Beta", { slots: [g(1, "b", "0")] })]));
    const w = input.warnings.filter((x) => x.code === "UNREADABLE_RESULT");
    expect(w).toHaveLength(1);
    // line 4: three header lines, then player 1
    expect(w[0]!.context).toMatchObject({ line: 4 });
    // the opponent's row still carries the game
    expect(input.rounds[0]!.pairings[0]!.result).toBe(GameResult.WHITE_WIN);
  });

  it("an unknown colour code is named too", () => {
    const input = ok(file([row(1, "Alpha", { slots: [g(2, "x", "1")] }), row(2, "Beta", { slots: [g(1, "b", "0")] })]));
    expect(codes(input)).toContain("UNREADABLE_RESULT");
  });

  it("both rows of a game unreadable: no game, the round stays incomplete, two warnings", () => {
    const input = ok(file([row(1, "Alpha", { slots: [g(2, "w", "?")] }), row(2, "Beta", { slots: [g(1, "b", "?")] })]));
    expect(input.rounds).toEqual([]);
    expect(codes(input).filter((c) => c === "UNREADABLE_RESULT")).toHaveLength(2);
    expect(input.inferredStatus).toBe(TournamentStatus.SETUP);
  });

  it("an opponent number nobody has: UNKNOWN_OPPONENT, the slot is skipped", () => {
    const input = ok(file([row(1, "Alpha", { slots: [g(99, "w", "1")] }), row(2, "Beta", { slots: [bye("U")] })]));
    expect(input.warnings.find((w) => w.code === "UNKNOWN_OPPONENT")!.context).toEqual({ pairingNumber: 1, round: 1, opponentId: 99 });
    expect(input.rounds[0]!.pairings.map((p) => p.whitePairingNumber)).toEqual([2]);
    expect(input.rounds[0]!.status).toBe(RoundStatus.IN_PROGRESS);
  });

  it("a player paired against himself is not imported as a game against himself", () => {
    const input = ok(file([row(1, "Alpha", { slots: [g(1, "w", "1")] }), row(2, "Beta", { slots: [bye("U")] })]));
    for (const p of input.rounds.flatMap((r) => r.pairings)) {
      expect(p.whitePairingNumber).not.toBe(p.blackPairingNumber);
    }
    expect(codes(input)).toContain("UNKNOWN_OPPONENT");
  });

  it("a player with pairing number 0 is skipped with MISSING_RANK", () => {
    const input = ok(file([row(0, "Nobody"), row(1, "Alpha"), row(2, "Beta")]));
    expect(input.players.map((p) => p.name)).toEqual(["Alpha", "Beta"]);
    expect(codes(input)).toContain("MISSING_RANK");
  });

  it("an empty slot between two rounds (not paired in round 2): rounds 1 and 3 stay rounds 1 and 3", () => {
    const input = ok(
      file([
        row(1, "Alpha", { slots: [g(2, "w", "1"), empty, g(2, "b", "=")] }),
        row(2, "Beta", { slots: [g(1, "b", "0"), empty, g(1, "w", "=")] }),
      ]),
    );
    expect(input.rounds.map((r) => r.roundNumber)).toEqual([1, 3]);
    // the tournament must hold every imported round number
    expect(input.tournament.rounds).toBeGreaterThanOrEqual(3);
  });

  it("a malformed rating (letters) is no rating: MISSING_RATING", () => {
    const line = row(1, "Alpha").split("");
    "ab12".split("").forEach((c, i) => (line[48 + i] = c));
    const input = ok(file([line.join(""), row(2, "Beta", { rating: 1500 })]));
    expect(input.players[0]!.ratingInternational).toBe(0);
    expect(codes(input)).toContain("MISSING_RATING");
  });
});

// ─────────────────────────────────────────────────────────── encodings and line endings

describe("TRF import — line endings, BOM and encodings", () => {
  const players = [
    row(1, "Alpha", { rating: 2100, birth: "1990/05/17", slots: [g(2, "w", "1"), alt("H")] }),
    row(2, "Beta", { rating: 2000, slots: [g(1, "b", "0"), alt("U")] }),
  ];

  it("CRLF line endings import exactly like LF (alt-form byes in the last slot included)", () => {
    const lf = ok(file(players, ["XXR 2"]));
    const crlf = ok(file(players, ["XXR 2"]).replace(/\n/g, "\r\n"));
    expect(crlf).toEqual(lf);
    expect(crlf.rounds[1]!.pairings.map((p) => p.result)).toEqual([GameResult.HALF_POINT_BYE, GameResult.BYE]);
  });

  it("old Mac CR-only lines are not TRF lines: refused or empty, never half-read players", () => {
    const r = normalizeTrfText(file(players).replace(/\n/g, "\r"), OPTS);
    if (r.ok) expect(r.input.players.length).toBeLessThanOrEqual(1);
    else expect(r.ok).toBe(false);
  });

  it("a UTF-8 BOM before 012 does not end up in the tournament name", () => {
    const input = ok("﻿" + file(players));
    expect(input.tournament.name).toBe("Arbiter Cup 2026");
  });

  it("birth dates in columns 70-79 keep their first year digit", () => {
    const input = ok(file(players));
    expect(input.players[0]!.birthDate).toBe("1990-05-17");
  });

  it("umlauts in a UTF-8 file: names intact, the rating column still aligned", () => {
    const input = ok(file([row(1, "Müller, Jörg", { rating: 2105 }), row(2, "Weiß, Änne", { rating: 1999 })]));
    expect(input.players.map((p) => [p.name, p.ratingInternational])).toEqual([
      ["Müller, Jörg", 2105],
      ["Weiß, Änne", 1999],
    ]);
    expect(codes(input)).not.toContain("DUPLICATE_NAME");
  });

  it("a Windows-1252 file (Swiss-Manager) decoded by decodeTrfBytes: names intact, columns aligned", () => {
    const text = file([row(1, "Müller, Jörg", { rating: 2105 }), row(2, "Weiß, Änne", { rating: 1999 })]).replace(/\n/g, "\r\n");
    const bytes = Uint8Array.from(text, (ch) => {
      const cp1252: Record<string, number> = { ü: 0xfc, ö: 0xf6, ß: 0xdf, Ä: 0xc4 };
      return cp1252[ch] ?? ch.charCodeAt(0);
    });
    const input = ok(decodeTrfBytes(bytes));
    expect(input.players.map((p) => [p.name, p.ratingInternational])).toEqual([
      ["Müller, Jörg", 2105],
      ["Weiß, Änne", 1999],
    ]);
  });

  it("a 33-character name fills the name field without shifting the rating", () => {
    const name = "Abcdefghij Klmnopqrst Uvwxyzabcde";
    expect(name).toHaveLength(33);
    const input = ok(file([row(1, name, { rating: 2222 }), row(2, "Beta", { rating: 1111 })]));
    expect(input.players[0]).toMatchObject({ name, ratingInternational: 2222 });
  });

  it("a right-to-left name survives the import unchanged", () => {
    const input = ok(file([row(1, "محمد علي", { rating: 1700 }), row(2, "Beta")]));
    expect(input.players[0]).toMatchObject({ name: "محمد علي", ratingInternational: 1700 });
  });

  it("an empty name is imported as an empty name, not shifted from the next field", () => {
    const input = ok(file([row(1, "", { rating: 1500, fed: "GER" }), row(2, "Beta")]));
    expect(input.players[0]).toMatchObject({ name: "", ratingInternational: 1500, federation: "GER" });
  });
});

describe("decodeTrfBytes", () => {
  it("valid UTF-8 is read as UTF-8", () => {
    expect(decodeTrfBytes(new TextEncoder().encode("Müller"))).toBe("Müller");
  });

  it("a UTF-8 BOM is dropped", () => {
    expect(decodeTrfBytes(Uint8Array.from([0xef, 0xbb, 0xbf, 0x41]))).toBe("A");
  });

  it("a lone 0xFC (Windows-1252 ü) is read as ü, not U+FFFD", () => {
    expect(decodeTrfBytes(Uint8Array.from([0x4d, 0xfc, 0x6c]))).toBe("Mül");
  });

  it("a UTF-16LE file with its BOM (Notepad \"Unicode\") is read as UTF-16, not as Windows-1252 bytes", () => {
    const body = "001    1 Müller";
    const bytes = new Uint8Array(2 + body.length * 2);
    bytes[0] = 0xff;
    bytes[1] = 0xfe;
    for (let i = 0; i < body.length; i++) bytes[2 + i * 2] = body.charCodeAt(i);
    expect(decodeTrfBytes(bytes)).toBe(body);
  });

  it("a UTF-16BE file with its BOM is read as UTF-16", () => {
    const body = "Weiß";
    const bytes = new Uint8Array(2 + body.length * 2);
    bytes[0] = 0xfe;
    bytes[1] = 0xff;
    for (let i = 0; i < body.length; i++) bytes[3 + i * 2] = body.charCodeAt(i);
    expect(decodeTrfBytes(bytes)).toBe(body);
  });

  it("0x80 is the euro sign of Windows-1252", () => {
    expect(decodeTrfBytes(Uint8Array.from([0x80]))).toBe("€");
  });

  it("plain ASCII is unchanged and one character per byte", () => {
    const s = "001    1      Alpha";
    expect(decodeTrfBytes(new TextEncoder().encode(s))).toBe(s);
  });

  it("an empty upload is an empty string", () => {
    expect(decodeTrfBytes(new Uint8Array())).toBe("");
  });
});

// ─────────────────────────────────────────────────────────── XX extension lines and records not imported

describe("TRF import — XX extension lines and records the import does not carry", () => {
  const two = [row(1, "Alpha", { rating: 2000, slots: [g(2, "w", "1")] }), row(2, "Beta", { rating: 1900, slots: [g(1, "b", "0")] })];

  it("XXR sets the planned rounds: a 1-of-9 file is in progress with ROUND_COUNT_MISMATCH", () => {
    const input = ok(file(two, ["XXR 9"]));
    expect(input.inferredStatus).toBe(TournamentStatus.IN_PROGRESS);
    expect(input.warnings.find((w) => w.code === "ROUND_COUNT_MISMATCH")!.context).toEqual({ declared: 9, actual: 1 });
  });

  it("XXC (JaVaFo initial colour) is accepted without changing players or games", () => {
    const plain = ok(file(two));
    const withXxc = ok(file(two, ["XXC white1"]));
    expect(withXxc.players).toEqual(plain.players);
    expect(withXxc.rounds).toEqual(plain.rounds);
  });

  it("XXA acceleration lines (JaVaFo) never become a national rating", () => {
    // 10 rounds of virtual points, 1.0 in every round (columns 9+5k)
    const xxa = (pn: number) => "XXA " + String(pn).padStart(4) + Array.from({ length: 10 }, () => "  1.0").join("");
    const input = ok(file(two, []).concat("\n", [xxa(1), xxa(2)].join("\n")));
    expect(input.players.map((p) => p.ratingNational)).toEqual([0, 0]);
  });

  it("a real national rating line (GER) after the players is read as the national rating", () => {
    const ger = "GER    1      Alpha                             1850";
    const input = ok(file(two).concat("\n", ger));
    expect(input.players[0]!.ratingNational).toBe(1850);
  });

  it("a 250 acceleration record is named (DROPPED_ACCELERATION), not dropped silently", () => {
    const input = ok(file(two, ["250    1.0  0.0   1   2    1    2"]));
    expect(codes(input)).toContain("DROPPED_ACCELERATION");
  });

  it("a 260 prohibited pairing is named (DROPPED_PROHIBITED_PAIRING) with its players", () => {
    const input = ok(file(two, ["260   1   9    1    2"]));
    const w = input.warnings.find((x) => x.code === "DROPPED_PROHIBITED_PAIRING")!;
    expect(w.context).toMatchObject({ count: 1, playerIds: [[1, 2]] });
  });

  it("a 240 bye record for the next round is named (DROPPED_BYE_TABLE_ENTRY) with type, round and players", () => {
    const input = ok(file(two, ["240 H   2    1    2"]));
    const w = input.warnings.find((x) => x.code === "DROPPED_BYE_TABLE_ENTRY")!;
    expect(w.context).toEqual({ byes: [{ type: "H", round: 2, playerIds: [1, 2] }] });
  });

  it("a plain file carries none of the DROPPED_* warnings", () => {
    expect(codes(ok(file(two))).filter((c) => c.startsWith("DROPPED_"))).toEqual([]);
  });

  it("unknown tags (e.g. 013 team line of TRF26 headers) do not stop the import", () => {
    const input = ok(file(two, ["013 something a producer wrote"]));
    expect(input.players).toHaveLength(2);
  });
});

// ─────────────────────────────────────────────────────────── whole tournaments

describe("TRF import — whole small tournaments worked by hand", () => {
  it("3 players, 3 rounds, one bye per round: every round complete, the tournament completed", () => {
    // R1: 1-2 1-0, 3 bye. R2: 3-1 ½, 2 bye. R3: 2-3 0-1, 1 bye.
    const input = ok(
      file(
        [
          row(1, "Alpha", { slots: [g(2, "w", "1"), g(3, "b", "="), bye("U")] }),
          row(2, "Beta", { slots: [g(1, "b", "0"), bye("U"), g(3, "w", "0")] }),
          row(3, "Gamma", { slots: [bye("U"), g(1, "w", "="), g(2, "b", "1")] }),
        ],
        ["XXR 3"],
      ),
    );
    expect(input.rounds.map((r) => r.status)).toEqual([RoundStatus.COMPLETED, RoundStatus.COMPLETED, RoundStatus.COMPLETED]);
    expect(input.inferredStatus).toBe(TournamentStatus.COMPLETED);
    // every player seated exactly once per round
    for (const r of input.rounds) {
      const seated = r.pairings.flatMap((p) => [p.whitePairingNumber, p.blackPairingNumber]).filter((x) => x !== null);
      expect(seated.sort()).toEqual([1, 2, 3]);
    }
    // round 3 has 3 players and 3 rounds = a single round robin by count, but 092 says Swiss
    expect(input.tournament.type).toBe("SWISS");
  });

  it("without 092, 4 players and XXR 3 read as a round robin (n-1 rounds)", () => {
    const text = [
      "012 Club RR",
      "XXR 3",
      row(1, "A", { slots: [g(4, "w", "1"), g(3, "w", "1"), g(2, "w", "1")] }),
      row(2, "B", { slots: [g(3, "w", "="), g(4, "b", "="), g(1, "b", "0")] }),
      row(3, "C", { slots: [g(2, "b", "="), g(1, "b", "0"), g(4, "w", "1")] }),
      row(4, "D", { slots: [g(1, "b", "0"), g(2, "w", "="), g(3, "b", "0")] }),
    ].join("\n");
    const input = ok(text);
    expect(input.tournament.type).toBe("ROUND_ROBIN");
    expect(input.rounds.every((r) => r.pairings.length === 2)).toBe(true);
    // scores by hand: A 3, B ½+½+0, C ½+0+1, D 0+½+0
    const score = new Map<number, number>();
    const add = (pn: number, v: number) => score.set(pn, (score.get(pn) ?? 0) + v);
    for (const p of input.rounds.flatMap((r) => r.pairings)) {
      const w = p.result === GameResult.WHITE_WIN ? 1 : p.result === GameResult.DRAW ? 0.5 : 0;
      add(p.whitePairingNumber, w);
      add(p.blackPairingNumber!, 1 - w);
    }
    expect([1, 2, 3, 4].map((pn) => score.get(pn))).toEqual([3, 1, 1.5, 0.5]);
  });

  it("typeOverride wins over the detected type", () => {
    // 2 players, 1 round declared: a single round robin by count
    const text = ["012 X", "XXR 1", row(1, "A", { slots: [g(2, "w", "1")] }), row(2, "B", { slots: [g(1, "b", "0")] })].join("\n");
    expect(ok(text).tournament.type).toBe("ROUND_ROBIN");
    expect(ok(text, { typeOverride: "SWISS" }).tournament.type).toBe("SWISS");
  });

  it("a single player with no games imports (SETUP), the tournament keeps one planned round", () => {
    const input = ok(file([row(1, "Solo")]));
    expect(input.players).toHaveLength(1);
    expect(input.rounds).toEqual([]);
    expect(input.inferredStatus).toBe(TournamentStatus.SETUP);
    expect(input.tournament.rounds).toBe(1);
  });

  it("no 012 line: the fallback name, then 'Imported Tournament'", () => {
    const body = [row(1, "A"), row(2, "B")].join("\n");
    expect(ok(body, { fallbackName: "  Vereinsturnier  " }).tournament.name).toBe("Vereinsturnier");
    expect(ok(body).tournament.name).toBe("Imported Tournament");
  });

  it("a paired round without any result yet (all slots open) does not exist in TRF: only played rounds count", () => {
    const input = ok(file([row(1, "A", { slots: [g(2, "w", "1")] }), row(2, "B", { slots: [g(1, "b", "0")] })], ["XXR 2"]));
    expect(input.rounds).toHaveLength(1);
    expect(input.tournament.rounds).toBe(1);
  });

  it("the rated flags of the options reach the tournament", () => {
    const input = ok(file([row(1, "A"), row(2, "B")]), { ratedFide: true, ratedNational: true });
    expect(input.tournament).toMatchObject({ ratedFide: true, ratedNational: true });
  });
});

// ─────────────────────────────────────────── decision D8 (6): both players lost

describe("decision: both players of a game lost, and a forfeit without colours", () => {
  it.each([
    ["w", "b"],
    ["b", "w"],
  ])("'0' / '0' (player 1 has %s): a double forfeit, nobody scores, BOTH_LOST names both", (c1, c2) => {
    const input = ok(file([row(1, "Alpha", { slots: [g(2, c1, "0")] }), row(2, "Beta", { slots: [g(1, c2, "0")] })]));
    expect(input.rounds[0]!.pairings).toHaveLength(1);
    expect(input.rounds[0]!.pairings[0]!.result).toBe(GameResult.DOUBLE_FORFEIT);
    const w = input.warnings.find((x) => x.code === "BOTH_LOST")!;
    expect(w.context).toEqual({ round: 1, pairingNumbers: [1, 2] });
    expect(codes(input)).not.toContain("ASYMMETRIC_RESULT");
  });

  it("'0' on one row only (the other row missing): the result that row reports, no BOTH_LOST", () => {
    const input = ok(file([row(1, "Alpha", { slots: [g(2, "w", "0")] }), row(2, "Beta")]));
    expect(input.rounds[0]!.pairings[0]!.result).toBe(GameResult.BLACK_WIN);
    expect(codes(input)).not.toContain("BOTH_LOST");
  });

  // No colour on either row (the game was not played): the pair is stored
  // with the lower number as Black (a forfeit gives no colour, so the slot
  // means nothing); the winner gets the point either way.
  it.each([
    ["+", "-", GameResult.BLACK_WIN_FORFEIT],
    ["-", "+", GameResult.WHITE_WIN_FORFEIT],
  ])("a forfeit with '-' as colour on both rows (%s / %s): player 1's result, no false ASYMMETRIC_RESULT", (c1, c2, expected) => {
    const input = ok(file([row(1, "Alpha", { slots: [g(2, "-", c1)] }), row(2, "Beta", { slots: [g(1, "-", c2)] })]));
    expect(input.rounds[0]!.pairings).toHaveLength(1);
    expect(input.rounds[0]!.pairings[0]).toMatchObject({ whitePairingNumber: 2, blackPairingNumber: 1, result: expected });
    expect(codes(input)).not.toContain("ASYMMETRIC_RESULT");
  });

  it("a forfeit with '-' on the lower row and a colour on the higher: the colour named decides who had White", () => {
    const input = ok(file([row(1, "Alpha", { slots: [g(2, "-", "+")] }), row(2, "Beta", { slots: [g(1, "w", "-")] })]));
    expect(input.rounds[0]!.pairings[0]).toMatchObject({ whitePairingNumber: 2, blackPairingNumber: 1, result: GameResult.BLACK_WIN_FORFEIT });
    expect(codes(input)).not.toContain("ASYMMETRIC_RESULT");
  });

  it("a forfeit with '-' colours whose rows really disagree ('+' / '+') still warns", () => {
    const input = ok(file([row(1, "Alpha", { slots: [g(2, "-", "+")] }), row(2, "Beta", { slots: [g(1, "-", "+")] })]));
    expect(codes(input)).toContain("ASYMMETRIC_RESULT");
  });
});

// ─────────────────────────────────── decision D8 (7): round robin from the games

describe("decision: a round robin is detected from the games", () => {
  const NO_TYPE = ["012 Arbiter Cup 2026", "042 2026/03/01"];
  const plain = (players: string[], extra: string[] = []) => [...NO_TYPE, ...extra, ...players].join("\n");
  // 4 players, Berger: R1 1-4 2-3, R2 4-3 1-2, R3 2-4 3-1.
  const berger = [
    row(1, "Alpha", { slots: [g(4, "w", "1"), g(2, "w", "="), g(3, "b", "0")] }),
    row(2, "Beta", { slots: [g(3, "w", "1"), g(1, "b", "="), g(4, "w", "1")] }),
    row(3, "Gamma", { slots: [g(2, "b", "0"), g(4, "b", "="), g(1, "w", "1")] }),
    row(4, "Delta", { slots: [g(1, "b", "0"), g(3, "w", "="), g(2, "b", "0")] }),
  ];

  it("no 092 line, everybody met everybody once → ROUND_ROBIN, no FORMAT_GUESSED", () => {
    const input = ok(plain(berger, ["XXR 3"]));
    expect(input.tournament.type).toBe("ROUND_ROBIN");
    expect(codes(input)).not.toContain("FORMAT_GUESSED");
  });

  it("no 092 line, 3 rounds declared for 4 players, only 2 played → SWISS with FORMAT_GUESSED", () => {
    const two = berger.map((r) => r.slice(0, 91 + 20).trimEnd());
    const input = ok(plain(two, ["XXR 3"]));
    expect(input.tournament.type).toBe("SWISS");
    expect(input.warnings.find((w) => w.code === "FORMAT_GUESSED")!.context).toMatchObject({ declaredRounds: 3, players: 4, type: "SWISS" });
  });

  it("the arbiter's choice (typeOverride) wins and silences the warning", () => {
    const two = berger.map((r) => r.slice(0, 91 + 20).trimEnd());
    const input = ok(plain(two, ["XXR 3"]), { typeOverride: "ROUND_ROBIN" });
    expect(input.tournament.type).toBe("ROUND_ROBIN");
    expect(codes(input)).not.toContain("FORMAT_GUESSED");
  });

  it("a 092 Swiss line decides even when the games are a complete round robin", () => {
    const input = ok(file(berger, ["XXR 3"]));
    expect(input.tournament.type).toBe("SWISS");
    expect(codes(input)).not.toContain("FORMAT_GUESSED");
  });
});
