// Arbiter cases for the DSB DWZ XML export (dwz-export.ts, schema 2.5.1):
// every tournament type, every result with one or both sides present,
// identification fields, validation refusals, and XSD conformance of seeded
// tournaments.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateXML } from "xmllint-wasm";
import { XMLParser } from "fast-xml-parser";
import {
  buildDwzExport,
  DwzExportNotSupportedError,
  DwzExportValidationError,
  splitDsbNationalId,
  tournamentUuidFromId,
  type DwzGame,
  type DwzPlayer,
  type DwzTournamentData,
} from "../dwz-export";

const XSD = readFileSync(join(__dirname, "fixtures", "dsb-dwz-tournament-2.5.1.xsd"), "utf8");
async function xsdErrors(xml: string): Promise<string[]> {
  const r = await validateXML({
    xml: [{ fileName: "r.xml", contents: xml }],
    schema: [{ fileName: "dsb-dwz-tournament-2.5.1.xsd", contents: XSD }],
  });
  return r.valid ? [] : r.errors.map((e) => e.rawMessage);
}

const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: false });
const arr = <T,>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

const T = (over: Partial<DwzTournamentData> = {}): DwzTournamentData => ({
  id: "cktest000000000001",
  name: "Bezirksmeisterschaft",
  type: "SWISS",
  location: "Esslingen",
  timeControl: "90 Min/40 Züge + 30 Min",
  dateFrom: new Date(Date.UTC(2026, 9, 3)),
  dateTo: new Date(Date.UTC(2026, 9, 5)),
  rounds: 5,
  website: null,
  remarks: null,
  ageGroups: null,
  sender: "Schiri, Sabine",
  ...over,
});

const P = (n: number, over: Partial<DwzPlayer> = {}): DwzPlayer => ({
  startingRank: n,
  name: `Spieler${n}, Vorname`,
  ratingInternational: 0,
  fideId: null,
  nationalId: `C0${String(100 + n).padStart(3, "0")}-${n}`,
  pkz: null,
  club: null,
  birthDate: new Date(Date.UTC(1980, 5, n)),
  sex: "M",
  active: true,
  ...over,
});

const OPTS = { fileUUID: "00000000-0000-4000-8000-000000000000", creationDate: new Date("2026-10-06T08:00:00Z") };

function doc(xml: string) {
  const root = parser.parse(xml).DSB_DWZ_TournamentReport;
  return {
    tournament: root.tournament,
    header: root.header,
    players: arr(root.players?.player) as Record<string, string>[],
    games: arr(root.games?.game) as Record<string, string>[],
  };
}

const build = (t: Partial<DwzTournamentData>, players: DwzPlayer[], games: DwzGame[]) =>
  buildDwzExport(T(t), players, games, OPTS);

function issuesOf(fn: () => unknown) {
  try {
    fn();
  } catch (e) {
    if (e instanceof DwzExportValidationError) return e.issues;
    throw e;
  }
  throw new Error("no validation error");
}

const twoPlayers = [P(1), P(2)];
const oneGame: DwzGame[] = [{ round: 1, whiteStartingRank: 1, blackStartingRank: 2, result: "DRAW" }];

describe("tournament type → TurnierType", () => {
  it.each([
    ["SWISS", "SW"],
    ["ROUND_ROBIN", "SR"],
    ["WAM", "SW"],
    ["KNOCKOUT", "SC"],
    ["SWISS_TEAM", "TW"],
    ["RR_TEAM", "TR"],
    ["KNOCKOUT_TEAM", "TC"],
  ])("%s → %s, and the file is schema-valid", async (type, code) => {
    const xml = build({ type }, twoPlayers, oneGame);
    expect(doc(xml).tournament.tournamentType).toBe(code);
    expect(await xsdErrors(xml)).toEqual([]);
  });

  it.each([["SCHEVENINGEN"], [""], ["swiss"]])("%j is refused", (type) => {
    expect(() => build({ type }, twoPlayers, oneGame)).toThrow(DwzExportNotSupportedError);
  });
});

describe("scores of a game with both players", () => {
  it.each([
    ["WHITE_WIN", "1", "0"],
    ["BLACK_WIN", "0", "1"],
    ["DRAW", "0.5", "0.5"],
    ["WHITE_WIN_FORFEIT", "+", "-"],
    ["BLACK_WIN_FORFEIT", "-", "+"],
    ["DOUBLE_FORFEIT", "-", "-"],
    ["DRAW_FORFEIT", "-", "-"], // not rated: no half-point walkover in Score_Type
  ])("%s → white %s, black %s", (result, pw, pb) => {
    const g = doc(build({}, twoPlayers, [{ round: 1, whiteStartingRank: 1, blackStartingRank: 2, result }])).games[0]!;
    expect([g.pointWhite, g.pointBlack]).toEqual([pw, pb]);
    expect(g.tournamentPlayerNumberWhite).toBe("1");
    expect(g.tournamentPlayerNumberBlack).toBe("2");
  });

  it.each([["NOT_PLAYED"], ["BYE"], ["HALF_POINT_BYE"], ["SOMETHING_ELSE"]])(
    "%s between two players is not reported",
    (result) => {
      const xml = build({}, twoPlayers, [...oneGame, { round: 2, whiteStartingRank: 1, blackStartingRank: 2, result }]);
      expect(doc(xml).games).toHaveLength(1);
    },
  );
});

