// Arbiter cases for the FIDE TRF16 export (trf-export.ts, trf-missing-data.ts).
// Column positions follow FIDE C.04 Annex-2 (TRF16) for the 001 record:
//   1-3 "001", 5-8 start no., 10 sex, 11-13 title, 15-47 name, 49-52 rating,
//   54-56 federation, 58-68 FIDE id, 70-79 birth date, 81-84 points,
//   86-89 rank, then per round from col 92 a 10-wide block:
//   opponent 92-95, colour 97, result 99.
import { describe, expect, it } from "vitest";
import { parse } from "@echecs/trf";
import {
  assignTrfRanks,
  buildTrfExport,
  isTrfExportableStageSystem,
  renumberStageRounds,
  TrfExportNotSupportedError,
  TrfStageExportNotSupportedError,
  trfExportableStages,
  trfRequestedByePlayerIds,
  trfTypeForStageSystem,
  validFederation,
  type TrfPlayer,
  type TrfRound,
  type TrfTournamentData,
} from "../trf-export";
import { findTrfMissingData } from "../trf-missing-data";
import { trfToTournamentInput } from "@/lib/trf/transform";

const T = (over: Partial<TrfTournamentData> = {}): TrfTournamentData => ({
  name: "Vereinsmeisterschaft",
  city: "Stuttgart",
  federation: "GER",
  chiefArbiter: "Schiri, Sabine",
  deputyArbiter: null,
  dateFrom: new Date(Date.UTC(2026, 2, 15)),
  dateTo: new Date(Date.UTC(2026, 2, 17)),
  timeControl: "90+30",
  rounds: 3,
  remarks: null,
  ...over,
});

const P = (n: number, over: Partial<TrfPlayer> = {}): TrfPlayer => ({
  id: `p${n}`,
  name: `Spieler${n}, Vorname`,
  startingRank: n,
  title: null,
  ratingInternational: 1800 + n,
  fideId: String(4600000 + n),
  birthDate: new Date(Date.UTC(1990, 4, n)),
  federation: "GER",
  sex: "M",
  ...over,
});

type Pairing = TrfRound["pairings"][number];
const G = (w: string, b: string | null, result: string): Pairing => ({ whitePlayerId: w, blackPlayerId: b, result });
const R = (roundNumber: number, pairings: Pairing[], scheduled?: boolean): TrfRound => ({
  roundNumber,
  pairings,
  ...(scheduled !== undefined ? { scheduled } : {}),
});

const col = (line: string, from: number, to: number) => line.slice(from - 1, to);
const lines001 = (trf: string) => trf.split("\n").filter((l) => l.startsWith("001"));
const line001 = (trf: string, startNo: number) =>
  lines001(trf).find((l) => Number(col(l, 5, 8)) === startNo)!;
const roundBlock = (line: string, round: number) => {
  const start = 92 + (round - 1) * 10;
  return {
    opponent: col(line, start, start + 3),
    colour: col(line, start + 5, start + 5),
    result: col(line, start + 7, start + 7),
  };
};
const points = (line: string) => Number(col(line, 81, 84));
const rank = (line: string) => Number(col(line, 86, 89));

