import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "@echecs/trf";
import { validateXML } from "xmllint-wasm";
import { XMLParser } from "fast-xml-parser";
import { buildTrfExport, type TrfPlayer } from "../trf-export";
import { buildFideRatingReport, type FideRatingReportPlayer } from "../fide-rating-report";
import { buildDwzExport, type DwzGame, type DwzPlayer } from "../dwz-export";
import { buildCrosstableWorkbook, buildProgressWorkbook, type TournamentInfo } from "../excel";
import { buildCrosstableMatrix } from "@/lib/reports/crosstable";
import { buildProgressTable } from "@/lib/reports/progress";
import type { GameResult } from "@/generated/prisma/client";

/**
 * Exports with late entrants (docs/plans/arbiter-flexibility.md, Phase 4). A
 * missed round is a bye row `{ white: <entrant>, black: null, result }` in
 * that COMPLETED round (src/lib/late-entry/missed-rounds.ts).
 *
 * L joined after round 2 (ZERO_POINT_BYE R1, HALF_POINT_BYE R2) and won R3
 * with black against p4; M joined with BYE, BYE and drew R3 with white
 * against p1. X joined with a ZERO_POINT_BYE in R1 and was withdrawn before
 * playing a game (active = false, bye rows only).
 *
 * - TRF export: L's columns "Z" (ZPB) "H" (HPB) "1"; M's "F" "F" "="; the
 *   points column sums the byes (L 1.5, M 2.5); every entrant is a player.
 *   (The engine TRF writes a ZPB row as "-"; the FIDE export writes "Z".)
 * - `selectReportedPlayers` (TRF export, FIDE rating report): a bye row names
 *   its entrant as white, so a bye-only player counts as PAIRED — a withdrawn
 *   late entrant with only bye rows (X) stays in the TRF file and gets a FIDE
 *   rating-report row, with no games ("insufficient").
 * - FIDE rating report: byes are never games (no opponent).
 * - DWZ export: a bye row is a `<game>` with `<noneBlackPlayer>` — the XSD
 *   rules out any DWZ evaluation of such a game regardless of the points
 *   ("-" ZPB, "0.5" HPB, "+" BYE). The late entrant is exported; a withdrawn
 *   bye-only entrant (X) is exported too (its bye games reference it).
 * - Excel crosstable / progress sheets: as the report builders.
 */

const g = (whitePlayerId: string, blackPlayerId: string | null, result: GameResult) => ({
  whitePlayerId,
  blackPlayerId,
  result,
});

const ROUNDS = [
  {
    roundNumber: 1,
    pairings: [
      g("p1", "p2", "WHITE_WIN"),
      g("p3", "p4", "DRAW"),
      g("L", null, "ZERO_POINT_BYE"),
      g("M", null, "BYE"),
      g("X", null, "ZERO_POINT_BYE"),
    ],
  },
  { roundNumber: 2, pairings: [g("p1", "p3", "DRAW"), g("p2", "p4", "WHITE_WIN"), g("L", null, "HALF_POINT_BYE"), g("M", null, "BYE")] },
  { roundNumber: 3, pairings: [g("M", "p1", "DRAW"), g("p2", "p3", "BLACK_WIN"), g("p4", "L", "BLACK_WIN")] },
];

const IDS = ["p1", "p2", "p3", "p4", "L", "M", "X"] as const;
const rankOf = (id: string) => IDS.indexOf(id as (typeof IDS)[number]) + 1;
const ratingOf = (id: string) => 2100 - rankOf(id) * 50;

// ─── TRF export ────────────────────────────────────────────────────────────

const TRF_TOURNAMENT = {
  name: "Late Entry Open",
  city: "Berlin",
  federation: "GER",
  chiefArbiter: null,
  deputyArbiter: null,
  dateFrom: new Date("2026-11-01"),
  dateTo: new Date("2026-11-03"),
  timeControl: "90+30",
  rounds: 5,
  remarks: null,
  type: "SWISS",
};

const trfPlayers = (inactive: string[] = ["X"]): TrfPlayer[] =>
  IDS.map((id) => ({
    id,
    name: `Player, ${id}`,
    startingRank: rankOf(id),
    title: null,
    ratingInternational: ratingOf(id),
    fideId: null,
    birthDate: null,
    federation: "GER",
    sex: null,
    active: !inactive.includes(id),
  }));

// The route passes the late entrants of a round (added after it was paired)
// as `requestedByePlayerIds`: their credited bye is not the bye the pairing
// system allocated (TRF16 "U"), so a full point is "F".
const LATE_IN_ROUND: Record<number, string[]> = { 1: ["L", "M", "X"], 2: ["L", "M"] };
const TRF_ROUNDS = ROUNDS.map((r) => ({ ...r, requestedByePlayerIds: LATE_IN_ROUND[r.roundNumber] ?? [] }));