describe("one side without a player (bye, unstaffed board)", () => {
  it.each([
    ["BYE", "+"],
    ["HALF_POINT_BYE", "0.5"],
    ["ZERO_POINT_BYE", "-"],
    ["WHITE_WIN", "+"],
    ["WHITE_WIN_FORFEIT", "+"],
    ["DOUBLE_FORFEIT", "-"],
  ])("white alone, %s → white %s, noneBlackPlayer", (result, pw) => {
    const xml = build({}, twoPlayers, [...oneGame, { round: 2, whiteStartingRank: 1, blackStartingRank: null, result }]);
    const g = doc(xml).games[1]!;
    expect(g.pointWhite).toBe(pw);
    expect(g.noneBlackPlayer).toBe("true");
    expect(g.tournamentPlayerNumberBlack).toBeUndefined();
  });

  it.each([
    // The result names the winner by colour; the present black side wins only
    // when black wins.
    ["BLACK_WIN_FORFEIT", "+"],
    ["BLACK_WIN", "+"],
    ["WHITE_WIN_FORFEIT", "-"],
    ["WHITE_WIN", "-"],
  ])("black alone, %s → black %s", (result, pb) => {
    const xml = build({}, twoPlayers, [...oneGame, { round: 2, whiteStartingRank: null, blackStartingRank: 2, result }]);
    const g = doc(xml).games[1]!;
    expect(g.noneWhitePlayer).toBe("true");
    expect(g.pointBlack).toBe(pb);
  });

  it("white alone with a black win: the present player lost by forfeit, never a walkover win", () => {
    const xml = build({}, twoPlayers, [...oneGame, { round: 2, whiteStartingRank: 1, blackStartingRank: null, result: "BLACK_WIN_FORFEIT" }]);
    expect(doc(xml).games[1]!.pointWhite).toBe("-");
  });

  it("a game naming a start number not in the player list is written against 'none'", () => {
    const xml = build({}, twoPlayers, [...oneGame, { round: 2, whiteStartingRank: 1, blackStartingRank: 99, result: "WHITE_WIN" }]);
    const g = doc(xml).games[1]!;
    expect(g.noneBlackPlayer).toBe("true");
    expect(g.pointWhite).toBe("+");
  });

  it("a game where neither start number is known is dropped", () => {
    const xml = build({}, twoPlayers, [...oneGame, { round: 2, whiteStartingRank: 77, blackStartingRank: 88, result: "DRAW" }]);
    expect(doc(xml).games).toHaveLength(1);
  });

  it("a DRAW with one side missing is dropped (nothing to report)", () => {
    const xml = build({}, twoPlayers, [...oneGame, { round: 2, whiteStartingRank: 1, blackStartingRank: null, result: "DRAW" }]);
    expect(doc(xml).games).toHaveLength(1);
  });
});