describe("001 record: columns per TRF16", () => {
  it("writes start number 12 right-justified in columns 5-8", () => {
    const players = Array.from({ length: 12 }, (_, i) => P(i + 1));
    const trf = buildTrfExport(T(), players, []);
    const l = line001(trf, 12);
    expect(col(l, 1, 8)).toBe("001   12");
  });

  it.each([
    ["GM", "GM "],
    ["WGM", "WGM"],
    ["CM", "CM "],
    ["WCM", "WCM"],
    ["AGM", "   "], // not a FIDE title code
    ["gm", "   "], // lower case is not accepted
    [null, "   "],
  ])("title %s → columns 11-13 %j", (title, cols) => {
    const trf = buildTrfExport(T(), [P(1, { title })], []);
    expect(col(line001(trf, 1), 11, 13)).toBe(cols);
  });

  it.each([
    ["M", "m"],
    ["m", "m"],
    ["F", "w"],
    ["W", "w"],
    [" f ", "w"],
    ["D", " "],
    ["X", " "],
    [null, " "],
  ])("sex %j → column 10 %j", (sex, c) => {
    const trf = buildTrfExport(T(), [P(1, { sex })], []);
    expect(col(line001(trf, 1), 10, 10)).toBe(c);
  });

  it("starts the name at column 15 and cuts a very long name to the 33 columns of the field", () => {
    const long = "Mustermann-Langname, Maximilian Alexander Friedrich";
    const trf = buildTrfExport(T(), [P(1, { name: long, ratingInternational: 2345 })], []);
    const l = line001(trf, 1);
    expect(col(l, 15, 47)).toBe("Mustermann-Langname,Maximilian Al");
    // The rating is not pushed out of its columns by the long name.
    expect(col(l, 49, 52)).toBe("2345");
  });

  it("folds umlauts and ß in names to ASCII, keeping the Last,First form", () => {
    const trf = buildTrfExport(T(), [P(1, { name: "  Größer ,  Jürgen  " })], []);
    expect(col(line001(trf, 1), 15, 47).trimEnd()).toBe("Groesser,Juergen");
  });

  it("strips other diacritics: Dvořák, Antonín → Dvorak,Antonin", () => {
    const trf = buildTrfExport(T(), [P(1, { name: "Dvořák, Antonín" })], []);
    expect(col(line001(trf, 1), 15, 47).trimEnd()).toBe("Dvorak,Antonin");
  });

  it.each([
    [2850, "2850"],
    [1400, "1400"],
    [1399, "    "], // below the FIDE floor: blank
    [0, "    "],
  ])("rating %i → columns 49-52 %j", (rating, c) => {
    const trf = buildTrfExport(T(), [P(1, { ratingInternational: rating })], []);
    expect(col(line001(trf, 1), 49, 52)).toBe(c);
  });

  it.each([
    ["GER", "GER"],
    ["aut", "AUT"],
    [" sui ", "SUI"],
    ["DE", "   "],
    ["Germany", "   "],
    ["G3R", "   "],
    [null, "   "],
  ])("federation %j → columns 54-56 %j", (fed, c) => {
    const trf = buildTrfExport(T(), [P(1, { federation: fed })], []);
    expect(col(line001(trf, 1), 54, 56)).toBe(c);
  });

  it("FIDE id right-justified in 58-68, birth date in 70-79", () => {
    const trf = buildTrfExport(T(), [P(1, { fideId: "24100099", birthDate: new Date(Date.UTC(2008, 10, 9)) })], []);
    const l = line001(trf, 1);
    expect(col(l, 58, 68)).toBe("   24100099");
    expect(col(l, 69, 69)).toBe(" ");
    expect(col(l, 70, 79)).toBe("2008/11/09");
    expect(col(l, 80, 80)).toBe(" ");
  });

  it("a birth date on 31 December stays in its year (UTC, no off-by-one)", () => {
    const trf = buildTrfExport(T(), [P(1, { birthDate: new Date(Date.UTC(1999, 11, 31)) })], []);
    expect(col(line001(trf, 1), 70, 79)).toBe("1999/12/31");
  });

  it("points (81-84) and rank (86-89) for 2.5 points, first place", () => {
    const players = [P(1), P(2)];
    const rounds = [
      R(1, [G("p1", "p2", "WHITE_WIN")]),
      R(2, [G("p2", "p1", "BLACK_WIN")]),
      R(3, [G("p1", "p2", "DRAW")]),
    ];
    const l = line001(buildTrfExport(T(), players, rounds), 1);
    expect(col(l, 81, 84)).toBe(" 2.5");
    expect(col(l, 86, 89)).toBe("   1");
  });

  it("round blocks start at column 92, ten columns apart", () => {
    const players = [P(1), P(2), P(3)];
    const rounds = [
      R(1, [G("p1", "p2", "WHITE_WIN"), G("p3", null, "BYE")]),
      R(2, [G("p3", "p1", "DRAW"), G("p2", null, "HALF_POINT_BYE")]),
    ];
    const l = line001(buildTrfExport(T(), players, rounds), 1);
    expect(roundBlock(l, 1)).toEqual({ opponent: "   2", colour: "w", result: "1" });
    expect(roundBlock(l, 2)).toEqual({ opponent: "   3", colour: "b", result: "=" });
    const l2 = line001(buildTrfExport(T(), players, rounds), 2);
    expect(roundBlock(l2, 2)).toEqual({ opponent: "0000", colour: "-", result: "H" });
  });
});

describe("results per player and colour", () => {
  it.each([
    // result, white code, black code, white points, black points
    ["WHITE_WIN", "1", "0", 1, 0],
    ["BLACK_WIN", "0", "1", 0, 1],
    ["DRAW", "=", "=", 0.5, 0.5],
    ["WHITE_WIN_FORFEIT", "+", "-", 1, 0],
    ["BLACK_WIN_FORFEIT", "-", "+", 0, 1],
    ["DOUBLE_FORFEIT", "-", "-", 0, 0],
    ["DRAW_FORFEIT", "D", "D", 0.5, 0.5],
  ])("%s: white %s / black %s", (result, wc, bc, wp, bp) => {
    const trf = buildTrfExport(T({ rounds: 1 }), [P(1), P(2)], [R(1, [G("p2", "p1", result)])]);
    // p2 has white here (start no. 2), p1 black.
    const white = line001(trf, 2);
    const black = line001(trf, 1);
    expect(roundBlock(white, 1)).toEqual({ opponent: "   1", colour: "w", result: wc });
    expect(roundBlock(black, 1)).toEqual({ opponent: "   2", colour: "b", result: bc });
    expect(points(white)).toBe(wp);
    expect(points(black)).toBe(bp);
  });

  it.each([
    ["BYE", "U", 1], // the round's one unrequested full-point bye = pairing-allocated (TRF16 "U")
    ["HALF_POINT_BYE", "H", 0.5],
    ["ZERO_POINT_BYE", "Z", 0],
  ])("bye %s → 0000 - %s, %f points", (result, code, pts) => {
    const trf = buildTrfExport(T({ rounds: 1 }), [P(1)], [R(1, [G("p1", null, result)])]);
    const l = line001(trf, 1);
    expect(roundBlock(l, 1)).toEqual({ opponent: "0000", colour: "-", result: code });
    expect(points(l)).toBe(pts);
  });

  it("a player not in a round's pairings gets 0000 - Z and no point", () => {
    const trf = buildTrfExport(T({ rounds: 1 }), [P(1), P(2), P(3)], [R(1, [G("p1", "p2", "DRAW")])]);
    const l = line001(trf, 3);
    expect(roundBlock(l, 1)).toEqual({ opponent: "0000", colour: "-", result: "Z" });
    expect(points(l)).toBe(0);
  });
});