describe("TRF export with late entrants", () => {
  const parsed = parse(buildTrfExport(TRF_TOURNAMENT, trfPlayers(), TRF_ROUNDS))!;
  const line = (id: string) => parsed.players.find((p) => p.pairingNumber === rankOf(id))!;

  it("L: 'Z' (zero-point bye), 'H' (half-point bye), then the R3 win with black; 1.5 points", () => {
    expect(line("L").results).toEqual([
      { round: 1, opponentId: null, color: "-", result: "Z" },
      { round: 2, opponentId: null, color: "-", result: "H" },
      { round: 3, opponentId: rankOf("p4"), color: "b", result: "1" },
    ]);
    expect(line("L").points).toBe(1.5);
  });

  it("M: 'F' for each credited full-point bye (not the system's 'U'), then the draw; 2.5 points", () => {
    expect(line("M").results.map((r) => r.result)).toEqual(["F", "F", "="]);
    expect(line("M").points).toBe(2.5);
  });

  it("every entrant is a player of the file — the withdrawn bye-only entrant X included", () => {
    expect(parsed.players.map((p) => p.pairingNumber)).toEqual(IDS.map(rankOf));
    expect(parsed.numberOfPlayers).toBe(7);
    expect(line("X").results.map((r) => r.result)).toEqual(["Z", "Z", "Z"]);
    expect(line("X").points).toBe(0);
  });

  it("a withdrawn entrant without any row is dropped (never paired)", () => {
    const rounds = ROUNDS.map((r) => ({ ...r, pairings: r.pairings.filter((p) => p.whitePlayerId !== "X") }));
    const noX = parse(buildTrfExport(TRF_TOURNAMENT, trfPlayers(), rounds))!;
    expect(noX.players).toHaveLength(6);
  });
});

// ─── FIDE rating report ────────────────────────────────────────────────────

describe("FIDE rating report with late entrants", () => {
  const players: FideRatingReportPlayer[] = IDS.map((id) => ({
    id,
    name: id,
    fideId: null,
    federation: "GER",
    rating: ratingOf(id),
    kFactor: 20,
    active: id !== "X",
  }));
  const report = buildFideRatingReport(
    {
      name: "Late Entry Open",
      federation: "GER",
      location: "Berlin",
      dateFrom: null,
      dateTo: null,
      timeControl: null,
      timeControlType: "STANDARD",
    },
    players,
    ROUNDS.flatMap((r) => r.pairings.map((p) => ({ roundNumber: r.roundNumber, ...p }))),
  );
  const row = (id: string) => report.players.find((p) => p.playerId === id);

  it("byes are no games: L and M have one rated game each", () => {
    expect(row("L")!.games.map((x) => [x.roundNumber, x.opponentName, x.w])).toEqual([[3, "p4", 1]]);
    expect(row("M")!.games.map((x) => [x.roundNumber, x.opponentName, x.w])).toEqual([[3, "p1", 0.5]]);
    expect(row("L")!.gamesCounted).toBe(1);
  });

  it("a withdrawn bye-only entrant counts as paired: a row without games", () => {
    expect(row("X")).toBeDefined();
    expect(row("X")!.games).toEqual([]);
    expect(row("X")!.insufficient).toBe(true);
  });
});

// ─── DWZ export ────────────────────────────────────────────────────────────

const XSD_CONTENTS = readFileSync(join(__dirname, "fixtures", "dsb-dwz-tournament-2.5.1.xsd"), "utf8");

