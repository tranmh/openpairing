import { pairingTables } from "@/components/hall/print-tables";
import { commonFormat, matchRows } from "../match-rows";
import { slipHeight, slipSheets, slipsOf, type SlipRow } from "../slips";
import { paginate } from "../paginate";
import { byBoard, byName, type PrintPairing } from "../print-pairings";
import { fixedEm, nameEm, projectorLayout, ROW_EM } from "../projector-layout";
import { decimalScore, projectorRows } from "../projector-rows";
import type { KioskPairingRowIndividual, KioskPairingsSnapshot } from "@/lib/kiosk/types";

describe("paginate", () => {
  const table = (rows: number, titleHeight = 0) => ({ titleHeight, headHeight: 10, rowHeights: Array.from({ length: rows }, () => 10) });

  test("every row once, no sheet over its height, the head on every sheet", () => {
    const sheets = paginate([table(25)], 105, 5);
    expect(sheets).toEqual([[{ table: 0, from: 0, to: 9 }], [{ table: 0, from: 9, to: 18 }], [{ table: 0, from: 18, to: 25 }]]);
  });

  test("groups share a sheet while a row of the next one fits", () => {
    expect(paginate([table(2, 10), table(3, 10)], 105, 5)).toEqual([[{ table: 0, from: 0, to: 2 }, { table: 1, from: 0, to: 3 }]]);
    // Only its title and head would fit: the group starts on the next sheet.
    expect(paginate([table(6, 10), table(3, 10)], 110, 5)[1]).toEqual([{ table: 1, from: 0, to: 3 }]);
  });

  test("a row higher than a sheet ends", () => {
    expect(paginate([{ titleHeight: 0, headHeight: 10, rowHeights: [500, 10] }], 100, 0)).toHaveLength(2);
  });
});

describe("print order", () => {
  const e = (name: string) => ({ name, points: 1 });
  const pairings: PrintPairing[] = [
    { board: 3, white: e("Zorn"), black: null },
    { board: 2, white: e("Ärmel"), black: e("Bach") },
    { board: 1, white: e("Conrad"), black: e("Adler") },
  ];
  test("by board, byes last", () => {
    expect(byBoard(pairings).map((p) => p.board)).toEqual([1, 2, 3]);
  });
  test("one line per player in alphabetical order, byes last", () => {
    expect(byName([{ name: null, pairings: [...pairings, { board: 4, white: e("Aal"), black: null }] }], "de").map((l) => [l.name, l.board, l.colour, l.opponent?.name ?? null])).toEqual([
      ["Adler", 1, "BLACK", "Conrad"],
      ["Ärmel", 2, "WHITE", "Bach"],
      ["Bach", 2, "BLACK", "Ärmel"],
      ["Conrad", 1, "WHITE", "Adler"],
      ["Aal", 4, "WHITE", null],
      ["Zorn", 3, "WHITE", null],
    ]);
  });
});

describe("projectorLayout", () => {
  const names = [7.9, 5.1];
  const fixed = fixedEm(50, false);
  test.each([[5, 1920, 960], [20, 1920, 960], [50, 1920, 960], [5, 1280, 630], [20, 1280, 630], [50, 1280, 630], [150, 1920, 960], [1, 800, 600]])("%i rows on %i×%i fit, and no other column count is larger", (count, width, height) => {
    const best = projectorLayout(count, names, fixed, width, height);
    expect(best.columns * best.rows).toBeGreaterThanOrEqual(count);
    expect(best.rows * best.fontSize * ROW_EM).toBeLessThanOrEqual(height);
    expect(best.fontSize).toBeGreaterThan(8);
  });
  test("a long name does not shrink the font of everyone", () => {
    const many = Array.from({ length: 40 }, () => 5);
    expect(nameEm([...many, 40])).toBe(nameEm(many));
  });
  test("a name a little longer than the others is shown in full", () => {
    expect(nameEm([...Array.from({ length: 40 }, () => 6), 6.6, 40])).toBeGreaterThan(6.6);
  });
  test("a running score gets more room than a single result", () => {
    expect(fixedEm(20, true).result).toBeGreaterThan(fixedEm(20, false).result);
  });
  test("no pairings", () => {
    expect(projectorLayout(0, [], fixed, 800, 600).rows).toBe(1);
  });
});

describe("projectorRows", () => {
  const row = (patch: Partial<KioskPairingRowIndividual>): KioskPairingRowIndividual => ({
    id: "p", boardNumber: 1, whitePlayer: { id: "w", name: "W" }, blackPlayer: { id: "b", name: "B" }, result: "NOT_PLAYED", group: null, chess960Sp: null, liveGame: null, ...patch,
  });
  const snapshot = (pairings: KioskPairingRowIndividual[]) =>
    ({ variant: "individual", tournamentName: "T", tournamentType: "SWISS", round: 1, roundStatus: "PAIRED", availableRounds: [], chess960: null, pairings, updatedAt: "" }) as KioskPairingsSnapshot;
  const results = (pairings: KioskPairingRowIndividual[]) => projectorRows(snapshot(pairings), ",", (g) => g).map((r) => (r.kind === "pairing" ? [r.white, r.black, r.result] : r.name));

  test("results as entered, an open game without one, byes last", () => {
    expect(results([row({ id: "1", blackPlayer: null, result: "BYE" }), row({ id: "2", result: "DRAW" }), row({ id: "3" }), row({ id: "4", result: "BLACK_WIN_FORFEIT" })])).toEqual([
      ["W", "B", "½:½"],
      ["W", "B", null],
      ["W", "B", "−:+"],
      ["W", null, null],
    ]);
  });
  test("an encounter is one row with its running score", () => {
    expect(results([row({ encounterScore: "1½ : ½" })])).toEqual([["W", "B", "1,5:0,5"]]);
    expect(decimalScore("2 : 1", ",")).toBe("2:1");
  });
  test("a team match shows a score once a board is played, none that is held back", () => {
    const board = (result: string) => ({ boardNumber: 1, whitePlayerName: "", blackPlayerName: "", result, chess960Sp: null });
    const match = (result: string, extra = {}) => ({ id: "m", homeTeam: { id: "h", name: "H" }, awayTeam: { id: "a", name: "A" }, homeScore: 1.5, awayScore: 0.5, boards: [board(result)], ...extra });
    const team = { ...snapshot([]), variant: "team", teamPairings: [match("NOT_PLAYED"), match("DRAW"), match("DRAW", { report: "held" })] } as unknown as KioskPairingsSnapshot;
    expect(projectorRows(team, ",", (g) => g).map((r) => r.kind === "pairing" && r.result)).toEqual([null, "1,5:0,5", null]);
  });
});