describe("header records", () => {
  it("062 counts the players written, 072 only those rated ≥ 1400", () => {
    const players = [P(1), P(2, { ratingInternational: 1399 }), P(3, { ratingInternational: 0 }), P(4, { active: false })];
    const trf = buildTrfExport(T(), players, []);
    const lines = trf.split("\n");
    expect(lines).toContain("062 3"); // the never-paired withdrawn player is not written
    expect(lines).toContain("072 1");
    expect(lines).toContain("082 0");
  });

  it("132 holds one date per planned round; without a start date there is no 132 line", () => {
    const with5 = buildTrfExport(T({ rounds: 5 }), [P(1)], []);
    const l132 = with5.split("\n").find((l) => l.startsWith("132"))!;
    expect(l132.match(/26\/03\/15/g)).toHaveLength(5);
    const none = buildTrfExport(T({ dateFrom: null }), [P(1)], []);
    expect(none.split("\n").some((l) => l.startsWith("132"))).toBe(false);
    expect(none.split("\n").some((l) => l.startsWith("042"))).toBe(false);
  });

  it.each([
    ["ACTIVE", "YES"],
    ["REVOKED", "NO"],
    ["NONE", "NO"],
    [null, "NO"],
  ] as const)("FIDE mode %s → 005 stamp %s", (mode, stamp) => {
    const trf = buildTrfExport(T({ fideMode: mode }), [P(1)], []);
    expect(trf.split("\n")).toContain(`005 OpenPairing / FIDE-Mode: ${stamp}`);
  });

  it("the tournament name, city and arbiter are ASCII-folded", () => {
    const trf = buildTrfExport(T({ name: "Schachfreunde Göppingen Open", city: "Göppingen", chiefArbiter: "Weiß, Jörg" }), [P(1)], []);
    const lines = trf.split("\n");
    expect(lines).toContain("012 Schachfreunde Goeppingen Open");
    expect(lines).toContain("022 Goeppingen");
    expect(lines).toContain("102 Weiss, Joerg");
  });

  it("only #-prefixed remark lines become XXR records, folded to ASCII", () => {
    const trf = buildTrfExport(T({ remarks: "intern: nicht exportieren\n#Bedenkzeit: 90 Min. für 40 Züge\n  #eingerückt" }), [P(1)], []);
    const xxr = trf.split("\n").filter((l) => l.startsWith("XXR #"));
    expect(xxr).toEqual(["XXR #Bedenkzeit: 90 Min. fuer 40 Zuege", "XXR #eingerueckt"]);
    expect(trf).not.toContain("intern");
  });

  it("the whole file is ASCII, whatever the input", () => {
    const trf = buildTrfExport(
      T({ name: "Ünïcödé — Turnier ♞", city: "Zürich" }),
      [P(1, { name: "Šimůnek, Ľubomír" }), P(2, { name: "Øster, Åse" })],
      [R(1, [G("p1", "p2", "DRAW")])],
    );
    expect(/^[\x00-\x7F]*$/.test(trf)).toBe(true);
  });

  it("refuses team, knockout and WAM types", () => {
    for (const type of ["SWISS_TEAM", "RR_TEAM", "KNOCKOUT", "KNOCKOUT_TEAM", "WAM"]) {
      expect(() => buildTrfExport(T({ type }), [P(1)], [])).toThrow(TrfExportNotSupportedError);
    }
  });
});

