// Arbiter cases: CSV downloads (csv.ts), Excel sheet names (sheet-names.ts)
// and the FIDE rating report (fide-rating-report.ts). FIDE numbers are worked
// by hand from B.02 Table 8.1a (dp 0-3 .50, 99-106 .64, 198-207 .76,
// 398-421 .90) with the 400-point rule.
import { describe, expect, it } from "vitest";
import { CSV_BOM, escapeCsvField, toCsv } from "../csv";
import { legalSheetName, SafeSheetWorkbook } from "../sheet-names";
import {
  buildFideRatingReport,
  type FideRatingReportGameInput,
  type FideRatingReportPlayer,
  type FideRatingReportTournament,
} from "../fide-rating-report";

describe("CSV fields (RFC 4180)", () => {
  it.each([
    [null, ""],
    [undefined, ""],
    ["", ""],
    [0, "0"],
    [-1.5, "-1.5"],
    [true, "true"],
    ["Müller, Hans", '"Müller, Hans"'],
    ['Der "Turm"', '"Der ""Turm"""'],
    ["Zeile1\nZeile2", '"Zeile1\nZeile2"'],
    ["CR\rhere", '"CR\rhere"'],
    ["  Leerzeichen  ", "  Leerzeichen  "],
    ["Semikolon;bleibt", "Semikolon;bleibt"],
    ["محمد", "محمد"],
    ['"', '""""'],
  ])("%j → %j", (value, out) => {
    expect(escapeCsvField(value)).toBe(out);
  });

  it("rows joined with CRLF and a trailing CRLF; no BOM added by toCsv", () => {
    const csv = toCsv([
      ["Rang", "Name", "Punkte"],
      [1, "Weiß, Jörg", 4.5],
      [2, null, 0],
    ]);
    expect(csv).toBe('Rang,Name,Punkte\r\n1,"Weiß, Jörg",4.5\r\n2,,0\r\n');
    expect(csv.startsWith(CSV_BOM)).toBe(false);
  });

  it("no rows → empty string; one empty row → a bare line break", () => {
    expect(toCsv([])).toBe("");
    expect(toCsv([[]])).toBe("\r\n");
  });

  it("a ragged table keeps each row's own length", () => {
    expect(toCsv([["a", "b", "c"], ["x"]])).toBe("a,b,c\r\nx\r\n");
  });

  it("a field with an embedded line break stays one record when parsed back", () => {
    const csv = toCsv([["Bemerkung"], ["kam zu spät\r\nRunde 3"]]);
    // Split on CRLF outside quotes.
    const records = csv.split(/\r\n(?=(?:[^"]*"[^"]*")*[^"]*$)/).filter(Boolean);
    expect(records).toHaveLength(2);
  });

  it("the BOM is the UTF-8 byte-order mark", () => {
    expect(Buffer.from(CSV_BOM, "utf8")).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
  });
});

describe("legalSheetName", () => {
  it.each([
    ["Rangliste", [], "Rangliste"],
    ["Runde 1/2", [], "Runde 1 2"],
    ["A:B*C?D[E]F\\G", [], "A B C D E F G"],
    ["'Zitat'", [], "Zitat"],
    ["''''", [], "Sheet"],
    ["", [], "Sheet"],
    ["   ", [], "Sheet"],
    ["History", [], "History (2)"],
    ["HISTORY", [], "HISTORY (2)"],
    ["Rangliste", ["rangliste"], "Rangliste (2)"],
    ["Rangliste", ["Rangliste", "Rangliste (2)"], "Rangliste (3)"],
    ["Tab\there", [], "Tab here"],
    ["Bell\u0007Name", [], "BellName"],
  ])("%j taken %j → %j", (raw, taken, out) => {
    expect(legalSheetName(raw, taken)).toBe(out);
  });

  it("a 40-character name is cut to 31", () => {
    const name = legalSheetName("Kreuztabelle Gruppe Alpha Beta Gamma Delta", []);
    expect(name).toBe("Kreuztabelle Gruppe Alpha Beta ");
    expect(name.length).toBe(31);
  });

  it("two long names that share the first 31 characters do not collide", () => {
    const base = "Mannschaftsaufstellung Runde 10";
    const a = legalSheetName(base + " Hin", []);
    const b = legalSheetName(base + " Rück", [a]);
    expect(a).toBe(base);
    expect(b).not.toBe(a);
    expect(b.length).toBeLessThanOrEqual(31);
    expect(b.endsWith(" (2)")).toBe(true);
  });

  it("a duplicate suffix never breaks a surrogate pair (emoji at the cut)", () => {
    const name = "x".repeat(26) + "♞😀😀";
    const first = legalSheetName(name, []);
    const second = legalSheetName(name, [first]);
    expect(second.length).toBeLessThanOrEqual(31);
    expect(second.isWellFormed()).toBe(true);
  });

  it("a lone surrogate counts as its written form (U+FFFD), so names cannot collide only in the file", () => {
    const a = legalSheetName("Gruppe \uD800", []);
    const b = legalSheetName("Gruppe �", [a]);
    expect(a).toBe("Gruppe �");
    expect(b).toBe("Gruppe � (2)");
  });

  it("the workbook accepts 25 sheets named like the round crosstables of a big event", () => {
    const wb = new SafeSheetWorkbook();
    for (let i = 0; i < 25; i++) wb.addWorksheet("Kreuztabelle / Gruppe A: sehr langer Name");
    const names = wb.worksheets.map((s) => s.name.toLowerCase());
    expect(new Set(names).size).toBe(25);
    expect(names.every((n) => n.length <= 31)).toBe(true);
  });

  it("the workbook keeps a legal, free name unchanged", () => {
    const wb = new SafeSheetWorkbook();
    expect(wb.addWorksheet("Teilnehmer").name).toBe("Teilnehmer");
  });
});

const tournament: FideRatingReportTournament = {
  name: "Open",
  federation: "GER",
  location: "Bonn",
  dateFrom: null,
  dateTo: null,
  timeControl: "90+30",
  timeControlType: "STANDARD",
};

const FP = (id: string, rating: number, over: Partial<FideRatingReportPlayer> = {}): FideRatingReportPlayer => ({
  id,
  name: id.toUpperCase(),
  fideId: null,
  federation: "GER",
  rating,
  kFactor: 20,
  ...over,
});
const FG = (roundNumber: number, w: string | null, b: string | null, result: FideRatingReportGameInput["result"]): FideRatingReportGameInput => ({
  roundNumber,
  whitePlayerId: w,
  blackPlayerId: b,
  result,
});
const row = (r: ReturnType<typeof buildFideRatingReport>, id: string) => r.players.find((p) => p.playerId === id)!;

describe("FIDE rating report", () => {
  it("2000 (K20): win vs 1900, draw vs 2100, loss vs 2000 → We .64 + .36 + .50 = 1.5 = W, ΔR 0", () => {
    const players = [FP("a", 2000), FP("b", 1900), FP("c", 2100), FP("d", 2000)];
    const games = [FG(1, "a", "b", "WHITE_WIN"), FG(2, "c", "a", "DRAW"), FG(3, "a", "d", "BLACK_WIN")];
    const a = row(buildFideRatingReport(tournament, players, games), "a");
    expect(a.gamesCounted).toBe(3);
    expect(a.w).toBe(1.5);
    expect(a.we).toBeCloseTo(1.5, 10);
    expect(a.delta).toBe(0);
    expect(a.games.map((g) => [g.roundNumber, g.color, g.w, g.we])).toEqual([
      [1, "white", 1, 0.64],
      [2, "black", 0.5, 0.36],
      [3, "white", 0, 0.5],
    ]);
  });

  it("1800 (K40) beats a 2300: the 400-point rule caps D at 400, We .08 → +37", () => {
    // B.02 art. 8.3.1 + Table 8.1.2: D 400 (392–411) → PD .92; the 1800's We is .08.
    const r = buildFideRatingReport(tournament, [FP("a", 1800, { kFactor: 40 }), FP("b", 2300, { kFactor: 10 })], [FG(1, "b", "a", "BLACK_WIN")]);
    expect(row(r, "a").delta).toBe(37); // 40·(1 − .08) = 36.8
    expect(row(r, "a").k).toBe(40);
    // The 2300 loses: We .92 → 10·(0 − .92) = −9.2 → −9.
    expect(row(r, "b").delta).toBe(-9);
  });

  it("K-factor null or 0 falls back to 20", () => {
    const players = [FP("a", 2000, { kFactor: null }), FP("b", 1800, { kFactor: 0 })];
    const r = buildFideRatingReport(tournament, players, [FG(1, "a", "b", "DRAW")]);
    expect(row(r, "a").k).toBe(20);
    expect(row(r, "b").k).toBe(20);
    // 2000 vs 1800: dp 200 → .76; draw → 20·(.5 − .76) = −5.2 → −5
    expect(row(r, "a").deltaRaw).toBeCloseTo(-5.2, 10);
    expect(row(r, "a").delta).toBe(-5);
    expect(row(r, "b").delta).toBe(5);
  });

  it.each([["WHITE_WIN_FORFEIT"], ["BLACK_WIN_FORFEIT"], ["DOUBLE_FORFEIT"], ["DRAW_FORFEIT"]] as const)(
    "a %s is listed but not rated",
    (result) => {
      const r = buildFideRatingReport(tournament, [FP("a", 2000), FP("b", 2000)], [FG(1, "a", "b", result)]);
      const a = row(r, "a");
      expect(a.games).toHaveLength(1);
      expect(a.games[0]).toMatchObject({ counted: false, we: null });
      expect(a.gamesCounted).toBe(0);
      expect(a.insufficient).toBe(true);
      expect(a.ratingNew).toBe(2000);
    },
  );

  it("byes and NOT_PLAYED games never appear", () => {
    const r = buildFideRatingReport(tournament, [FP("a", 2000), FP("b", 2000)], [
      FG(1, "a", null, "BYE"),
      FG(2, "a", null, "HALF_POINT_BYE"),
      FG(3, "a", "b", "NOT_PLAYED"),
    ]);
    expect(row(r, "a").games).toEqual([]);
  });

  it("a game against a FIDE-unrated opponent is listed with Rc 0 and not rated; the unrated player gets dashes", () => {
    const r = buildFideRatingReport(tournament, [FP("a", 2000), FP("u", 0)], [FG(1, "a", "u", "WHITE_WIN")]);
    expect(row(r, "a").games[0]).toMatchObject({ rc: 0, counted: false, w: 1 });
    expect(row(r, "a").insufficient).toBe(true);
    expect(row(r, "u").insufficient).toBe(true);
    expect(row(r, "u").games[0]).toMatchObject({ rc: 2000, counted: false });
  });

  it("withdrawn: a player who played keeps a row and rates their opponents; one who never played has none", () => {
    const players = [FP("a", 2000), FP("w", 2000, { active: false }), FP("x", 1900, { active: false })];
    const r = buildFideRatingReport(tournament, players, [FG(1, "w", "a", "BLACK_WIN")]);
    expect(r.players.map((p) => p.playerId)).toEqual(["a", "w"]);
    expect(row(r, "a").delta).toBe(10); // 20·(1 − .5)
    expect(row(r, "w").delta).toBe(-10);
  });

  it("a withdrawn player whose only game is NOT_PLAYED has no row", () => {
    const r = buildFideRatingReport(tournament, [FP("a", 2000), FP("w", 2000, { active: false })], [FG(1, "a", "w", "NOT_PLAYED")]);
    expect(r.players.map((p) => p.playerId)).toEqual(["a"]);
  });

  it("a game against someone not in the player list is ignored for the listed side", () => {
    const r = buildFideRatingReport(tournament, [FP("a", 2000)], [FG(1, "a", "ghost", "WHITE_WIN")]);
    expect(row(r, "a").games).toEqual([]);
  });

  it("keeps the caller's player order", () => {
    const r = buildFideRatingReport(tournament, [FP("c", 1500), FP("a", 2500), FP("b", 2000)], []);
    expect(r.players.map((p) => p.playerId)).toEqual(["c", "a", "b"]);
  });

  it("team boards: a player's games of several rounds add up (W − We summed, rounded once)", () => {
    // 2000 vs 1900 three times, all draws: We .64 each → 20·(1.5 − 1.92) = −8.4 → −8.
    // Rounding each game (−2.8 → −3) would give −9.
    const r = buildFideRatingReport(tournament, [FP("a", 2000), FP("b", 1900)], [
      FG(1, "a", "b", "DRAW"),
      FG(2, "b", "a", "DRAW"),
      FG(3, "a", "b", "DRAW"),
    ]);
    expect(row(r, "a").deltaRaw).toBeCloseTo(-8.4, 10);
    expect(row(r, "a").delta).toBe(-8);
    expect(row(r, "a").ratingNew).toBe(1992);
    expect(row(r, "b").delta).toBe(8);
  });

  it("every rated game is zero-sum for equal K: the two ΔR add up to zero", () => {
    const players = [FP("a", 2134), FP("b", 1987)];
    for (const result of ["WHITE_WIN", "BLACK_WIN", "DRAW"] as const) {
      const r = buildFideRatingReport(tournament, players, [FG(1, "a", "b", result)]);
      expect(row(r, "a").deltaRaw + row(r, "b").deltaRaw).toBeCloseTo(0, 10);
    }
  });

  it("the tournament header is passed through", () => {
    expect(buildFideRatingReport(tournament, [], []).tournament).toBe(tournament);
  });
});