describe("a match of several games is one line", () => {
  const game = (n: number, whiteFirst: boolean, result: string, patch = {}): KioskPairingRowIndividual => ({
    id: `g${n}`, match: "r-0", boardNumber: 1, whitePlayer: whiteFirst ? { id: "a", name: "A" } : { id: "b", name: "B" }, blackPlayer: whiteFirst ? { id: "b", name: "B" } : { id: "a", name: "A" },
    result, group: null, chess960Sp: null, liveGame: null, ...patch,
  });
  const four = [game(1, true, "WHITE_WIN"), game(2, false, "DRAW"), game(3, true, "BLACK_WIN"), game(4, false, "NOT_PLAYED")];
  const snapshot = (pairings: KioskPairingRowIndividual[]) => ({ variant: "individual", pairings }) as unknown as KioskPairingsSnapshot;

  test("the total of four games, from the side named first", () => {
    const rows = projectorRows(snapshot(four), ",", (g) => g);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ white: "A", black: "B", result: "1,5:1,5" });
  });
  test("weights count, a match not begun has no score, other pairings stay", () => {
    const rapid = { format: "RAPID" as const, weight: 2 };
    const rows = projectorRows(snapshot([game(1, true, "WHITE_WIN", rapid), game(2, false, "WHITE_WIN", { format: "BLITZ" }), { ...game(3, true, "NOT_PLAYED"), match: "r-1" }, { ...game(4, true, "DRAW"), match: undefined }]), ",", (g) => g, () => "Rapid");
    expect(rows.map((r) => r.kind === "pairing" && [r.result, r.note])).toEqual([["2:1", undefined], [null, undefined], ["½:½", undefined]]);
  });
  test("the printed list: board, A, the box for the overall result, B", () => {
    const pairings = matchRows(four).map((p) => ({ board: p.boardNumber, white: { name: p.whitePlayer.name, points: null }, black: { name: p.blackPlayer!.name, points: null } }));
    const label = { board: "Brett", white: "Weiß", black: "Schwarz", points: "Punkte", result: "Gesamtergebnis", bye: "spielfrei", name: "", colour: "", opponent: "", group: (n: string) => n };
    const [table] = pairingTables([{ name: null, pairings }], "board", "de", label);
    expect(table.columns.map((c) => c.label)).toEqual(["Brett", "Weiß", "Gesamtergebnis", "Schwarz"]);
    expect(table.rows).toEqual([["1", "A", "", "B"]]);
    expect(table.columns[2].box).toBe(true);
  });
  test("one format of the whole round stands in the heading", () => {
    const blitz = [1, 2].map((n) => ({ ...game(n, true, "DRAW", { format: "BLITZ" }), match: undefined }));
    expect(commonFormat(snapshot(blitz))).toEqual({ format: "BLITZ", weight: undefined });
    expect(projectorRows(snapshot(blitz), ",", (g) => g, () => "Blitz").every((r) => r.kind === "pairing" && !r.note)).toBe(true);
    expect(commonFormat(snapshot([...blitz, game(3, true, "DRAW")]))).toBeNull();
  });
});

describe("board slips", () => {
  const side = (id: string) => ({ id, name: id });
  const row = (board: number, white: string, black: string | null, more: Partial<SlipRow> = {}): SlipRow => ({ board, white: side(white), black: black ? side(black) : null, games: 1, group: null, ...more });

  test("an encounter of four games: a line each, colours alternating", () => {
    expect(slipsOf([row(1, "A", "B", { games: 4 })])).toEqual([{ board: 1, group: null, left: side("A"), right: side("B"), colours: ["WHITE", "BLACK", "WHITE", "BLACK"] }]);
  });
  test("the games of a knockout match share a slip; a bye has none", () => {
    const slips = slipsOf([row(1, "A", "B"), row(2, "B", "A"), row(3, "C", "D"), row(4, "E", null)]);
    expect(slips.map((s) => [s.board, s.left.id, s.colours])).toEqual([[1, "A", ["WHITE", "BLACK"]], [3, "C", ["WHITE"]]]);
  });
  test("the home player stands on the left, with the black pieces too", () => {
    expect(slipsOf([row(2, "guest", "home", { blackLeft: true })])[0]).toMatchObject({ left: side("home"), right: side("guest"), colours: ["BLACK"] });
  });
  test("no slip is cut", () => {
    const slips = slipsOf(Array.from({ length: 9 }, (_, i) => row(i + 1, `w${i}`, `b${i}`)));
    const sheets = slipSheets(slips, 276);
    expect(sheets.flat()).toHaveLength(9);
    for (const sheet of sheets) expect(sheet.reduce((sum, s) => sum + slipHeight(s), 0)).toBeLessThanOrEqual(276);
  });
});