describe("withdrawn players", () => {
  it("Swiss: a player withdrawn after round 2 keeps rounds 1-2 and a requested half-point bye before", () => {
    const players = [P(1), P(2), P(3, { active: false }), P(4)];
    const rounds = [
      R(1, [G("p1", "p2", "DRAW"), G("p3", null, "HALF_POINT_BYE"), G("p4", null, "BYE")]),
      R(2, [G("p3", "p1", "WHITE_WIN"), G("p2", "p4", "DRAW")]),
      R(3, [G("p1", "p4", "WHITE_WIN"), G("p2", null, "BYE")]),
    ];
    const l3 = line001(buildTrfExport(T(), players, rounds), 3);
    expect(roundBlock(l3, 1).result).toBe("H");
    expect(roundBlock(l3, 2)).toEqual({ opponent: "   1", colour: "w", result: "1" });
    expect(roundBlock(l3, 3)).toEqual({ opponent: "0000", colour: "-", result: "Z" });
    expect(points(l3)).toBe(1.5);
  });

  it("round robin: a forfeit loss in a scheduled round after the withdrawal stays a 0, the opponent keeps the +", () => {
    const players = [P(1), P(2), P(3, { active: false }), P(4)];
    const rounds = [
      R(1, [G("p1", "p4", "DRAW"), G("p2", "p3", "BLACK_WIN")], true),
      R(2, [G("p3", "p1", "DRAW"), G("p4", "p2", "WHITE_WIN")], true),
      R(3, [G("p1", "p2", "DRAW"), G("p4", "p3", "WHITE_WIN_FORFEIT")], true),
    ];
    const trf = buildTrfExport(T({ type: "ROUND_ROBIN" }), players, rounds);
    const l3 = line001(trf, 3);
    const l4 = line001(trf, 4);
    expect(roundBlock(l3, 3)).toEqual({ opponent: "   4", colour: "b", result: "-" });
    expect(roundBlock(l4, 3)).toEqual({ opponent: "   3", colour: "w", result: "+" });
    expect(points(l3)).toBe(1.5);
    expect(points(l4)).toBe(2.5);
  });

  it("round robin: a forfeit WIN after the withdrawal still counts (the winner came to the board)", () => {
    const players = [P(1), P(2, { active: false })];
    const rounds = [
      R(1, [G("p1", "p2", "DRAW")], true),
      R(2, [G("p2", "p1", "WHITE_WIN_FORFEIT")], true),
    ];
    const l2 = line001(buildTrfExport(T({ type: "ROUND_ROBIN", rounds: 2 }), players, rounds), 2);
    expect(roundBlock(l2, 2).result).toBe("+");
    expect(points(l2)).toBe(1.5);
  });

  it("round robin: a scheduled bye after the withdrawal credits nothing (H becomes Z)", () => {
    const players = [P(1), P(2, { active: false }), P(3)];
    const rounds = [
      R(1, [G("p1", "p2", "DRAW"), G("p3", null, "BYE")], true),
      R(2, [G("p3", "p1", "DRAW"), G("p2", null, "HALF_POINT_BYE")], true),
    ];
    const l2 = line001(buildTrfExport(T({ type: "ROUND_ROBIN", rounds: 2 }), players, rounds), 2);
    expect(roundBlock(l2, 2)).toEqual({ opponent: "0000", colour: "-", result: "Z" });
    expect(points(l2)).toBe(0.5);
  });

  it("Swiss rounds (paired one by one): a withdrawn player's forfeit win still counts", () => {
    const players = [P(1), P(2, { active: false })];
    const rounds = [R(1, [G("p1", "p2", "DRAW")]), R(2, [G("p2", "p1", "WHITE_WIN_FORFEIT")])];
    const l2 = line001(buildTrfExport(T({ rounds: 2 }), players, rounds), 2);
    expect(roundBlock(l2, 2).result).toBe("+");
    expect(points(l2)).toBe(1.5);
  });

  it("everybody withdrawn and nobody paired: an empty player section, no crash", () => {
    const trf = buildTrfExport(T(), [P(1, { active: false }), P(2, { active: false })], []);
    expect(lines001(trf)).toHaveLength(0);
    expect(trf.split("\n")).toContain("062 0");
  });

  it("pairing numbers stay dense 1..n when a withdrawn, never-paired player sits in the middle", () => {
    const players = [P(1), P(2, { active: false }), P(3)];
    const trf = buildTrfExport(T({ rounds: 1 }), players, [R(1, [G("p1", "p3", "WHITE_WIN")])]);
    const ls = lines001(trf);
    expect(ls.map((l) => Number(col(l, 5, 8)))).toEqual([1, 2]);
    expect(roundBlock(ls[0]!, 1).opponent).toBe("   2");
    expect(col(ls[1]!, 15, 47).trimEnd()).toBe("Spieler3,Vorname");
  });
});

// A seeded, deterministic Swiss-like tournament generator (mulberry32).
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GAME_RESULTS = ["WHITE_WIN", "BLACK_WIN", "DRAW", "WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT"] as const;
const BYES = ["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"] as const;
const W_PTS: Record<string, number> = { WHITE_WIN: 1, BLACK_WIN: 0, DRAW: 0.5, WHITE_WIN_FORFEIT: 1, BLACK_WIN_FORFEIT: 0, BYE: 1, HALF_POINT_BYE: 0.5, ZERO_POINT_BYE: 0 };