describe("player identification", () => {
  it.each([
    ["C0101-1014", "C0101", "1014"],
    ["C0101-01014", "C0101", "1014"],
    ["C0101-99999", "C0101", "99999"],
    ["C0101-100000", "C0101", undefined], // above 99999
    ["C0101-0", "C0101", undefined], // member 0 is no member
    ["C0101-", "C0101", undefined],
    ["C0101", "C0101", undefined],
    ["c0101-7", "c0101", "7"],
    ["C01-7", undefined, "7"],
    ["C0101-7-2", "C0101", undefined], // "7-2" is not a number
    [null, undefined, undefined],
  ])("nationalId %j → vkz %j, member %j", (nationalId, vkz, member) => {
    const p = doc(build({}, [P(1, { nationalId }), P(2)], oneGame)).players[0]!;
    expect(p.vkz).toBe(vkz);
    expect(p.numberClubMember).toBe(member);
  });

  it.each([
    ["Müller, Hans", "Müller", "Hans"],
    ["  Meier ,  Eva Maria ", "Meier", "Eva Maria"],
    ["Madonna", "Madonna", "Madonna"],
    ["de la Cruz, Juan, Jr.", "de la Cruz", "Juan, Jr."],
    ["Ölçer, Şeyma", "Ölçer", "Şeyma"],
  ])("name %j → surname %j, forename %j", (name, surname, forename) => {
    const p = doc(build({}, [P(1, { name }), P(2)], oneGame)).players[0]!;
    expect([p.surname, p.forename]).toEqual([surname, forename]);
  });

  it.each([
    ["4600001", "4600001"],
    [" 4600001 ", "4600001"],
    ["0004600001", "4600001"],
    ["0", undefined],
    ["-5", undefined],
    ["12.5", undefined],
    ["abc", undefined],
    ["", undefined],
  ])("fideId %j → %j", (fideId, out) => {
    expect(doc(build({}, [P(1, { fideId }), P(2)], oneGame)).players[0]!.fideId).toBe(out);
  });

  it.each([
    [2150, "2150"],
    [1, "1"],
    [5000, "5000"],
    [5001, undefined],
    [0, undefined],
    [-100, undefined],
  ])("FIDE rating %i → %j", (rating, out) => {
    expect(doc(build({}, [P(1, { ratingInternational: rating }), P(2)], oneGame)).players[0]!.fideRating).toBe(out);
  });

  it("birth year and date: Jan 1 gives the year only, 31 Dec both", () => {
    const xml = build({}, [P(1, { birthDate: new Date(Date.UTC(2012, 0, 1)) }), P(2, { birthDate: new Date(Date.UTC(2011, 11, 31)) })], oneGame);
    const [a, b] = doc(xml).players;
    expect([a!.dobYear, a!.dobDate]).toEqual(["2012", undefined]);
    expect([b!.dobYear, b!.dobDate]).toEqual(["2011", "2011-12-31"]);
  });

  it("pkz and club are trimmed; blank ones are left out", () => {
    const xml = build({}, [P(1, { pkz: " 10203040 ", club: "  SK Esslingen " }), P(2, { pkz: "  ", club: "" })], oneGame);
    const [a, b] = doc(xml).players;
    expect([a!.dsbId, a!.club]).toEqual(["10203040", "SK Esslingen"]);
    expect([b!.dsbId, b!.club]).toEqual([undefined, undefined]);
  });

  it("players are written in start-number order, whatever the input order", () => {
    const xml = build({}, [P(3), P(1), P(2)], [{ round: 1, whiteStartingRank: 3, blackStartingRank: 1, result: "DRAW" }]);
    expect(doc(xml).players.map((p) => p.tournamentPlayerNumber)).toEqual(["1", "2", "3"]);
  });
});

describe("withdrawn players", () => {
  it("a withdrawn player whose only game is a forfeit loss stays in the file (referenced)", () => {
    const xml = build({}, [P(1), P(2), P(3, { active: false })], [
      ...oneGame,
      { round: 2, whiteStartingRank: 1, blackStartingRank: 3, result: "WHITE_WIN_FORFEIT" },
    ]);
    expect(doc(xml).players.map((p) => p.tournamentPlayerNumber)).toEqual(["1", "2", "3"]);
  });

  it("a withdrawn player whose only game is NOT_PLAYED is dropped, and their missing birth date does not block", () => {
    const xml = build({}, [P(1), P(2), P(3, { active: false, birthDate: null })], [
      ...oneGame,
      { round: 2, whiteStartingRank: 1, blackStartingRank: 3, result: "NOT_PLAYED" },
    ]);
    expect(doc(xml).players.map((p) => p.tournamentPlayerNumber)).toEqual(["1", "2"]);
  });
});

describe("validation refusals", () => {
  it("lists every problem at once", () => {
    const codes = issuesOf(() => build({ location: "  ", timeControl: "", dateFrom: null }, [P(1, { birthDate: null })], [])).map((i) => i.code);
    expect(codes).toEqual([
      "MISSING_LOCATION",
      "MISSING_TIME_CONTROL",
      "MISSING_START_DATE",
      "TOO_FEW_PLAYERS",
      "NO_GAMES",
      "MISSING_BIRTH_YEAR",
    ]);
  });

  it("declared rounds 0 are raised to the highest game round (KO brackets)", () => {
    const xml = build({ rounds: 0 }, twoPlayers, [{ round: 3, whiteStartingRank: 1, blackStartingRank: 2, result: "DRAW" }]);
    expect(doc(xml).tournament.rounds).toBe("3");
  });

  it("zero declared rounds and no games: INVALID_ROUNDS and NO_GAMES", () => {
    const codes = issuesOf(() => build({ rounds: 0 }, twoPlayers, [])).map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(["INVALID_ROUNDS", "NO_GAMES"]));
  });

  it("a fractional game round is refused", () => {
    const codes = issuesOf(() => build({}, twoPlayers, [{ round: 1.5, whiteStartingRank: 1, blackStartingRank: 2, result: "DRAW" }])).map((i) => i.code);
    expect(codes).toContain("INVALID_GAME_ROUND");
  });

  it("only byes: a file without a single ratable game still has games, two players → valid", async () => {
    const xml = build({}, twoPlayers, [
      { round: 1, whiteStartingRank: 1, blackStartingRank: null, result: "BYE" },
      { round: 1, whiteStartingRank: 2, blackStartingRank: null, result: "HALF_POINT_BYE" },
    ]);
    expect(doc(xml).games).toHaveLength(2);
    expect(await xsdErrors(xml)).toEqual([]);
  });

  it("names the players without a birth year", () => {
    const issues = issuesOf(() => build({}, [P(1, { birthDate: null, name: "Ohne, Datum" }), P(2)], oneGame));
    expect(issues).toEqual([{ code: "MISSING_BIRTH_YEAR", players: ["Ohne, Datum"] }]);
  });
});