describe("DWZ export with late entrants", () => {
  const dwzPlayers: DwzPlayer[] = IDS.map((id) => ({
    startingRank: rankOf(id),
    name: `Player, ${id}`,
    ratingInternational: 0,
    fideId: null,
    nationalId: null,
    pkz: null,
    club: null,
    birthDate: new Date("1990-05-17"),
    sex: null,
    active: id !== "X",
  }));
  const games: DwzGame[] = ROUNDS.flatMap((r) =>
    r.pairings.map((p) => ({
      round: r.roundNumber,
      whiteStartingRank: rankOf(p.whitePlayerId),
      blackStartingRank: p.blackPlayerId ? rankOf(p.blackPlayerId) : null,
      result: p.result,
    })),
  );
  const xml = buildDwzExport(
    {
      id: "t-late",
      name: "Late Entry Open",
      type: "SWISS",
      location: "Berlin",
      timeControl: "90+30",
      dateFrom: new Date("2026-11-01"),
      dateTo: new Date("2026-11-03"),
      rounds: 5,
      website: null,
      remarks: null,
      ageGroups: null,
      sender: null,
    },
    dwzPlayers,
    games,
    { fileUUID: "11111111-2222-3333-4444-555555555555", creationDate: new Date("2026-11-30T10:00:00Z") },
  );
  const doc = new XMLParser().parse(xml).DSB_DWZ_TournamentReport;
  const allGames = (doc.games.game as Record<string, unknown>[]).map((x) => ({
    round: x.round,
    white: x.tournamentPlayerNumberWhite,
    black: x.tournamentPlayerNumberBlack ?? null,
    none: x.noneBlackPlayer ?? false,
    pointWhite: String(x.pointWhite),
  }));
  const gamesOf = (id: string) => allGames.filter((x) => x.white === rankOf(id) || x.black === rankOf(id));

  it("is schema-valid", async () => {
    const result = await validateXML({
      xml: [{ fileName: "report.xml", contents: xml }],
      schema: [{ fileName: "dsb-dwz-tournament-2.5.1.xsd", contents: XSD_CONTENTS }],
    });
    expect(result.errors.map((e) => e.rawMessage)).toEqual([]);
  });

  it("L's byes are noneBlackPlayer games (never DWZ-evaluated); its one rated game is R3 vs p4", () => {
    expect(gamesOf("L")).toEqual([
      { round: 1, white: rankOf("L"), black: null, none: true, pointWhite: "-" },
      { round: 2, white: rankOf("L"), black: null, none: true, pointWhite: "0.5" },
      { round: 3, white: rankOf("p4"), black: rankOf("L"), none: false, pointWhite: "0" },
    ]);
    expect(gamesOf("M").filter((x) => !x.none)).toHaveLength(1);
    expect(gamesOf("M").filter((x) => x.none).map((x) => x.pointWhite)).toEqual(["+", "+"]);
  });

  it("exports every late entrant — the withdrawn bye-only entrant X too", () => {
    const numbers = (doc.players.player as { tournamentPlayerNumber: number }[]).map((p) => p.tournamentPlayerNumber);
    expect(numbers).toEqual(IDS.map(rankOf));
  });
});

// ─── Excel crosstable / progress sheets ────────────────────────────────────

const INFO: TournamentInfo = {
  name: "Late Entry Open",
  type: "SWISS",
  dateFrom: new Date("2026-11-01"),
  dateTo: new Date("2026-11-03"),
  location: "Berlin",
};

// Standings order: M 2.5, p1 2, p3 2, L 1.5, p2 1, p4 0.5 (X off the table).
const STANDINGS = [
  { playerId: "M", name: "M", rating: 1800, rank: 1, score: 2.5 },
  { playerId: "p1", name: "p1", rating: 2050, rank: 2, score: 2 },
  { playerId: "p3", name: "p3", rating: 1950, rank: 3, score: 2 },
  { playerId: "L", name: "L", rating: 1850, rank: 4, score: 1.5 },
  { playerId: "p2", name: "p2", rating: 2000, rank: 5, score: 1 },
  { playerId: "p4", name: "p4", rating: 1900, rank: 6, score: 0.5 },
];

describe("Excel sheets with late entrants", () => {
  it("progress sheet: L's '-' and '½' bye cells with the running total 0, 0.5, 1.5", async () => {
    const wb = await buildProgressWorkbook(INFO, buildProgressTable(STANDINGS, ROUNDS));
    const sheet = wb.getWorksheet("Progress table")!;
    // Columns: Rk, Name, R1, Σ, R2, Σ, R3, Σ, Pts. L is the 4th row (sheet row 9).
    const cells = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => sheet.getCell(9, c).value);
    expect(cells).toEqual([4, "L", "-", 0, "½", 0.5, "6b1", 1.5, 1.5]);
    // M: '+', '+', then the draw with white against p1 (row 2).
    expect([3, 4, 5, 6, 7, 8].map((c) => sheet.getCell(6, c).value)).toEqual(["+", 1, "+", 2, "2w½", 2.5]);
  });

  it("crosstable sheet: L's row holds only the R3 game against p4 and its standings score", async () => {
    const rows = buildCrosstableMatrix(STANDINGS, ROUNDS);
    const wb = await buildCrosstableWorkbook(INFO, rows, [], false);
    const sheet = wb.getWorksheet("Crosstable")!;
    // Columns: Rk, Name, Rtg, Pts, 1..6. L is sheet row 9; p4 is column 4 + 6.
    const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((c) => sheet.getCell(9, c).value);
    expect(values).toEqual([4, "L", 1850, 1.5, null, null, null, "X", null, "1"]);
  });
});