function randomTournament(seed: number, n: number, roundCount: number) {
  const rnd = mulberry32(seed);
  const players = Array.from({ length: n }, (_, i) => P(i + 1));
  const rounds: TrfRound[] = [];
  const expected = new Map<string, number>(players.map((p) => [p.id, 0]));
  for (let r = 1; r <= roundCount; r++) {
    const ids = players.map((p) => p.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    }
    const pairings: Pairing[] = [];
    for (let i = 0; i + 1 < ids.length; i += 2) {
      const result = GAME_RESULTS[Math.floor(rnd() * GAME_RESULTS.length)]!;
      pairings.push(G(ids[i]!, ids[i + 1]!, result));
      expected.set(ids[i]!, expected.get(ids[i]!)! + W_PTS[result]!);
      const blackPts = result === "DRAW" ? 0.5 : 1 - W_PTS[result]!;
      expected.set(ids[i + 1]!, expected.get(ids[i + 1]!)! + blackPts);
    }
    if (ids.length % 2 === 1) {
      const bye = BYES[Math.floor(rnd() * BYES.length)]!;
      const id = ids[ids.length - 1]!;
      pairings.push(G(id, null, bye));
      expected.set(id, expected.get(id)! + W_PTS[bye]!);
    }
    rounds.push(R(r, pairings));
  }
  return { players, rounds, expected };
}

describe("seeded tournaments: invariants of the written file", () => {
  const cases = [
    [1, 2, 1],
    [2, 3, 3],
    [3, 7, 5],
    [4, 10, 7],
    [5, 15, 9],
    [6, 1, 2],
    [7, 31, 11],
  ] as const;

  it.each(cases)("seed %i, %i players, %i rounds: points column = the hand-summed points", (seed, n, rounds) => {
    const t = randomTournament(seed, n, rounds);
    const trf = buildTrfExport(T({ rounds }), t.players, t.rounds);
    for (const p of t.players) {
      expect(points(line001(trf, p.startingRank))).toBe(t.expected.get(p.id));
    }
  });

  it.each(cases)("seed %i, %i players, %i rounds: every game is written on both lines, mirrored", (seed, n, rounds) => {
    const t = randomTournament(seed, n, rounds);
    const trf = buildTrfExport(T({ rounds }), t.players, t.rounds);
    const mirror: Record<string, string> = { "1": "0", "0": "1", "=": "=", "+": "-", "-": "+" };
    for (let r = 1; r <= rounds; r++) {
      for (const l of lines001(trf)) {
        const me = Number(col(l, 5, 8));
        const b = roundBlock(l, r);
        if (b.opponent === "0000") continue;
        const other = roundBlock(line001(trf, Number(b.opponent)), r);
        expect(Number(other.opponent)).toBe(me);
        expect(other.colour).toBe(b.colour === "w" ? "b" : "w");
        expect(other.result).toBe(mirror[b.result]);
      }
    }
  });

  it.each(cases)("seed %i, %i players, %i rounds: ranks are 1..n, ordered by points without standings", (seed, n, rounds) => {
    const t = randomTournament(seed, n, rounds);
    const trf = buildTrfExport(T({ rounds }), t.players, t.rounds);
    const ls = lines001(trf);
    expect(ls.map(rank).sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i + 1));
    const byRank = [...ls].sort((a, b) => rank(a) - rank(b));
    for (let i = 1; i < byRank.length; i++) {
      expect(points(byRank[i - 1]!)).toBeGreaterThanOrEqual(points(byRank[i]!));
    }
  });

  it.each(cases)("seed %i, %i players, %i rounds: re-import gives back the same pairings and results", (seed, n, rounds) => {
    const t = randomTournament(seed, n, rounds);
    const trf = buildTrfExport(T({ rounds }), t.players, t.rounds);
    const parsed = parse(trf);
    expect(parsed).not.toBeNull();
    const input = trfToTournamentInput(parsed!);
    expect(input.players.map((p) => p.pairingNumber)).toEqual(t.players.map((p) => p.startingRank));
    const norm = (ps: { w: number; b: number | null; result: string }[]) =>
      ps.map((p) => `${p.w}-${p.b}-${p.result}`).sort();
    for (const round of t.rounds) {
      const back = input.rounds.find((r) => r.roundNumber === round.roundNumber)!;
      expect(norm(back.pairings.map((p) => ({ w: p.whitePairingNumber, b: p.blackPairingNumber, result: p.result })))).toEqual(
        norm(
          round.pairings.map((p) => ({
            w: Number(p.whitePlayerId.slice(1)),
            b: p.blackPlayerId ? Number(p.blackPlayerId.slice(1)) : null,
            result: p.result,
          })),
        ),
      );
      expect(back.status).toBe("COMPLETED");
    }
  });
});