describe("tournament block", () => {
  it("label with XML specials survives, url / notes / ageClass trimmed", () => {
    const xml = build({ name: "Open <A&B> \"2026\"", website: " https://x.de ", remarks: " Hinweis ", ageGroups: " U12 " }, twoPlayers, oneGame);
    const t = doc(xml).tournament;
    expect(t.label).toBe('Open <A&B> "2026"');
    expect([t.url, t.notes, t.ageClass]).toEqual(["https://x.de", "Hinweis", "U12"]);
  });

  it("a whitespace-only sender falls back to the system name", () => {
    expect(doc(build({ sender: "   " }, twoPlayers, oneGame)).header.sender).toBe("OpenPairing2");
  });

  it("the tournament UUID is the same for every resend of the same tournament, different for another", () => {
    const a = doc(build({}, twoPlayers, oneGame)).tournament.tournamentUUID;
    const b = doc(build({ name: "renamed" }, twoPlayers, oneGame)).tournament.tournamentUUID;
    expect(a).toBe(b);
    expect(a).toBe(tournamentUuidFromId("cktest000000000001"));
    expect(tournamentUuidFromId("cktest000000000002")).not.toBe(a);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe("splitDsbNationalId", () => {
  it.each([
    ["C0327-1234", { zps: "C0327", member: "1234" }],
    ["C0327-0012", { zps: "C0327", member: "0012" }],
    ["A-B-C", { zps: "A", member: "B-C" }],
    ["-1234", null],
    ["C0327-", null],
    ["C0327", null],
    ["", null],
    [null, null],
  ])("%j → %j", (raw, out) => {
    expect(splitDsbNationalId(raw)).toEqual(out);
  });
});

// Seeded tournaments of every individual and team type: the file is schema-valid
// and holds exactly the reportable games.
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const RESULTS = ["WHITE_WIN", "BLACK_WIN", "DRAW", "WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW_FORFEIT", "NOT_PLAYED"];

describe("seeded tournaments are schema-valid", () => {
  it.each([
    [11, "SWISS", 9, 5],
    [12, "ROUND_ROBIN", 6, 5],
    [13, "WAM", 12, 3],
    [14, "KNOCKOUT", 8, 3],
    [15, "SWISS_TEAM", 16, 4],
    [16, "RR_TEAM", 8, 7],
    [17, "KNOCKOUT_TEAM", 16, 2],
  ])("seed %i, %s, %i players, %i rounds", async (seed, type, n, rounds) => {
    const rnd = mulberry32(seed);
    const players = Array.from({ length: n }, (_, i) =>
      P(i + 1, { active: rnd() > 0.15, sex: rnd() > 0.5 ? "F" : "M", ratingInternational: rnd() > 0.5 ? 1400 + Math.floor(rnd() * 1000) : 0 }),
    );
    const games: DwzGame[] = [];
    let expected = 0;
    for (let r = 1; r <= rounds; r++) {
      for (let i = 0; i + 1 < n; i += 2) {
        const result = RESULTS[Math.floor(rnd() * RESULTS.length)]!;
        games.push({ round: r, whiteStartingRank: i + 1, blackStartingRank: i + 2, result });
        if (result !== "NOT_PLAYED") expected++;
      }
      if (n % 2 === 1) {
        games.push({ round: r, whiteStartingRank: n, blackStartingRank: null, result: "BYE" });
        expected++;
      }
    }
    const xml = build({ type, rounds }, players, games);
    expect(await xsdErrors(xml)).toEqual([]);
    const d = doc(xml);
    expect(d.games).toHaveLength(expected);
    // Every game reference resolves to a written player.
    const numbers = new Set(d.players.map((p) => p.tournamentPlayerNumber));
    for (const g of d.games) {
      if (g.tournamentPlayerNumberWhite) expect(numbers.has(g.tournamentPlayerNumberWhite)).toBe(true);
      if (g.tournamentPlayerNumberBlack) expect(numbers.has(g.tournamentPlayerNumberBlack)).toBe(true);
    }
  });
});