describe("re-import of player data", () => {
  it("names, ratings, FIDE ids, federations and full birth dates survive export → import", () => {
    const players = [
      P(1, { name: "Kramnik, Vladimir", ratingInternational: 2753, fideId: "4101588", federation: "FID", birthDate: new Date(Date.UTC(1975, 5, 25)), title: "GM" }),
      P(2, { name: "Hou, Yifan", ratingInternational: 2633, fideId: "8602980", federation: "CHN", birthDate: new Date(Date.UTC(1994, 1, 27)), sex: "F", title: "GM" }),
    ];
    const input = trfToTournamentInput(parse(buildTrfExport(T(), players, []))!);
    expect(input.players.map((p) => [p.name, p.ratingInternational, p.fideId, p.federation])).toEqual([
      ["Kramnik,Vladimir", 2753, "4101588", "FID"],
      ["Hou,Yifan", 2633, "8602980", "CHN"],
    ]);
  });
});

describe("renumberStageRounds", () => {
  it("renumbers a stage's rounds 6, 9, 7 to 1, 2, 3 in play order, keeping the scheduled flag", () => {
    const out = renumberStageRounds([R(9, [], true), R(6, []), R(7, [], false)]);
    expect(out.map((r) => r.roundNumber)).toEqual([1, 2, 3]);
    expect(out.map((r) => r.scheduled)).toEqual([undefined, false, true]);
  });

  it("an empty stage stays empty", () => {
    expect(renumberStageRounds([])).toEqual([]);
  });

  it("a renumbered knockout-free stage exports its first game in round column 1", () => {
    const rounds = renumberStageRounds([R(6, [G("p1", "p2", "WHITE_WIN")])]);
    const l = line001(buildTrfExport(T({ rounds: 1 }), [P(1), P(2)], rounds), 1);
    expect(roundBlock(l, 1).opponent).toBe("   2");
  });
});

describe("stage gates", () => {
  it.each([
    ["SWISS", true],
    ["ROUND_ROBIN", true],
    ["KNOCKOUT", false],
    ["WAM", false],
    ["SWISS_TEAM", false],
    ["", false],
  ])("stage system %j exportable: %s", (system, ok) => {
    expect(isTrfExportableStageSystem(system)).toBe(ok);
    if (ok) expect(trfTypeForStageSystem(system)).toBe(system);
    else expect(() => trfTypeForStageSystem(system)).toThrow(TrfStageExportNotSupportedError);
  });

  it("a single-stage tournament offers no per-stage button", () => {
    expect(trfExportableStages([{ pairingSystem: "SWISS", isPlayoff: false }])).toEqual([]);
  });

  it("Swiss qualifier → playoff → knockout: only the qualifier is offered", () => {
    const stages = [
      { id: "s0", pairingSystem: "SWISS", isPlayoff: false },
      { id: "s1", pairingSystem: "ROUND_ROBIN", isPlayoff: true },
      { id: "s2", pairingSystem: "KNOCKOUT", isPlayoff: false },
    ];
    expect(trfExportableStages(stages).map((s) => s.id)).toEqual(["s0"]);
  });
});

describe("assignTrfRanks — edges", () => {
  const ps = [
    { id: "a", pairingNumber: 1, points: 3 },
    { id: "b", pairingNumber: 2, points: 3 },
    { id: "c", pairingNumber: 3, points: 1 },
    { id: "d", pairingNumber: 4, points: 2 },
  ];

  it("a rank of 0, a negative or a fractional rank counts as not listed", () => {
    const ranks = assignTrfRanks(ps, new Map([["a", 0], ["b", -1], ["c", 1.5], ["d", 1]]));
    expect(ranks.get(4)).toBe(1);
    // the rest by points, then start number: a (3), b (3), c (1)
    expect([ranks.get(1), ranks.get(2), ranks.get(3)]).toEqual([2, 3, 4]);
  });

  it("shared places: the unlisted player comes after the highest listed place", () => {
    const ranks = assignTrfRanks(ps, new Map([["a", 1], ["b", 1], ["c", 3]]));
    expect(ranks.get(4)).toBe(4);
  });

  it("no players → empty map", () => {
    expect(assignTrfRanks([], new Map()).size).toBe(0);
  });

  it("an empty standings map ranks everybody by points, ties by start number", () => {
    const ranks = assignTrfRanks(ps, new Map());
    expect([1, 2, 3, 4].map((n) => ranks.get(n))).toEqual([1, 2, 4, 3]);
  });
});

describe("validFederation", () => {
  it.each([
    ["GER", "GER"],
    ["ger", "GER"],
    ["  ned ", "NED"],
    ["", undefined],
    ["   ", undefined],
    ["DEU1", undefined],
    ["Ö", undefined],
    [null, undefined],
  ])("%j → %j", (raw, out) => {
    expect(validFederation(raw)).toBe(out);
  });
});

describe("findTrfMissingData", () => {
  it.each([
    ["4600001", false],
    [" 4600001 ", false],
    ["0", true],
    ["0000", true],
    ["", true],
    ["n/a", true],
    ["46-00001", true],
    [null, true],
  ])("FIDE id %j missing: %s", (fideId, missing) => {
    const r = findTrfMissingData([P(1, { fideId })], [], { fideRated: true });
    expect(r.counts.fideId).toBe(missing ? 1 : 0);
  });

  it("lists every missing field in display order, players by start number", () => {
    const players = [
      P(2, { birthDate: null, fideId: null, federation: "Deutschland" }),
      P(1, { federation: null }),
      P(3),
    ];
    const r = findTrfMissingData(players, [], { fideRated: true });
    expect(r.playerCount).toBe(3);
    expect(r.players.map((p) => [p.startingRank, p.missing])).toEqual([
      [1, ["federation"]],
      [2, ["birthDate", "fideId", "federation"]],
    ]);
    expect(r.counts).toEqual({ name: 0, birthDate: 1, fideId: 1, federation: 2 });
  });

  it("a withdrawn, never-paired player is not in the file and so not reported", () => {
    const r = findTrfMissingData([P(1), P(2, { active: false, fideId: null })], [], { fideRated: true });
    expect(r.playerCount).toBe(1);
    expect(r.players).toEqual([]);
  });

  it("a withdrawn player who played is reported", () => {
    const r = findTrfMissingData(
      [P(1), P(2, { active: false, fideId: null })],
      [R(1, [G("p1", "p2", "DRAW")])],
      { fideRated: true },
    );
    expect(r.players.map((p) => p.id)).toEqual(["p2"]);
  });

  it("a tournament that is not FIDE-rated reports nobody, but still counts the players", () => {
    const r = findTrfMissingData([P(1, { fideId: null, birthDate: null })], [], { fideRated: false });
    expect(r).toEqual({ fideRated: false, playerCount: 1, counts: { name: 0, birthDate: 0, fideId: 0, federation: 0 }, players: [] });
  });
});

// TRF16 (C.04 Annex 2, col. 99, "Bye"): "H half-point-bye", "F full-point-bye",
// "U pairing-allocated bye — At most once for round (U for player unpaired by
// the system)", "Z zero-point-bye". https://www.fide.com/FIDE/handbook/C04Annex2_TRF16.pdf
describe("bye codes of the FIDE export: U for the system's bye, F / H / Z for the others", () => {
  const withRequested = (round: TrfRound, ids: string[]): TrfRound => ({ ...round, requestedByePlayerIds: ids });
  const result = (trf: string, startNo: number, round = 1) => roundBlock(line001(trf, startNo), round).result;

  it("odd field of 3: the engine's bye is '0000 - U', 1 point", () => {
    const trf = buildTrfExport(T({ rounds: 1 }), [P(1), P(2), P(3)], [R(1, [G("p1", "p2", "DRAW"), G("p3", null, "BYE")])]);
    expect(roundBlock(line001(trf, 3), 1)).toEqual({ opponent: "0000", colour: "-", result: "U" });
    expect(points(line001(trf, 3))).toBe(1);
  });

  it("a requested full-point bye is 'F', not 'U'", () => {
    const trf = buildTrfExport(
      T({ rounds: 1 }),
      [P(1), P(2), P(3)],
      [withRequested(R(1, [G("p1", "p2", "DRAW"), G("p3", null, "BYE")]), ["p3"])],
    );
    expect(result(trf, 3)).toBe("F");
  });

  it("the system's bye and a requested full-point bye in one round: 'U' and 'F'", () => {
    const trf = buildTrfExport(
      T({ rounds: 1 }),
      [P(1), P(2), P(3), P(4)],
      [withRequested(R(1, [G("p1", "p2", "DRAW"), G("p3", null, "BYE"), G("p4", null, "BYE")]), ["p4"])],
    );
    expect([result(trf, 3), result(trf, 4)]).toEqual(["U", "F"]);
  });

  it("two unrequested full-point byes in one round (cannot tell which the system gave): both 'F', never two 'U'", () => {
    const trf = buildTrfExport(
      T({ rounds: 1 }),
      [P(1), P(2), P(3), P(4)],
      [R(1, [G("p1", "p2", "DRAW"), G("p3", null, "BYE"), G("p4", null, "BYE")])],
    );
    expect([result(trf, 3), result(trf, 4)]).toEqual(["F", "F"]);
  });

  it("requested half- and zero-point byes keep 'H' and 'Z'", () => {
    const trf = buildTrfExport(
      T({ rounds: 1 }),
      [P(1), P(2), P(3), P(4), P(5)],
      [withRequested(R(1, [G("p1", "p2", "DRAW"), G("p3", null, "BYE"), G("p4", null, "HALF_POINT_BYE"), G("p5", null, "ZERO_POINT_BYE")]), ["p4", "p5"])],
    );
    expect([result(trf, 3), result(trf, 4), result(trf, 5)]).toEqual(["U", "H", "Z"]);
  });

  it("each round decides on its own: U in round 1, F (requested) in round 2", () => {
    const trf = buildTrfExport(
      T({ rounds: 2 }),
      [P(1), P(2), P(3)],
      [R(1, [G("p1", "p2", "DRAW"), G("p3", null, "BYE")]), withRequested(R(2, [G("p1", "p2", "DRAW"), G("p3", null, "BYE")]), ["p3"])],
    );
    expect([result(trf, 3, 1), result(trf, 3, 2)]).toEqual(["U", "F"]);
    expect(points(line001(trf, 3))).toBe(2);
  });

  it("the file reads back with both byes credited (importer: U / F are byes)", () => {
    const trf = buildTrfExport(
      T({ rounds: 1 }),
      [P(1), P(2), P(3), P(4)],
      [withRequested(R(1, [G("p1", "p2", "DRAW"), G("p3", null, "BYE"), G("p4", null, "BYE")]), ["p4"])],
    );
    const parsed = parse(trf)!;
    expect(parsed.players.find((p) => p.pairingNumber === 3)!.results[0].result).toBe("U");
    expect(parsed.players.find((p) => p.pairingNumber === 4)!.results[0].result).toBe("F");
  });

  it("renumberStageRounds keeps the requested byes of each round", () => {
    const out = renumberStageRounds([withRequested(R(4, [G("p3", null, "BYE")]), ["p3"])]);
    expect(out[0]).toMatchObject({ roundNumber: 1, requestedByePlayerIds: ["p3"] });
  });
});

// FIDE wants the name in Latin letters; the software does not transliterate.
describe("a name without Latin letters: written blank, listed in the missing-data report", () => {
  it("a Cyrillic-only name folds to blank columns 15–47", () => {
    const trf = buildTrfExport(T(), [P(1, { name: "Иванов, Иван" })], []);
    expect(col(line001(trf, 1), 15, 47).trim()).toBe(",");
  });

  it.each([
    ["Иванов, Иван", true],
    ["李 小龙", true],
    ["محمد", true],
    ["Müller, Jürgen", false], // folded to Mueller,Juergen
    ["Dvořák, Antonín", false],
    ["Иванов, Ivan", false], // some Latin letters: the arbiter sees what is written
  ])("name %j → reported as missing: %s", (name, missing) => {
    const r = findTrfMissingData([P(1, { name })], [], { fideRated: true });
    expect(r.counts.name).toBe(missing ? 1 : 0);
    expect(r.players.map((p) => p.missing)).toEqual(missing ? [["name"]] : []);
  });

  it("the name comes first in the display order of missing fields", () => {
    const r = findTrfMissingData([P(1, { name: "Иванов, Иван", fideId: null })], [], { fideRated: true });
    expect(r.players[0].missing).toEqual(["name", "fideId"]);
  });

  it("not FIDE-rated: a Cyrillic name is not reported", () => {
    const r = findTrfMissingData([P(1, { name: "Иванов, Иван" })], [], { fideRated: false });
    expect(r.counts.name).toBe(0);
    expect(r.players).toEqual([]);
  });
});

describe("trfRequestedByePlayerIds — whose bye the system did not allocate", () => {
  const at = (iso: string) => new Date(iso);
  const paired = [{ createdAt: at("2026-03-15T10:00:00Z") }, { createdAt: at("2026-03-15T10:00:01Z") }];

  it("a requested bye (ExcludedRound) is listed", () => {
    expect(trfRequestedByePlayerIds({ excludedRounds: [{ playerId: "p3" }], pairings: paired }, [])).toEqual(["p3"]);
  });

  it("a player created after the round was paired (late entrant) is listed; earlier ones are not", () => {
    const players = [
      { id: "p1", createdAt: at("2026-03-01T00:00:00Z") },
      { id: "late", createdAt: at("2026-03-16T09:00:00Z") },
    ];
    expect(trfRequestedByePlayerIds({ pairings: paired }, players)).toEqual(["late"]);
  });

  it("the late entrant's own bye row (created later) does not move the pairing time", () => {
    const rows = [...paired, { createdAt: at("2026-03-16T09:00:05Z") }];
    expect(trfRequestedByePlayerIds({ pairings: rows }, [{ id: "late", createdAt: at("2026-03-16T09:00:00Z") }])).toEqual(["late"]);
  });

  it("a requested bye of a late entrant is listed once", () => {
    expect(
      trfRequestedByePlayerIds(
        { excludedRounds: [{ playerId: "late" }], pairings: paired },
        [{ id: "late", createdAt: at("2026-03-16T09:00:00Z") }],
      ),
    ).toEqual(["late"]);
  });

  it("no timestamps → nobody", () => {
    expect(trfRequestedByePlayerIds({ pairings: [{}] }, [{ id: "p1" }])).toEqual([]);
  });
});
