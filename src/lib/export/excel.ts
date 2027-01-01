// src/lib/export/excel.ts
import ExcelJS from "exceljs";
import { spToFen } from "@/lib/chess960";
import { formatPairingResult, formatResult, formatScore } from "@/lib/reports/format";
import { boardHasOfficialScore, matchResultMarks } from "@/lib/league/report-display";
import { DIRECTOR_VIEW } from "@/lib/league/match-decided";
import { plainDateTime } from "@/lib/league/match-facts";
import type { StandingsResult } from "@/lib/tiebreak/types";
import type { TeamStandingsResult } from "@/lib/tiebreak/team-types";
import {
  formatTeamCrosstableResult,
  teamCrosstableHasStruck,
  type CrosstableRow,
  type TeamCrosstableRow,
} from "@/lib/reports/crosstable";
import type { TournamentStatistics } from "@/lib/reports/statistics";
import {
  formatProgressCell,
  formatTeamProgressCell,
  teamProgressHasStruck,
  type ProgressTable,
  type TeamProgressTable,
} from "@/lib/reports/progress";
import type { PlayerNormEligibility } from "@/lib/fide/title-norm";
import type { FideRatingReport } from "@/lib/export/fide-rating-report";
import type { TitleCertificate } from "@/lib/fide/title-certificate";
import type { PlayerCardData } from "@/lib/reports/types";
import {
  formatKnockoutProgressCell,
  type KnockoutProgressColumn,
  type KnockoutProgressTable,
} from "@/lib/reports/knockout-progress";
import { formatDwzWithIndex } from "@/lib/dwz/format";
import { formatDateDDMMYYYY } from "@/lib/date-format";

// --- Types ---

export interface TournamentInfo {
  name: string;
  type: string;
  dateFrom: Date | null;
  dateTo: Date | null;
  location: string | null;
}

export interface PlayerRow {
  startingRank: number;
  name: string;
  title: string | null;
  rating: number;
  fideId: string | null;
  federation: string | null;
  club: string | null;
  // Grade level — only emitted for school tournaments (Schülerturniere).
  klassenstufe?: string | null;
  // The optional start-list columns (src/lib/reports/player-list-extras.ts).
  ageClass?: string | null;
  publicRemark?: string | null;
}

/** The optional start-list columns after the fixed ones: header + cell. */
function playerListOptionalCells(
  isSchoolTournament: boolean,
  optional: { ageClass: boolean; publicRemark: boolean } | undefined,
): { header: string; value: (p: PlayerRow) => string }[] {
  const cells: { header: string; value: (p: PlayerRow) => string }[] = [];
  if (isSchoolTournament) cells.push({ header: "Klassenstufe", value: (p) => p.klassenstufe ?? "" });
  if (optional?.ageClass) cells.push({ header: "Age class", value: (p) => p.ageClass ?? "" });
  if (optional?.publicRemark) cells.push({ header: "Remark", value: (p) => p.publicRemark ?? "" });
  return cells;
}

export interface IndividualPairing {
  boardNumber: number;
  whitePlayer: { name: string; startingRank: number } | null;
  blackPlayer: { name: string; startingRank: number } | null;
  result: string;
  /** The single games of a Swiss encounter. */
  encounterResults?: unknown;
  // Chess960 GAME mode: this game's Scharnagl number
  chess960Sp?: number | null;
}

export interface TeamMatch {
  homeTeam: { name: string };
  awayTeam: { name: string } | null;
  homeScore: number;
  awayScore: number;
  /** Team leagues (Phase 3): the match's date / venue line, appended to its header row. */
  factsLine?: string | null;
  /** Team leagues (Phase 5 review M1): the match report's status — a result awaiting approval is marked "unconfirmed". */
  reportStatus?: string | null;
  boardPairings: {
    boardNumber: number;
    whitePlayer: { name: string } | null;
    blackPlayer: { name: string } | null;
    result: string;
    chess960Sp?: number | null;
    /** Team leagues (Phase 5 review m19): the director's official score, shown beside the played result. */
    officialResult?: string | null;
  }[];
}

export interface Chess960ExportInfo {
  /** Resolved SP for TOURNAMENT/ROUND modes; null in GAME mode. */
  sp: number | null;
  /** GAME mode: emit a per-game SP column instead of a note row. */
  gameMode: boolean;
}

export interface IT3TournamentInfo extends TournamentInfo {
  federation: string | null;
  timeControl: string | null;
  timeControlType: string | null;
  rounds: number;
  chiefArbiter: string | null;
  chiefArbiterFideId: string | null;
  deputyChiefArbiter: string | null;
  arbiters: string[];
}

export interface IT1TournamentInfo extends TournamentInfo {
  federation: string | null;
  timeControl: string | null;
  timeControlType: string | null;
  rounds: number;
  chiefArbiter: string | null;
  chiefArbiterFideId: string | null;
}

// --- Shared helpers ---

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin" },
  bottom: { style: "thin" },
  left: { style: "thin" },
  right: { style: "thin" },
};

function addReportHeader(
  sheet: ExcelJS.Worksheet,
  tournament: TournamentInfo,
  reportTitle: string,
  columnCount: number,
): void {
  // Row 1: Tournament name (merged)
  if (columnCount > 1) sheet.mergeCells(1, 1, 1, columnCount);
  const titleCell = sheet.getCell(1, 1);
  titleCell.value = tournament.name;
  titleCell.font = { bold: true, size: 14 };

  // Row 2: Dates + location
  const dateParts: string[] = [];
  if (tournament.dateFrom) dateParts.push(formatDateDDMMYYYY(tournament.dateFrom));
  if (tournament.dateTo) dateParts.push(formatDateDDMMYYYY(tournament.dateTo));
  const meta = [dateParts.join(" - "), tournament.location]
    .filter(Boolean)
    .join(" | ");
  if (columnCount > 1) sheet.mergeCells(2, 1, 2, columnCount);
  sheet.getCell(2, 1).value = meta;

  // Row 3: Report title
  if (columnCount > 1) sheet.mergeCells(3, 1, 3, columnCount);
  const reportCell = sheet.getCell(3, 1);
  reportCell.value = reportTitle;
  reportCell.font = { bold: true, size: 12 };
}

function styleHeaderRow(
  sheet: ExcelJS.Worksheet,
  row: number,
  columnCount: number,
): void {
  for (let col = 1; col <= columnCount; col++) {
    const cell = sheet.getRow(row).getCell(col);
    cell.font = { bold: true };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFEEEEEE" },
    };
    cell.border = THIN_BORDER;
  }
}

function addRowBorders(
  sheet: ExcelJS.Worksheet,
  row: number,
  columnCount: number,
): void {
  for (let col = 1; col <= columnCount; col++) {
    sheet.getRow(row).getCell(col).border = THIN_BORDER;
  }
}

function autoFitColumns(
  sheet: ExcelJS.Worksheet,
  headerRow: number,
): void {
  sheet.columns.forEach((column) => {
    let maxWidth = 8;
    column.eachCell?.({ includeEmpty: false }, (cell) => {
      if (Number(cell.row) >= headerRow) {
        const len = String(cell.value ?? "").length + 2;
        if (len > maxWidth) maxWidth = len;
      }
    });
    column.width = Math.min(maxWidth, 40);
  });
}

// --- Builder: Starting Rank ---

export async function buildStartingRankWorkbook(
  tournament: TournamentInfo,
  players: PlayerRow[],
  workbook?: ExcelJS.Workbook,
  isSchoolTournament = false,
  optionalColumns?: { ageClass: boolean; publicRemark: boolean },
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Starting Rank");
  const extra = playerListOptionalCells(isSchoolTournament, optionalColumns);
  const headers = ["Rank", "Name", "Title", "Rating", "FIDE ID", "Fed", "Club", ...extra.map((c) => c.header)];

  addReportHeader(sheet, tournament, "Starting Rank List", headers.length);

  // Column headers at row 5
  const headerRow = sheet.getRow(5);
  headers.forEach((h, i) => {
    headerRow.getCell(i + 1).value = h;
  });
  styleHeaderRow(sheet, 5, headers.length);
  sheet.views = [{ state: "frozen" as const, ySplit: 5 }];

  // Data rows sorted by starting rank
  const sorted = [...players].sort((a, b) => a.startingRank - b.startingRank);
  sorted.forEach((p, i) => {
    const row = sheet.getRow(6 + i);
    row.getCell(1).value = p.startingRank;
    row.getCell(2).value = p.name;
    row.getCell(3).value = p.title ?? "";
    row.getCell(4).value = p.rating;
    row.getCell(5).value = p.fideId ?? "";
    row.getCell(6).value = p.federation ?? "";
    row.getCell(7).value = p.club ?? "";
    extra.forEach((c, j) => {
      row.getCell(8 + j).value = c.value(p);
    });
    addRowBorders(sheet, 6 + i, headers.length);
  });

  autoFitColumns(sheet, 5);
  return wb;
}

// --- Builder: Alphabetical ---

export async function buildAlphabeticalWorkbook(
  tournament: TournamentInfo,
  players: PlayerRow[],
  workbook?: ExcelJS.Workbook,
  isSchoolTournament = false,
  optionalColumns?: { ageClass: boolean; publicRemark: boolean },
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Alphabetical");
  const extra = playerListOptionalCells(isSchoolTournament, optionalColumns);
  const headers = ["SNo", "Name", "Title", "Rating", "FIDE ID", "Fed", "Club", ...extra.map((c) => c.header)];

  addReportHeader(sheet, tournament, "Alphabetical List", headers.length);

  const headerRow = sheet.getRow(5);
  headers.forEach((h, i) => {
    headerRow.getCell(i + 1).value = h;
  });
  styleHeaderRow(sheet, 5, headers.length);
  sheet.views = [{ state: "frozen" as const, ySplit: 5 }];

  const sorted = [...players].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
  sorted.forEach((p, i) => {
    const row = sheet.getRow(6 + i);
    row.getCell(1).value = p.startingRank;
    row.getCell(2).value = p.name;
    row.getCell(3).value = p.title ?? "";
    row.getCell(4).value = p.rating;
    row.getCell(5).value = p.fideId ?? "";
    row.getCell(6).value = p.federation ?? "";
    row.getCell(7).value = p.club ?? "";
    extra.forEach((c, j) => {
      row.getCell(8 + j).value = c.value(p);
    });
    addRowBorders(sheet, 6 + i, headers.length);
  });

  autoFitColumns(sheet, 5);
  return wb;
}

/**
 * Insert a "Chess960 starting position" note line under the report header
 * (row 4). Returns 1 when a row was inserted (callers shift data down) or 0.
 */
function addChess960NoteRow(
  sheet: ExcelJS.Worksheet,
  chess960: Chess960ExportInfo | null | undefined,
  columnCount: number,
): number {
  if (!chess960 || chess960.sp === null) return 0;
  if (columnCount > 1) sheet.mergeCells(4, 1, 4, columnCount);
  const cell = sheet.getCell(4, 1);
  cell.value = `Chess960 starting position #${chess960.sp} \u2014 ${spToFen(chess960.sp)}`;
  cell.font = { italic: true };
  return 1;
}

// --- Builder: Pairings ---

export async function buildPairingsWorkbook(
  tournament: TournamentInfo,
  pairings: IndividualPairing[],
  roundNumber: number,
  teamPairings: TeamMatch[],
  isTeam: boolean,
  workbook?: ExcelJS.Workbook,
  chess960?: Chess960ExportInfo | null,
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  const sheetName = `Pairings Round ${roundNumber}`;
  const sheet = wb.addWorksheet(sheetName);
  const gameMode = chess960?.gameMode ?? false;
  const headers = gameMode ? ["Bd", "White", "Black", "SP"] : ["Bd", "White", "Black"];

  addReportHeader(sheet, tournament, `Pairings \u2014 Round ${roundNumber}`, headers.length);

  // Chess960 note row directly under the header block; shifts data by one.
  const noteOffset = addChess960NoteRow(sheet, chess960, headers.length);

  if (isTeam) {
    const teamHeaders = gameMode ? ["Bd", "White", "Black", "SP"] : ["Bd", "White", "Black"];
    let currentRow = 5 + noteOffset;

    for (const match of teamPairings) {
      const matchRow = sheet.getRow(currentRow);
      if (teamHeaders.length > 1) sheet.mergeCells(currentRow, 1, currentRow, teamHeaders.length);
      matchRow.getCell(1).value = match.awayTeam
        ? `${match.homeTeam.name} vs ${match.awayTeam.name}${match.factsLine ? ` \u2014 ${match.factsLine}` : ""}`
        : `${match.homeTeam.name} \u2014 bye`;
      matchRow.getCell(1).font = { bold: true };
      currentRow++;

      if (match.awayTeam && match.boardPairings.length > 0) {
        const hRow = sheet.getRow(currentRow);
        teamHeaders.forEach((h, i) => { hRow.getCell(i + 1).value = h; });
        styleHeaderRow(sheet, currentRow, teamHeaders.length);
        currentRow++;

        for (const bp of match.boardPairings) {
          const row = sheet.getRow(currentRow);
          row.getCell(1).value = bp.boardNumber;
          row.getCell(2).value = bp.whitePlayer?.name ?? "";
          row.getCell(3).value = bp.blackPlayer?.name ?? "";
          if (gameMode && bp.blackPlayer && bp.chess960Sp != null) {
            row.getCell(4).value = bp.chess960Sp;
          }
          addRowBorders(sheet, currentRow, teamHeaders.length);
          currentRow++;
        }
      }
      currentRow++;
    }
  } else {
    const headerRow = sheet.getRow(5 + noteOffset);
    headers.forEach((h, i) => { headerRow.getCell(i + 1).value = h; });
    styleHeaderRow(sheet, 5 + noteOffset, headers.length);

    pairings.forEach((p, i) => {
      const row = sheet.getRow(6 + noteOffset + i);
      row.getCell(1).value = p.boardNumber;
      row.getCell(2).value = p.whitePlayer
        ? `${p.whitePlayer.startingRank}. ${p.whitePlayer.name}`
        : "";
      row.getCell(3).value = p.blackPlayer
        ? `${p.blackPlayer.startingRank}. ${p.blackPlayer.name}`
        : "bye";
      if (gameMode && p.blackPlayer && p.chess960Sp != null) {
        row.getCell(4).value = p.chess960Sp;
      }
      addRowBorders(sheet, 6 + noteOffset + i, headers.length);
    });
  }

  autoFitColumns(sheet, 5);
  return wb;
}

// --- Builder: Results ---

const RESULT_HEADERS = ["Bd", "White", "Result", "Black"];

/**
 * Write the team match-results block (one bold match line + a board table per
 * match) starting at `startRow`. Returns the first free row below the block.
 *
 * Shared by the classic per-round results sheet and by a bracket stage's
 * one-sheet-per-stage results list, so both render identical tables.
 */
function writeTeamResultsBlock(
  sheet: ExcelJS.Worksheet,
  teamPairings: TeamMatch[],
  startRow: number,
): number {
  let currentRow = startRow;

  for (const match of teamPairings) {
    const matchRow = sheet.getRow(currentRow);
    if (RESULT_HEADERS.length > 1) {
      sheet.mergeCells(currentRow, 1, currentRow, RESULT_HEADERS.length);
    }
    // Team leagues, Phase 5 review M1 / m19: the export is the director's
    // (every entered result): a captain's result awaiting approval is marked
    // "unconfirmed", a score counting an official score "official score".
    const marks = matchResultMarks(match, DIRECTOR_VIEW);
    const markText = [marks.report === "unconfirmed" ? "unconfirmed" : null, marks.official ? "official score" : null].filter(Boolean).join(", ");
    matchRow.getCell(1).value = match.awayTeam
      ? `${match.homeTeam.name} ${formatScore(match.homeScore)} - ${formatScore(match.awayScore)} ${match.awayTeam.name}${markText ? ` (${markText})` : ""}${match.factsLine ? ` \u2014 ${match.factsLine}` : ""}`
      : `${match.homeTeam.name} \u2014 bye`;
    matchRow.getCell(1).font = { bold: true };
    currentRow++;

    if (match.awayTeam && match.boardPairings.length > 0) {
      const hRow = sheet.getRow(currentRow);
      RESULT_HEADERS.forEach((h, i) => { hRow.getCell(i + 1).value = h; });
      styleHeaderRow(sheet, currentRow, RESULT_HEADERS.length);
      currentRow++;

      for (const bp of match.boardPairings) {
        const row = sheet.getRow(currentRow);
        row.getCell(1).value = bp.boardNumber;
        row.getCell(2).value = bp.whitePlayer?.name ?? "";
        row.getCell(3).value = boardHasOfficialScore(bp)
          ? `${formatResult(bp.result)} (official ${formatResult(bp.officialResult!)})`
          : formatResult(bp.result);
        row.getCell(4).value = bp.blackPlayer?.name ?? "";
        addRowBorders(sheet, currentRow, RESULT_HEADERS.length);
        currentRow++;
      }
    }
    currentRow++;
  }

  return currentRow;
}

/** Individual counterpart of {@link writeTeamResultsBlock}. */
function writeIndividualResultsBlock(
  sheet: ExcelJS.Worksheet,
  pairings: IndividualPairing[],
  headerRow: number,
): number {
  const hRow = sheet.getRow(headerRow);
  RESULT_HEADERS.forEach((h, i) => { hRow.getCell(i + 1).value = h; });
  styleHeaderRow(sheet, headerRow, RESULT_HEADERS.length);

  pairings.forEach((p, i) => {
    const row = sheet.getRow(headerRow + 1 + i);
    row.getCell(1).value = p.boardNumber;
    row.getCell(2).value = p.whitePlayer
      ? `${p.whitePlayer.startingRank}. ${p.whitePlayer.name}`
      : "";
    row.getCell(3).value = formatPairingResult(p);
    row.getCell(4).value = p.blackPlayer
      ? `${p.blackPlayer.startingRank}. ${p.blackPlayer.name}`
      : p.result !== "NOT_PLAYED" ? "bye" : "";
    addRowBorders(sheet, headerRow + 1 + i, RESULT_HEADERS.length);
  });

  return headerRow + 1 + pairings.length;
}

export async function buildResultsWorkbook(
  tournament: TournamentInfo,
  pairings: IndividualPairing[],
  roundNumber: number,
  teamPairings: TeamMatch[],
  isTeam: boolean,
  workbook?: ExcelJS.Workbook,
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  const sheetName = `Results Round ${roundNumber}`;
  const sheet = wb.addWorksheet(sheetName);

  addReportHeader(
    sheet,
    tournament,
    `Round ${roundNumber} \u2014 Results`,
    RESULT_HEADERS.length,
  );

  if (isTeam) {
    writeTeamResultsBlock(sheet, teamPairings, 5);
  } else {
    writeIndividualResultsBlock(sheet, pairings, 5);
  }

  autoFitColumns(sheet, 5);
  return wb;
}

// --- Builder: Standings ---

/** Column headers of the team-standings table (tiebreak columns appended). */
function teamStandingsHeaders(standings: TeamStandingsResult): string[] {
  return [
    "Rank",
    "Team",
    "Avg Rtg",
    "MP",
    "GP",
    ...standings.tiebreakColumns.map((c) => c.abbreviation),
  ];
}

/** Column headers of the individual-standings table. */
function individualStandingsHeaders(standings: StandingsResult): string[] {
  return [
    "Rank",
    "Name",
    "Rating",
    "Score",
    ...standings.tiebreakColumns.map((c) => c.abbreviation),
  ];
}

/**
 * Write the team-standings table (header row + data rows) starting at
 * `headerRow`. Returns the first free row below the block.
 *
 * Extracted so the classic per-round standings sheet and the per-stage sheets of
 * a multi-stage pipeline render through ONE implementation — that is what makes
 * "single-stage output is byte-identical" a property of the code rather than of a
 * copy-paste that has to be kept in sync.
 */
function writeTeamStandingsBlock(
  sheet: ExcelJS.Worksheet,
  standings: TeamStandingsResult,
  headerRow: number,
  notes?: { title: string; lines: readonly string[] },
  /** Team leagues: one zone text per row (same order; "" = none) — a last "Zone" column. */
  zones?: readonly string[],
): number {
  const headers = [...teamStandingsHeaders(standings), ...(zones ? ["Zone"] : [])];
  const hRow = sheet.getRow(headerRow);
  headers.forEach((h, i) => { hRow.getCell(i + 1).value = h; });
  styleHeaderRow(sheet, headerRow, headers.length);

  standings.rows.forEach((row, i) => {
    const r = sheet.getRow(headerRow + 1 + i);
    r.getCell(1).value = row.rank;
    // Team leagues (Phase 2b): a team whose totals carry a deduction is marked; the notes below explain it.
    r.getCell(2).value = notes && (row.penalty || row.forfeitDeduction) ? `${row.name} *` : row.name;
    r.getCell(3).value = row.averageRating;
    r.getCell(4).value = row.matchPoints;
    r.getCell(5).value = row.gamePoints;
    row.tiebreaks.forEach((tb, j) => {
      const cell = r.getCell(6 + j);
      cell.value = tb.value;
      cell.numFmt = "0.00";
    });
    if (zones?.[i]) r.getCell(headers.length).value = zones[i];
    addRowBorders(sheet, headerRow + 1 + i, headers.length);
  });

  return writeLeagueNotes(sheet, headerRow + 1 + standings.rows.length, notes);
}

/** A league table's translated footnotes (`leagueTableNotes`). */
export type ExcelLeagueNotes = { title: string; lines: readonly string[] };

/**
 * Team leagues (Phase 2b; review finding 12): the footnotes under a table —
 * the standings, the crosstable and the progress table print them alike —
 * after a blank row. Returns the next free row.
 */
function writeLeagueNotes(sheet: ExcelJS.Worksheet, row: number, notes: ExcelLeagueNotes | undefined): number {
  let next = row;
  if (notes && notes.lines.length > 0) {
    next += 1;
    sheet.getRow(next).getCell(1).value = notes.title;
    sheet.getRow(next).getCell(1).font = { bold: true };
    for (const line of notes.lines) {
      next += 1;
      sheet.getRow(next).getCell(1).value = `* ${line}`;
    }
    next += 1;
  }
  return next;
}

/** Individual counterpart of {@link writeTeamStandingsBlock}. */
function writeIndividualStandingsBlock(
  sheet: ExcelJS.Worksheet,
  standings: StandingsResult,
  headerRow: number,
): number {
  const headers = individualStandingsHeaders(standings);
  const hRow = sheet.getRow(headerRow);
  headers.forEach((h, i) => { hRow.getCell(i + 1).value = h; });
  styleHeaderRow(sheet, headerRow, headers.length);

  standings.rows.forEach((row, i) => {
    const r = sheet.getRow(headerRow + 1 + i);
    r.getCell(1).value = row.rank;
    r.getCell(2).value = row.name;
    r.getCell(3).value = row.rating;
    r.getCell(4).value = row.score;
    row.tiebreaks.forEach((tb, j) => {
      const cell = r.getCell(5 + j);
      cell.value = tb.value;
      cell.numFmt = "0.00";
    });
    addRowBorders(sheet, headerRow + 1 + i, headers.length);
  });

  return headerRow + 1 + standings.rows.length;
}

export async function buildStandingsWorkbook(
  tournament: TournamentInfo,
  standings: StandingsResult | null,
  teamStandings: TeamStandingsResult | null,
  isTeam: boolean,
  roundNumber: number,
  workbook?: ExcelJS.Workbook,
  /** Team leagues (Phase 2b): the table's footnotes, translated (`leagueTableNotes`). */
  notes?: { title: string; lines: readonly string[] },
  /** Team leagues: the division's zone per row, translated ("" = none); absent: no zone column. */
  zones?: readonly string[],
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  const sheet = wb.addWorksheet(`Standings R${roundNumber}`);

  if (isTeam && teamStandings) {
    const headers = [...teamStandingsHeaders(teamStandings), ...(zones ? ["Zone"] : [])];

    addReportHeader(sheet, tournament, `Standings after Round ${roundNumber}`, headers.length);
    sheet.views = [{ state: "frozen", ySplit: 5 }];
    writeTeamStandingsBlock(sheet, teamStandings, 5, notes, zones);

    autoFitColumns(sheet, 5);
    return wb;
  }

  if (standings) {
    const headers = individualStandingsHeaders(standings);

    addReportHeader(sheet, tournament, `Standings after Round ${roundNumber}`, headers.length);
    sheet.views = [{ state: "frozen", ySplit: 5 }];
    writeIndividualStandingsBlock(sheet, standings, 5);

    autoFitColumns(sheet, 5);
  }

  return wb;
}

// --- Builder: Crosstable ---

/** English fallback of `reports.struckLegend` (the routes pass the request locale's). */
export const STRUCK_LEGEND_EN =
  "(…) struck through: a match of a withdrawn team struck under the league regulation — shown, not counted.";

export async function buildCrosstableWorkbook(
  tournament: TournamentInfo,
  rows: CrosstableRow[],
  teamRows: TeamCrosstableRow[],
  isTeam: boolean,
  workbook?: ExcelJS.Workbook,
  /** The legend of struck matches, printed under a team table that has one. */
  struckLegend: string = STRUCK_LEGEND_EN,
  /** A league division's footnotes (review finding 12); a marked row's totals carry a deduction. */
  notes?: ExcelLeagueNotes,
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Crosstable");

  if (isTeam && teamRows.length > 0) {
    const fixedCols = ["Rk", "Team", "MP", "GP"];
    const playerCols = teamRows.map((_, i) => String(i + 1));
    const headers = [...fixedCols, ...playerCols];

    addReportHeader(sheet, tournament, "Crosstable", headers.length);

    const headerRow = sheet.getRow(5);
    headers.forEach((h, i) => { headerRow.getCell(i + 1).value = h; });
    styleHeaderRow(sheet, 5, headers.length);

    teamRows.forEach((tr, i) => {
      const r = sheet.getRow(6 + i);
      r.getCell(1).value = tr.rank;
      r.getCell(2).value = notes && tr.deducted ? `${tr.name} *` : tr.name;
      r.getCell(3).value = tr.matchPoints;
      r.getCell(4).value = tr.gamePoints;
      tr.cells.forEach((cell, j) => {
        const col = fixedCols.length + 1 + j;
        if (cell === null) {
          r.getCell(col).value = "X";
        } else if (cell.results.length > 0) {
          r.getCell(col).value = cell.results.map((res) => formatTeamCrosstableResult(res, formatScore)).join(" ");
          if (cell.results.every((res) => res.struck)) r.getCell(col).font = { strike: true };
        }
      });
      addRowBorders(sheet, 6 + i, headers.length);
    });
    const struck = teamCrosstableHasStruck(teamRows);
    if (struck) sheet.getRow(7 + teamRows.length).getCell(1).value = struckLegend;
    writeLeagueNotes(sheet, 6 + teamRows.length + (struck ? 1 : 0), notes);

    autoFitColumns(sheet, 5);
    return wb;
  }

  // Individual crosstable
  const fixedCols = ["Rk", "Name", "Rtg", "Pts"];
  const playerCols = rows.map((_, i) => String(i + 1));
  const headers = [...fixedCols, ...playerCols];

  addReportHeader(sheet, tournament, "Crosstable", headers.length);

  const headerRow = sheet.getRow(5);
  headers.forEach((h, i) => { headerRow.getCell(i + 1).value = h; });
  styleHeaderRow(sheet, 5, headers.length);

  rows.forEach((cr, i) => {
    const r = sheet.getRow(6 + i);
    r.getCell(1).value = cr.rank;
    r.getCell(2).value = cr.name;
    r.getCell(3).value = cr.rating;
    r.getCell(4).value = cr.score;
    cr.cells.forEach((cell, j) => {
      const col = fixedCols.length + 1 + j;
      if (cell === null) {
        r.getCell(col).value = "X";
      } else if (cell.results.length > 0) {
        r.getCell(col).value = cell.results.map((res) => res.score).join(" ");
      }
    });
    addRowBorders(sheet, 6 + i, headers.length);
  });

  autoFitColumns(sheet, 5);
  return wb;
}

// --- Builder: Progress table (Fortschrittstabelle) ---

export interface ProgressWorkbookLabels {
  title: string;
  rank: string;
  name: string;
  team: string;
  points: string;
  matchPoints: string;
  gamePoints: string;
  round: (roundNumber: number) => string;
  white: string;
  black: string;
  /** The legend of struck matches (`reports.struckLegend`), printed under the table when one is struck. */
  struckLegend?: string;
}

/** English fallback; the route passes the request locale's `reports.progress*` strings. */
export const DEFAULT_PROGRESS_LABELS: ProgressWorkbookLabels = {
  title: "Progress table",
  rank: "Rk",
  name: "Name",
  team: "Team",
  points: "Pts",
  matchPoints: "MP",
  gamePoints: "GP",
  round: (n) => `R${n}`,
  white: "w",
  black: "b",
  struckLegend: STRUCK_LEGEND_EN,
};

/** Running-score column header (Σ is language-neutral). */
const CUMULATIVE_HEADER = "Σ";

/** Excel sheet names: at most 31 chars and none of `[ ] : * ? / \`. */
function progressSheetName(title: string): string {
  return title.replace(/[[\]:*?/\\]/g, " ").slice(0, 31).trim() || "Progress";
}

/**
 * Two columns per round: the cell text ("12w1", "3+", "+") and the running
 * score after that round as a number, so the sheet stays computable.
 */
export async function buildProgressWorkbook(
  tournament: TournamentInfo,
  table: ProgressTable,
  labels: ProgressWorkbookLabels = DEFAULT_PROGRESS_LABELS,
  workbook?: ExcelJS.Workbook,
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  const sheet = wb.addWorksheet(progressSheetName(labels.title));
  const colors = { white: labels.white, black: labels.black };

  const headers = [
    labels.rank,
    labels.name,
    ...table.roundNumbers.flatMap((n) => [labels.round(n), CUMULATIVE_HEADER]),
    labels.points,
  ];
  addReportHeader(sheet, tournament, labels.title, headers.length);
  const headerRow = sheet.getRow(5);
  headers.forEach((h, i) => { headerRow.getCell(i + 1).value = h; });
  styleHeaderRow(sheet, 5, headers.length);
  sheet.views = [{ state: "frozen", xSplit: 2, ySplit: 5 }];

  table.rows.forEach((row, i) => {
    const r = sheet.getRow(6 + i);
    r.getCell(1).value = row.position;
    r.getCell(2).value = row.name;
    row.cells.forEach((cell, j) => {
      const col = 3 + j * 2;
      const text = formatProgressCell(cell, colors);
      if (text) r.getCell(col).value = text;
      r.getCell(col).alignment = { horizontal: "center" };
      r.getCell(col + 1).value = cell.cumulative;
    });
    r.getCell(headers.length).value = row.score;
    r.getCell(headers.length).font = { bold: true };
    addRowBorders(sheet, 6 + i, headers.length);
  });

  autoFitColumns(sheet, 5);
  return wb;
}

/** Team variant: cell = opponent position + board points; Σ = running match points. */
export async function buildTeamProgressWorkbook(
  tournament: TournamentInfo,
  table: TeamProgressTable,
  labels: ProgressWorkbookLabels = DEFAULT_PROGRESS_LABELS,
  workbook?: ExcelJS.Workbook,
  /** A league division's footnotes (`table.notes`, translated; review finding 12). */
  notes?: ExcelLeagueNotes,
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  const sheet = wb.addWorksheet(progressSheetName(labels.title));

  const headers = [
    labels.rank,
    labels.team,
    ...table.roundNumbers.flatMap((n) => [labels.round(n), CUMULATIVE_HEADER]),
    labels.matchPoints,
    labels.gamePoints,
  ];
  addReportHeader(sheet, tournament, labels.title, headers.length);
  const headerRow = sheet.getRow(5);
  headers.forEach((h, i) => { headerRow.getCell(i + 1).value = h; });
  styleHeaderRow(sheet, 5, headers.length);
  sheet.views = [{ state: "frozen", xSplit: 2, ySplit: 5 }];

  table.rows.forEach((row, i) => {
    const r = sheet.getRow(6 + i);
    r.getCell(1).value = row.position;
    r.getCell(2).value = notes && row.deducted ? `${row.name} *` : row.name;
    row.cells.forEach((cell, j) => {
      const col = 3 + j * 2;
      const text = formatTeamProgressCell(cell);
      if (text) r.getCell(col).value = text;
      r.getCell(col).alignment = { horizontal: "center" };
      if (cell.struck) r.getCell(col).font = { strike: true };
      r.getCell(col + 1).value = cell.cumulativeMatchPoints;
    });
    r.getCell(headers.length - 1).value = row.matchPoints;
    r.getCell(headers.length - 1).font = { bold: true };
    r.getCell(headers.length).value = row.gamePoints;
    addRowBorders(sheet, 6 + i, headers.length);
  });
  const struck = teamProgressHasStruck(table);
  if (struck) {
    sheet.getRow(7 + table.rows.length).getCell(1).value = labels.struckLegend ?? STRUCK_LEGEND_EN;
  }
  writeLeagueNotes(sheet, 6 + table.rows.length + (struck ? 1 : 0), notes);

  autoFitColumns(sheet, 5);
  return wb;
}

/** The knockout progress table's strings (F-C3), translated by the caller. */
export interface KnockoutProgressWorkbookLabels {
  title: string;
  name: string;
  team: string;
  place: string;
  white: string;
  black: string;
  tiebreak: (own: string, opponent: string) => string;
  won: string;
  lost: string;
  open: string;
  /** A column's header ("Final", "Losers R2", …: `knockoutProgressColumnLabel`). */
  column: (column: KnockoutProgressColumn, table: KnockoutProgressTable) => string;
}

/** Match-outcome column header (language-neutral, like Σ). */
const OUTCOME_HEADER = "±";

/**
 * A bracket's progress table (KNOCKOUT, KNOCKOUT_TEAM; F-C3): two columns per
 * bracket round — the cell text ("5w1", "3 1½–½ TB 1–0", "+") and whether the
 * match was won or lost — and the bracket rank last.
 */
export async function buildKnockoutProgressWorkbook(
  tournament: TournamentInfo,
  table: KnockoutProgressTable,
  labels: KnockoutProgressWorkbookLabels,
  workbook?: ExcelJS.Workbook,
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  const sheet = wb.addWorksheet(progressSheetName(labels.title));
  const outcome = { won: labels.won, lost: labels.lost, open: labels.open };

  const headers = [
    "#",
    table.team ? labels.team : labels.name,
    ...table.columns.flatMap((column) => [labels.column(column, table), OUTCOME_HEADER]),
    labels.place,
  ];
  addReportHeader(sheet, tournament, labels.title, headers.length);
  const headerRow = sheet.getRow(5);
  headers.forEach((h, i) => { headerRow.getCell(i + 1).value = h; });
  styleHeaderRow(sheet, 5, headers.length);
  sheet.views = [{ state: "frozen", xSplit: 2, ySplit: 5 }];

  table.rows.forEach((row, i) => {
    const r = sheet.getRow(6 + i);
    r.getCell(1).value = row.position;
    r.getCell(2).value = row.name;
    row.cells.forEach((cell, j) => {
      const col = 3 + j * 2;
      const text = formatKnockoutProgressCell(cell, labels);
      if (text) r.getCell(col).value = text;
      r.getCell(col).alignment = { horizontal: "center" };
      if (cell.outcome) r.getCell(col + 1).value = outcome[cell.outcome];
    });
    r.getCell(headers.length).value = row.rank;
    r.getCell(headers.length).font = { bold: true };
    addRowBorders(sheet, 6 + i, headers.length);
  });

  autoFitColumns(sheet, 5);
  return wb;
}

// --- Builder: Statistics ---

export async function buildStatisticsWorkbook(
  tournament: TournamentInfo,
  stats: TournamentStatistics,
  workbook?: ExcelJS.Workbook,
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Statistics");
  const colCount = 2;

  addReportHeader(sheet, tournament, "Tournament Statistics", colCount);

  let row = 5;

  // Section: Player Counts
  sheet.mergeCells(row, 1, row, colCount);
  sheet.getCell(row, 1).value = "Player Counts";
  sheet.getCell(row, 1).font = { bold: true, size: 11 };
  row++;

  const counts = stats.playerCounts;
  const countRows: [string, number][] = [
    ["Total Players", counts.total],
    ["Active", counts.active],
    ["Titled", counts.titled],
    ["FIDE Rated", counts.ratedFide],
    ["Nationally Rated", counts.ratedNational],
    ["Unrated", counts.unrated],
    ["Male", counts.male],
    ["Female", counts.female],
  ];
  for (const [label, value] of countRows) {
    sheet.getCell(row, 1).value = label;
    sheet.getCell(row, 2).value = value;
    addRowBorders(sheet, row, colCount);
    row++;
  }

  row++;

  // Section: FIDE Rating Stats
  if (stats.ratingStats.fide) {
    sheet.mergeCells(row, 1, row, colCount);
    sheet.getCell(row, 1).value = "FIDE Rating Statistics";
    sheet.getCell(row, 1).font = { bold: true, size: 11 };
    row++;

    const rs = stats.ratingStats.fide;
    const ratingRows: [string, number][] = [
      ["Minimum", rs.min],
      ["Maximum", rs.max],
      ["Average", rs.average],
      ["Median", rs.median],
    ];
    for (const [label, value] of ratingRows) {
      sheet.getCell(row, 1).value = label;
      sheet.getCell(row, 2).value = value;
      addRowBorders(sheet, row, colCount);
      row++;
    }
    row++;
  }

  // Section: Rating Distribution
  if (stats.ratingDistribution.length > 0) {
    sheet.mergeCells(row, 1, row, colCount);
    sheet.getCell(row, 1).value = "Rating Distribution";
    sheet.getCell(row, 1).font = { bold: true, size: 11 };
    row++;

    sheet.getCell(row, 1).value = "Range";
    sheet.getCell(row, 2).value = "Count";
    styleHeaderRow(sheet, row, colCount);
    row++;

    for (const bucket of stats.ratingDistribution) {
      sheet.getCell(row, 1).value = bucket.bucket;
      sheet.getCell(row, 2).value = bucket.count;
      addRowBorders(sheet, row, colCount);
      row++;
    }
    row++;
  }

  // Section: Federations
  if (stats.federationBreakdown.length > 0) {
    sheet.mergeCells(row, 1, row, colCount);
    sheet.getCell(row, 1).value = "Federations";
    sheet.getCell(row, 1).font = { bold: true, size: 11 };
    row++;

    sheet.getCell(row, 1).value = "Federation";
    sheet.getCell(row, 2).value = "Count";
    styleHeaderRow(sheet, row, colCount);
    row++;

    for (const fed of stats.federationBreakdown) {
      sheet.getCell(row, 1).value = fed.federation;
      sheet.getCell(row, 2).value = fed.count;
      addRowBorders(sheet, row, colCount);
      row++;
    }
    row++;
  }

  // Section: Titles
  if (stats.titleDistribution.length > 0) {
    sheet.mergeCells(row, 1, row, colCount);
    sheet.getCell(row, 1).value = "Titles";
    sheet.getCell(row, 1).font = { bold: true, size: 11 };
    row++;

    sheet.getCell(row, 1).value = "Title";
    sheet.getCell(row, 2).value = "Count";
    styleHeaderRow(sheet, row, colCount);
    row++;

    for (const t of stats.titleDistribution) {
      sheet.getCell(row, 1).value = t.title;
      sheet.getCell(row, 2).value = t.count;
      addRowBorders(sheet, row, colCount);
      row++;
    }
  }

  autoFitColumns(sheet, 5);
  return wb;
}

// --- Builder: Norm List ---

export async function buildNormListWorkbook(
  tournament: TournamentInfo,
  eligibilities: PlayerNormEligibility[],
  workbook?: ExcelJS.Workbook,
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Norm List");
  const headers = ["#", "Name", "Rating", "Score", "Perf", "GM", "IM", "WGM", "WIM"];

  addReportHeader(sheet, tournament, "Norm Eligibility List", headers.length);

  // As the print report: without a norm achiever there is no list.
  if (!eligibilities.some((p) => p.norms.some((n) => n.achieved))) {
    sheet.getCell(5, 1).value = "No players achieved a norm";
    autoFitColumns(sheet, 5);
    return wb;
  }

  const headerRow = sheet.getRow(5);
  headers.forEach((h, i) => {
    headerRow.getCell(i + 1).value = h;
  });
  styleHeaderRow(sheet, 5, headers.length);
  sheet.views = [{ state: "frozen" as const, ySplit: 5 }];

  eligibilities.forEach((p, i) => {
    const row = sheet.getRow(6 + i);
    row.getCell(1).value = i + 1;
    row.getCell(2).value = p.playerName;
    row.getCell(3).value = p.fideRating;
    row.getCell(4).value = p.score;

    // Performance rating from first norm result
    const perf = p.norms.length > 0 ? p.norms[0].performanceRating : 0;
    row.getCell(5).value = perf;

    // Norm columns
    const normTypes = ["GM", "IM", "WGM", "WIM"] as const;
    const hasAnyAchieved = p.norms.some((n) => n.achieved);

    normTypes.forEach((nt, j) => {
      const norm = p.norms.find((n) => n.normType === nt);
      if (!norm) {
        row.getCell(6 + j).value = "\u2014"; // em dash
      } else {
        row.getCell(6 + j).value = norm.achieved ? "\u2713" : "\u2717";
      }
    });

    if (hasAnyAchieved) {
      for (let c = 1; c <= headers.length; c++) {
        row.getCell(c).font = { bold: true };
      }
    }

    addRowBorders(sheet, 6 + i, headers.length);
  });

  autoFitColumns(sheet, 5);
  return wb;
}

// --- Builder: IT3 Tournament Report ---

export async function buildIT3Workbook(
  tournament: IT3TournamentInfo,
  stats: TournamentStatistics,
  normAchievers: { name: string; rating: number; performance: number; norm: string }[],
  workbook?: ExcelJS.Workbook,
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("IT3");
  const colCount = 2;

  addReportHeader(sheet, tournament, "IT3 Tournament Report", colCount);

  let row = 5;

  // Section A: Tournament Information
  sheet.mergeCells(row, 1, row, colCount);
  sheet.getCell(row, 1).value = "A. Tournament Information";
  sheet.getCell(row, 1).font = { bold: true, size: 11 };
  row++;

  const sectionA: [string, string][] = [
    ["Name", tournament.name],
    ["Type", tournament.type],
    ["Federation", tournament.federation ?? ""],
    ["Location", tournament.location ?? ""],
    ["Date From", tournament.dateFrom ? formatDateDDMMYYYY(tournament.dateFrom) : ""],
    ["Date To", tournament.dateTo ? formatDateDDMMYYYY(tournament.dateTo) : ""],
    ["Time Control", tournament.timeControl ?? ""],
    ["Time Control Type", tournament.timeControlType ?? ""],
    ["Rounds", String(tournament.rounds)],
  ];
  for (const [label, value] of sectionA) {
    sheet.getCell(row, 1).value = label;
    sheet.getCell(row, 2).value = value;
    addRowBorders(sheet, row, colCount);
    row++;
  }
  row++;

  // Section B: Player Statistics
  sheet.mergeCells(row, 1, row, colCount);
  sheet.getCell(row, 1).value = "B. Player Statistics";
  sheet.getCell(row, 1).font = { bold: true, size: 11 };
  row++;

  const sectionB: [string, string | number][] = [
    ["Total Players", stats.playerCounts.total],
    ["FIDE Rated", stats.playerCounts.ratedFide],
    ["Titled Players", stats.playerCounts.titled],
    ["Federations", stats.federationBreakdown.length],
  ];
  for (const [label, value] of sectionB) {
    sheet.getCell(row, 1).value = label;
    sheet.getCell(row, 2).value = value;
    addRowBorders(sheet, row, colCount);
    row++;
  }
  row++;

  // Section C: Arbiters
  sheet.mergeCells(row, 1, row, colCount);
  sheet.getCell(row, 1).value = "C. Arbiters";
  sheet.getCell(row, 1).font = { bold: true, size: 11 };
  row++;

  const sectionC: [string, string][] = [
    ["Chief Arbiter", tournament.chiefArbiter ?? ""],
    ["Chief Arbiter FIDE ID", tournament.chiefArbiterFideId ?? ""],
    ["Deputy Chief Arbiter", tournament.deputyChiefArbiter ?? ""],
  ];
  for (const [label, value] of sectionC) {
    sheet.getCell(row, 1).value = label;
    sheet.getCell(row, 2).value = value;
    addRowBorders(sheet, row, colCount);
    row++;
  }
  if (tournament.arbiters.length > 0) {
    for (const arbiter of tournament.arbiters) {
      sheet.getCell(row, 1).value = "Arbiter";
      sheet.getCell(row, 2).value = arbiter;
      addRowBorders(sheet, row, colCount);
      row++;
    }
  }
  row++;

  // Section D: Norm Achievers
  sheet.mergeCells(row, 1, row, colCount);
  sheet.getCell(row, 1).value = "D. Norm Achievers";
  sheet.getCell(row, 1).font = { bold: true, size: 11 };
  row++;

  if (normAchievers.length > 0) {
    const normHeaders = ["Name", "Rating", "Perf", "Norm"];
    const normColCount = normHeaders.length;
    const hRow = sheet.getRow(row);
    normHeaders.forEach((h, i) => {
      hRow.getCell(i + 1).value = h;
    });
    styleHeaderRow(sheet, row, normColCount);
    row++;

    for (const na of normAchievers) {
      sheet.getCell(row, 1).value = na.name;
      sheet.getCell(row, 2).value = na.rating;
      sheet.getCell(row, 3).value = na.performance;
      sheet.getCell(row, 4).value = na.norm;
      addRowBorders(sheet, row, normColCount);
      row++;
    }
  } else {
    sheet.getCell(row, 1).value = "No norm achievements";
    row++;
  }

  autoFitColumns(sheet, 5);
  return wb;
}

// --- Builder: IT1 Certificate of Title Result ---

function gameScoreLabel(score: number): string {
  if (score === 0.5) return "½"; // ½
  return score % 1 === 0 ? String(score) : score.toFixed(1);
}

/**
 * Strip characters Excel rejects in worksheet names: `* ? : \ / [ ]`, plus
 * leading/trailing single quotes. Collapses runs of whitespace and falls back
 * to a non-empty default (blank names also error in Excel).
 */
function sanitizeSheetName(raw: string, fallback = "IT1"): string {
  const cleaned = raw
    .replace(/[*?:\\/[\]]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^'+|'+$/g, "")
    .trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

/**
 * Unique, Excel-safe (≤31 chars) worksheet name. Dedup is case-insensitive.
 * `fallback` is what an entirely illegal/blank name degrades to — the IT1 report
 * predates every other caller, so it stays the default.
 */
function uniqueSheetName(
  base: string,
  used: Set<string>,
  fallback = "IT1",
): string {
  const clean = sanitizeSheetName(base, fallback);
  // A mid-string quote can land on the slice boundary, so re-trim after cutting.
  const finalize = (s: string): string => {
    const t = s.replace(/^'+|'+$/g, "").trim();
    return t.length > 0 ? t : fallback;
  };
  let name = finalize(clean.slice(0, 31));
  let n = 2;
  while (used.has(name.toLowerCase())) {
    const suffix = ` (${n++})`;
    name = finalize(clean.slice(0, 31 - suffix.length)) + suffix;
  }
  used.add(name.toLowerCase());
  return name;
}

export async function buildIT1Workbook(
  tournament: IT1TournamentInfo,
  certificates: TitleCertificate[],
  workbook?: ExcelJS.Workbook,
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  const reportTitle = "Certificate of Title Result (IT1)";

  if (certificates.length === 0) {
    const sheet = wb.addWorksheet("IT1");
    addReportHeader(sheet, tournament, reportTitle, 2);
    sheet.getCell(5, 1).value = "No title results";
    return wb;
  }

  const usedNames = new Set<string>();

  for (const cert of certificates) {
    const sheet = wb.addWorksheet(
      uniqueSheetName(`IT1 - ${cert.playerName}`, usedNames),
    );
    const colCount = 8;

    addReportHeader(sheet, tournament, reportTitle, colCount);

    let row = 5;
    const labelValue = (label: string, value: string | number): void => {
      sheet.getCell(row, 1).value = label;
      sheet.getCell(row, 2).value = value;
      addRowBorders(sheet, row, 2);
      row++;
    };
    const sectionTitle = (title: string): void => {
      sheet.mergeCells(row, 1, row, colCount);
      sheet.getCell(row, 1).value = title;
      sheet.getCell(row, 1).font = { bold: true, size: 11 };
      row++;
    };

    // Player
    sectionTitle("Player");
    labelValue(
      "Name",
      cert.title ? `${cert.title} ${cert.playerName}` : cert.playerName,
    );
    labelValue("FIDE ID", cert.fideId ?? "");
    labelValue("Federation", cert.federation ?? "");
    labelValue(
      "Date of Birth",
      cert.birthDate ? formatDateDDMMYYYY(cert.birthDate) : "",
    );
    labelValue("Rating", cert.rating || "");
    labelValue(
      "Title norm achieved",
      cert.achievedNorms.map((n) => n.normType).join(", "),
    );
    row++;

    // Tournament
    sectionTitle("Tournament Details");
    labelValue("Federation", tournament.federation ?? "");
    labelValue("Type", tournament.type);
    labelValue("Time Control", tournament.timeControl ?? "");
    labelValue("Rounds", tournament.rounds);
    labelValue("Chief Arbiter", tournament.chiefArbiter ?? "");
    labelValue("Chief Arbiter FIDE ID", tournament.chiefArbiterFideId ?? "");
    row++;

    // Games
    sectionTitle("Games");
    const headers = [
      "Rd",
      "Opponent",
      "FIDE ID",
      "Fed",
      "Title",
      "Rating",
      "Color",
      "Result",
    ];
    const headerRow = sheet.getRow(row);
    headers.forEach((h, i) => {
      headerRow.getCell(i + 1).value = h;
    });
    styleHeaderRow(sheet, row, colCount);
    row++;

    for (const g of cert.games) {
      const r = sheet.getRow(row);
      r.getCell(1).value = g.round;
      r.getCell(2).value = g.opponentName;
      r.getCell(3).value = g.opponentFideId ?? "";
      r.getCell(4).value = g.opponentFederation ?? "";
      r.getCell(5).value = g.opponentTitle ?? "";
      r.getCell(6).value = g.opponentRating || "";
      r.getCell(7).value = g.color === "white" ? "White" : "Black";
      r.getCell(8).value = gameScoreLabel(g.score);
      addRowBorders(sheet, row, colCount);
      row++;
    }
    row++;

    // Summary
    sectionTitle("Summary");
    labelValue("Games Played", cert.gameCount);
    labelValue("Score", gameScoreLabel(cert.score));
    labelValue("Average Opponent Rating (Ra)", cert.averageOpponentRating);
    labelValue("Rating Performance (Rp)", cert.performanceRating);
    for (const n of cert.achievedNorms) {
      labelValue(
        `${n.normType} Norm`,
        `${n.performanceRating} (required ${n.requiredPerformance})`,
      );
    }

    autoFitColumns(sheet, 5);
  }

  return wb;
}

// --- Builder: Arbiter Report ---

export async function buildArbiterReportWorkbook(
  tournament: IT3TournamentInfo,
  playerCount: number,
  fideRatedCount: number,
  workbook?: ExcelJS.Workbook,
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Arbiter Report");
  const colCount = 2;

  addReportHeader(sheet, tournament, "Arbiter Report", colCount);

  let row = 5;

  // Tournament Details
  sheet.mergeCells(row, 1, row, colCount);
  sheet.getCell(row, 1).value = "Tournament Details";
  sheet.getCell(row, 1).font = { bold: true, size: 11 };
  row++;

  const details: [string, string | number][] = [
    ["Name", tournament.name],
    ["Type", tournament.type],
    ["Federation", tournament.federation ?? ""],
    ["Location", tournament.location ?? ""],
    ["Date From", tournament.dateFrom ? formatDateDDMMYYYY(tournament.dateFrom) : ""],
    ["Date To", tournament.dateTo ? formatDateDDMMYYYY(tournament.dateTo) : ""],
    ["Time Control", tournament.timeControl ?? ""],
    ["Rounds", tournament.rounds],
    ["Total Players", playerCount],
    ["FIDE Rated Players", fideRatedCount],
  ];
  for (const [label, value] of details) {
    sheet.getCell(row, 1).value = label;
    sheet.getCell(row, 2).value = value;
    addRowBorders(sheet, row, colCount);
    row++;
  }
  row++;

  // Arbiter Details
  sheet.mergeCells(row, 1, row, colCount);
  sheet.getCell(row, 1).value = "Arbiter Details";
  sheet.getCell(row, 1).font = { bold: true, size: 11 };
  row++;

  const arbiterDetails: [string, string][] = [
    ["Chief Arbiter", tournament.chiefArbiter ?? ""],
    ["Chief Arbiter FIDE ID", tournament.chiefArbiterFideId ?? ""],
    ["Deputy Chief Arbiter", tournament.deputyChiefArbiter ?? ""],
  ];
  for (const [label, value] of arbiterDetails) {
    sheet.getCell(row, 1).value = label;
    sheet.getCell(row, 2).value = value;
    addRowBorders(sheet, row, colCount);
    row++;
  }
  for (const arbiter of tournament.arbiters) {
    sheet.getCell(row, 1).value = "Arbiter";
    sheet.getCell(row, 2).value = arbiter;
    addRowBorders(sheet, row, colCount);
    row++;
  }

  autoFitColumns(sheet, 5);
  return wb;
}

// --- Builder: Player Cards ---

export async function buildPlayerCardsWorkbook(
  tournament: TournamentInfo,
  cards: PlayerCardData[],
  workbook?: ExcelJS.Workbook,
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();

  for (const card of cards) {
    // Excel sheet name limit: 31 characters
    const rawName = `${card.startingRank} - ${card.name}`;
    const sheetName = rawName.length > 31 ? rawName.slice(0, 31) : rawName;
    const sheet = wb.addWorksheet(sheetName);

    let row = 1;

    // Player header
    const titleStr = card.title ? `${card.title} ` : "";
    sheet.getCell(row, 1).value = `${titleStr}${card.name}`;
    sheet.getCell(row, 1).font = { bold: true, size: 14 };
    row++;

    // Info row
    const infoParts: string[] = [];
    if (card.ratingInternational > 0) infoParts.push(`FIDE: ${card.ratingInternational}`);
    if (card.ratingNational > 0)
      infoParts.push(`Nat: ${formatDwzWithIndex(card.ratingNational, card.dwzIndex)}`);
    if (card.federation) infoParts.push(`Fed: ${card.federation}`);
    if (card.fideId) infoParts.push(`FIDE ID: ${card.fideId}`);
    sheet.getCell(row, 1).value = infoParts.join(" | ");
    row++;
    row++;

    // Round-by-round table
    const headers = ["Rd", "Opponent", "Rtg", "Color", "Result"];
    const hRow = sheet.getRow(row);
    headers.forEach((h, i) => {
      hRow.getCell(i + 1).value = h;
    });
    styleHeaderRow(sheet, row, headers.length);
    row++;

    for (const rd of card.rounds) {
      sheet.getCell(row, 1).value = rd.roundNumber;
      sheet.getCell(row, 2).value = rd.opponentName ?? "bye";
      sheet.getCell(row, 3).value = rd.opponentRating ?? "";
      sheet.getCell(row, 4).value = rd.color ?? "";
      sheet.getCell(row, 5).value = formatResult(rd.result);
      addRowBorders(sheet, row, headers.length);
      row++;
    }

    // Summary row
    row++;
    sheet.getCell(row, 1).value = "Total Score";
    sheet.getCell(row, 2).value = formatScore(card.totalScore);
    sheet.getCell(row, 1).font = { bold: true };
    if (card.performanceRating > 0) {
      sheet.getCell(row, 3).value = "Performance";
      sheet.getCell(row, 4).value = card.performanceRating;
      sheet.getCell(row, 3).font = { bold: true };
    }

    autoFitColumns(sheet, 1);
  }

  return wb;
}

// --- Builder: FIDE Rating Report (RTG) ---

/**
 * Official FIDE rating report (docs/plans/fide-endorsement.md, Workstream C):
 * one worksheet, one block per player — the opponent list with Rc, per-game
 * W/We (Table 8.1a, 400-point rule), the K used and the ΔR total. Numbers come
 * pre-computed from `buildFideRatingReport`; this builder only renders.
 */
export async function buildFideRatingReportWorkbook(
  tournament: TournamentInfo,
  report: FideRatingReport,
  workbook?: ExcelJS.Workbook,
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("FIDE Rating Report");
  const headers = ["Rd", "Opponent", "FIDE ID", "Rc", "W", "We", "Rated"];
  const colCount = headers.length;

  addReportHeader(sheet, tournament, "FIDE Rating Report (RTG)", colCount);

  // Row 4 (the Chess960-note slot): federation + time-control flavor — which
  // FIDE rating list (standard / rapid / blitz) this report feeds.
  const meta = [
    report.tournament.federation
      ? `Federation: ${report.tournament.federation}`
      : null,
    report.tournament.timeControlType
      ? `Rating list: ${report.tournament.timeControlType}`
      : null,
    report.tournament.timeControl
      ? `Time control: ${report.tournament.timeControl}`
      : null,
  ]
    .filter(Boolean)
    .join(" | ");
  if (meta) {
    if (colCount > 1) sheet.mergeCells(4, 1, 4, colCount);
    const cell = sheet.getCell(4, 1);
    cell.value = meta;
    cell.font = { italic: true };
  }

  let row = 5;
  for (const player of report.players) {
    // Player line
    if (colCount > 1) sheet.mergeCells(row, 1, row, colCount);
    const playerCell = sheet.getCell(row, 1);
    const idPart = player.fideId ? ` (${player.fideId})` : "";
    const roPart = player.ratingOld > 0 ? `Ro ${player.ratingOld}` : "unrated";
    playerCell.value = `${player.name}${idPart} — ${roPart} · K ${player.k}`;
    playerCell.font = { bold: true, size: 11 };
    row++;

    // Games table
    const hRow = sheet.getRow(row);
    headers.forEach((h, i) => {
      hRow.getCell(i + 1).value = h;
    });
    styleHeaderRow(sheet, row, colCount);
    row++;

    for (const game of player.games) {
      const r = sheet.getRow(row);
      r.getCell(1).value = game.roundNumber;
      r.getCell(2).value = game.opponentName;
      r.getCell(3).value = game.opponentFideId ?? "";
      r.getCell(4).value = game.rc > 0 ? game.rc : "";
      const wCell = r.getCell(5);
      wCell.value = game.w;
      wCell.numFmt = "0.0";
      const weCell = r.getCell(6);
      if (game.we !== null) {
        weCell.value = game.we;
        weCell.numFmt = "0.00";
      } else {
        weCell.value = "—";
      }
      r.getCell(7).value = game.counted ? "✓" : "—";
      addRowBorders(sheet, row, colCount);
      row++;
    }

    // Totals
    if (player.insufficient) {
      const r = sheet.getRow(row);
      r.getCell(1).value = "No rated games";
      r.getCell(1).font = { italic: true };
      row++;
    } else {
      const totals = sheet.getRow(row);
      totals.getCell(1).value = "Total";
      totals.getCell(4).value = player.gamesCounted;
      const wTot = totals.getCell(5);
      wTot.value = player.w;
      wTot.numFmt = "0.0";
      const weTot = totals.getCell(6);
      weTot.value = player.we;
      weTot.numFmt = "0.00";
      for (let c = 1; c <= colCount; c++) {
        totals.getCell(c).font = { bold: true };
      }
      row++;

      const deltaRow = sheet.getRow(row);
      deltaRow.getCell(1).value = "ΔR = K · (W − We)";
      const rawCell = deltaRow.getCell(4);
      rawCell.value = player.deltaRaw;
      rawCell.numFmt = "0.00";
      deltaRow.getCell(5).value = "Rounded";
      deltaRow.getCell(6).value = player.delta;
      deltaRow.getCell(7).value = player.ratingNew;
      for (let c = 1; c <= colCount; c++) {
        deltaRow.getCell(c).font = { bold: true };
      }
      row++;
    }

    row++; // blank line between players
  }

  autoFitColumns(sheet, 5);
  return wb;
}

// --- Builder: Multi-stage pipeline (one sheet per stage + Gesamtwertung) ---

/**
 * Excel export of a multi-stage pipeline (docs/plans/multi-stage-pipeline.md
 * §Exports): one worksheet per stage, plus one combined "Gesamtwertung" sheet
 * built from `src/lib/stages/final-ranking.ts`.
 *
 * Why one sheet per stage rather than one whole-tournament table: round numbering
 * is continuous across stages, so a single standings sheet would fold the
 * knockout's games into the qualifier's Buchholz — the same reason
 * `GET /standings` refuses to answer a pipeline unscoped. Each stage therefore
 * gets the table its own system actually has:
 *
 * - **score** (Swiss / RR, individual or team) → the EXISTING standings layout,
 *   written by the same block writer the classic `Standings R<n>` sheet uses.
 * - **grouped** (grouped round-robin) → one standings block per `StageGroup`,
 *   because "rank 1" has to mean "rank 1 of this group".
 * - **results** (knockout / placement / a Stichkampf) → a results list per round,
 *   headed by the stage's own round LABEL ("Viertelfinale", "Stichkampf"), since a
 *   bracket has no score column and its rank IS the result. The bracket's ranking,
 *   where the caller has one, is appended below the games.
 *
 * Everything user-visible that is not tournament data (sheet names, report titles,
 * the PARTIAL banner, status words) is passed in already translated — this module
 * has no translator, exactly like every other builder in this file, and the route
 * owns `getTranslations`. Column headers stay English, consistent with every other
 * sheet the exporter writes.
 */

/** A score stage's sheet: the classic standings table. */
export interface StagePipelineScoreSheet {
  kind: "score";
  sheetName: string;
  reportTitle: string;
  isTeam: boolean;
  standings: StandingsResult | null;
  teamStandings: TeamStandingsResult | null;
}

/** A grouped round-robin stage's sheet: one standings block per group. */
export interface StagePipelineGroupedSheet {
  kind: "grouped";
  sheetName: string;
  reportTitle: string;
  isTeam: boolean;
  groups: {
    label: string;
    standings: StandingsResult | null;
    teamStandings: TeamStandingsResult | null;
  }[];
}

/** A bracket stage's sheet: the games, round by round, with the stage's labels. */
export interface StagePipelineResultsSheet {
  kind: "results";
  sheetName: string;
  reportTitle: string;
  isTeam: boolean;
  rounds: {
    /** Rendered round label ("Viertelfinale", "Runde 5 (Vorrunde)", "Stichkampf"). */
    label: string;
    pairings: IndividualPairing[];
    teamPairings: TeamMatch[];
  }[];
  /** Bracket ranking (rank + name), appended under the games when present. */
  ranking?: { rank: number; name: string }[];
  rankingTitle?: string;
}

export type StagePipelineSheet =
  | StagePipelineScoreSheet
  | StagePipelineGroupedSheet
  | StagePipelineResultsSheet;

/** One row of the combined "Gesamtwertung" sheet. */
export interface StageOverallRow {
  rank: number;
  name: string;
  score: number;
  /** Name of the stage the entrant exited at (its last played stage). */
  stageName: string;
  /** Rank inside that stage's own table; null while still competing there. */
  stageRank: number | null;
  /** Already-translated status word ("", "zurückgezogen", "noch im Turnier"). */
  status: string;
}

export interface StageOverallSheet {
  sheetName: string;
  reportTitle: string;
  /**
   * Translated "this is not the final result yet" banner, or null when the
   * pipeline's terminal stage is COMPLETED (`FinalRanking.status === "FINAL"`).
   */
  partialNote: string | null;
  rows: StageOverallRow[];
}

const STAGE_OVERALL_HEADERS = [
  "Rank",
  "Name",
  "Score",
  "Stage",
  "Stage Rank",
  "Status",
];

/** Merged, bold section title inside a stage sheet (group label / round label). */
function addSectionTitle(
  sheet: ExcelJS.Worksheet,
  row: number,
  title: string,
  columnCount: number,
): void {
  if (columnCount > 1) sheet.mergeCells(row, 1, row, columnCount);
  const cell = sheet.getCell(row, 1);
  cell.value = title;
  cell.font = { bold: true, size: 11 };
}

function writeStageScoreSheet(
  sheet: ExcelJS.Worksheet,
  tournament: TournamentInfo,
  data: StagePipelineScoreSheet,
): void {
  const standings = data.isTeam ? data.teamStandings : data.standings;
  const headerCount = data.isTeam
    ? data.teamStandings
      ? teamStandingsHeaders(data.teamStandings).length
      : 5
    : data.standings
      ? individualStandingsHeaders(data.standings).length
      : 4;

  addReportHeader(sheet, tournament, data.reportTitle, headerCount);
  sheet.views = [{ state: "frozen", ySplit: 5 }];

  if (!standings) {
    // A stage that has not started yet: say so instead of writing empty headers.
    sheet.getCell(5, 1).value = "No standings yet";
  } else if (data.isTeam && data.teamStandings) {
    writeTeamStandingsBlock(sheet, data.teamStandings, 5);
  } else if (data.standings) {
    writeIndividualStandingsBlock(sheet, data.standings, 5);
  }

  autoFitColumns(sheet, 5);
}

function writeStageGroupedSheet(
  sheet: ExcelJS.Worksheet,
  tournament: TournamentInfo,
  data: StagePipelineGroupedSheet,
): void {
  const headerCount = Math.max(
    ...data.groups.map((group) =>
      data.isTeam
        ? group.teamStandings
          ? teamStandingsHeaders(group.teamStandings).length
          : 5
        : group.standings
          ? individualStandingsHeaders(group.standings).length
          : 4,
    ),
    2,
  );

  addReportHeader(sheet, tournament, data.reportTitle, headerCount);

  let row = 5;
  for (const group of data.groups) {
    addSectionTitle(sheet, row, group.label, headerCount);
    row++;
    if (data.isTeam && group.teamStandings) {
      row = writeTeamStandingsBlock(sheet, group.teamStandings, row);
    } else if (!data.isTeam && group.standings) {
      row = writeIndividualStandingsBlock(sheet, group.standings, row);
    }
    row++; // blank line between groups
  }

  autoFitColumns(sheet, 5);
}

function writeStageResultsSheet(
  sheet: ExcelJS.Worksheet,
  tournament: TournamentInfo,
  data: StagePipelineResultsSheet,
): void {
  addReportHeader(sheet, tournament, data.reportTitle, RESULT_HEADERS.length);

  let row = 5;
  for (const round of data.rounds) {
    addSectionTitle(sheet, row, round.label, RESULT_HEADERS.length);
    row++;
    row = data.isTeam
      ? writeTeamResultsBlock(sheet, round.teamPairings, row)
      : writeIndividualResultsBlock(sheet, round.pairings, row);
    row++; // blank line between rounds
  }

  if (data.ranking && data.ranking.length > 0) {
    addSectionTitle(
      sheet,
      row,
      data.rankingTitle ?? "Ranking",
      RESULT_HEADERS.length,
    );
    row++;
    const headers = ["Rank", "Name"];
    const hRow = sheet.getRow(row);
    headers.forEach((h, i) => { hRow.getCell(i + 1).value = h; });
    styleHeaderRow(sheet, row, headers.length);
    row++;
    for (const entry of data.ranking) {
      const r = sheet.getRow(row);
      r.getCell(1).value = entry.rank;
      r.getCell(2).value = entry.name;
      addRowBorders(sheet, row, headers.length);
      row++;
    }
  }

  autoFitColumns(sheet, 5);
}

function writeStageOverallSheet(
  sheet: ExcelJS.Worksheet,
  tournament: TournamentInfo,
  data: StageOverallSheet,
): void {
  const columnCount = STAGE_OVERALL_HEADERS.length;
  addReportHeader(sheet, tournament, data.reportTitle, columnCount);

  // PARTIAL banner on row 4 — the same slot the Chess960 note uses — so a reader
  // can never mistake a provisional table for the Endstand. Shifts data by one.
  let noteOffset = 0;
  if (data.partialNote) {
    if (columnCount > 1) sheet.mergeCells(4, 1, 4, columnCount);
    const cell = sheet.getCell(4, 1);
    cell.value = data.partialNote;
    cell.font = { italic: true, bold: true };
    noteOffset = 1;
  }

  const headerRow = 5 + noteOffset;
  const hRow = sheet.getRow(headerRow);
  STAGE_OVERALL_HEADERS.forEach((h, i) => { hRow.getCell(i + 1).value = h; });
  styleHeaderRow(sheet, headerRow, columnCount);
  sheet.views = [{ state: "frozen", ySplit: headerRow }];

  data.rows.forEach((row, i) => {
    const r = sheet.getRow(headerRow + 1 + i);
    r.getCell(1).value = row.rank;
    r.getCell(2).value = row.name;
    r.getCell(3).value = row.score;
    r.getCell(4).value = row.stageName;
    r.getCell(5).value = row.stageRank ?? "";
    r.getCell(6).value = row.status;
    addRowBorders(sheet, headerRow + 1 + i, columnCount);
  });

  autoFitColumns(sheet, headerRow);
}

/**
 * One worksheet per stage (in pipeline order) plus the combined ranking sheet.
 *
 * Sheet names are the arbiter's own stage names, sanitized to Excel's rules and
 * de-duplicated case-insensitively (two stages may legitimately be called
 * "Stichkampf"); the combined sheet's name comes from the caller's translation.
 */
export async function buildStagePipelineWorkbook(
  tournament: TournamentInfo,
  stages: StagePipelineSheet[],
  overall: StageOverallSheet | null,
  workbook?: ExcelJS.Workbook,
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  const used = new Set<string>(
    wb.worksheets.map((sheet) => sheet.name.toLowerCase()),
  );

  for (const [index, stage] of stages.entries()) {
    const sheet = wb.addWorksheet(
      uniqueSheetName(stage.sheetName, used, `Stage ${index + 1}`),
    );
    if (stage.kind === "score") {
      writeStageScoreSheet(sheet, tournament, stage);
    } else if (stage.kind === "grouped") {
      writeStageGroupedSheet(sheet, tournament, stage);
    } else {
      writeStageResultsSheet(sheet, tournament, stage);
    }
  }

  if (overall) {
    const sheet = wb.addWorksheet(
      uniqueSheetName(overall.sheetName, used, "Overall"),
    );
    writeStageOverallSheet(sheet, tournament, overall);
  }

  return wb;
}

// --- Builders: league reports (team leagues, Phase 6) ---

/** A cell of the league tables: text, a number (with its numFmt), or empty. */
type LeagueCell = string | number | { value: number; numFmt: string } | null;

/** One table: header row + data rows at `row`; returns the first free row below it. */
function writeLeagueTable(sheet: ExcelJS.Worksheet, row: number, headers: readonly string[], rows: readonly LeagueCell[][]): number {
  const hRow = sheet.getRow(row);
  headers.forEach((h, i) => { hRow.getCell(i + 1).value = h; });
  styleHeaderRow(sheet, row, headers.length);
  rows.forEach((cells, i) => {
    const r = sheet.getRow(row + 1 + i);
    cells.forEach((c, j) => {
      const cell = r.getCell(j + 1);
      if (c !== null && typeof c === "object") {
        cell.value = c.value;
        cell.numFmt = c.numFmt;
      } else if (c !== null) {
        cell.value = c;
      }
    });
    addRowBorders(sheet, row + 1 + i, headers.length);
  });
  return row + 1 + rows.length;
}

/** A bold section title in column A. */
function writeLeagueSection(sheet: ExcelJS.Worksheet, row: number, title: string): void {
  const cell = sheet.getCell(row, 1);
  cell.value = title;
  cell.font = { bold: true, size: 11 };
}

const pct = (p: number | null): LeagueCell => (p === null ? null : { value: p, numFmt: "0.0" });
const titled = (name: string, title: string | null) => (title ? `${title} ${name}` : name);

/** The rows of a top-scorer / best-percentage list (columns as the print report). */
const STAT_LINE_HEADERS = ["Rank", "Name", "Team", "Rtg", "Games", "Pts", "%", "FF won", "FF lost", "Perf"] as const;
const BOARD_ENTRY_HEADERS = ["Rank", "Name", "Team", "Rtg", "Games", "Pts", "%"] as const;
const NO_GAMES = "No games counted yet.";

export interface LeagueTopScorersExcelData {
  stats: {
    minGames: number;
    topScorers: readonly LeagueStatLineRow[];
    bestPercentage: readonly LeagueStatLineRow[];
    perBoard: readonly { board: number; entries: readonly LeagueBoardEntryRow[] }[];
  };
}
export interface LeagueStatLineRow {
  rank: number;
  name: string;
  title: string | null;
  rating: number;
  teams: readonly { name: string }[];
  games: number;
  points: number;
  percentage: number | null;
  forfeitWins: number;
  forfeitLosses: number;
  performance: number | null;
  official: boolean;
}
export interface LeagueBoardEntryRow {
  rank: number;
  name: string;
  title: string | null;
  rating: number;
  teamName: string;
  games: number;
  points: number;
  percentage: number;
}

/**
 * League top scorers (one sheet): the top scorers, the best percentage (at
 * least the minimum games), the best per board (one table per board), then
 * the footnotes of the counting rules (translated, like the table notes).
 * The data is the print report's (`loadLeagueTopScorers`).
 */
export async function buildLeagueTopScorersWorkbook(
  tournament: TournamentInfo,
  data: LeagueTopScorersExcelData,
  notes: ExcelLeagueNotes | undefined,
  workbook?: ExcelJS.Workbook,
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Top Scorers");
  addReportHeader(sheet, tournament, "League Top Scorers", STAT_LINE_HEADERS.length);
  const lineRows = (lines: readonly LeagueStatLineRow[]): LeagueCell[][] =>
    lines.map((l) => [
      l.rank,
      `${titled(l.name, l.title)}${l.official ? " †" : ""}`,
      l.teams.map((x) => x.name).join(", "),
      l.rating || null,
      l.games,
      l.points,
      pct(l.percentage),
      l.forfeitWins,
      l.forfeitLosses,
      l.performance,
    ]);
  const list = (row: number, title: string, lines: readonly LeagueStatLineRow[]): number => {
    writeLeagueSection(sheet, row, title);
    if (lines.length === 0) {
      sheet.getCell(row + 1, 1).value = NO_GAMES;
      return row + 3;
    }
    return writeLeagueTable(sheet, row + 1, STAT_LINE_HEADERS, lineRows(lines)) + 1;
  };
  let row = list(5, "Top scorers", data.stats.topScorers);
  row = list(row, `Best percentage (at least ${data.stats.minGames} games)`, data.stats.bestPercentage);
  writeLeagueSection(sheet, row, "Best per board");
  row += 1;
  if (data.stats.perBoard.length === 0) {
    sheet.getCell(row, 1).value = NO_GAMES;
    row += 2;
  }
  for (const board of data.stats.perBoard) {
    writeLeagueSection(sheet, row, `Board ${board.board}`);
    if (board.entries.length === 0) {
      sheet.getCell(row + 1, 1).value = NO_GAMES;
      row += 3;
      continue;
    }
    row =
      writeLeagueTable(
        sheet,
        row + 1,
        BOARD_ENTRY_HEADERS,
        board.entries.map((e) => [e.rank, titled(e.name, e.title), e.teamName, e.rating || null, e.games, e.points, pct(e.percentage)]),
      ) + 1;
  }
  writeLeagueNotes(sheet, row - 1, notes);
  autoFitColumns(sheet, 5);
  return wb;
}

export interface LeagueTeamSeasonExcelSheet {
  name: string;
  clubName: string | null;
  withdrawn: boolean;
  fixtures: readonly {
    roundNumber: number;
    at: Date | null;
    venue: string | null;
    home: boolean;
    opponent: string | null;
    ownScore: number | null;
    opponentScore: number | null;
    unconfirmed: boolean;
    postponed: boolean;
  }[];
  squad: readonly {
    name: string;
    title: string | null;
    rating: number;
    rosterBoard: number | null;
    active: boolean;
    stats: {
      appearances: number;
      games: number;
      points: number;
      percentage: number | null;
      forfeitWins: number;
      forfeitLosses: number;
      performance: number | null;
      official: boolean;
    } | null;
  }[];
}

const FIXTURE_HEADERS = ["Rd", "Date", "H/A", "Opponent", "Result", "Venue"] as const;

/** The words inside the season sheets' cells, translated like the print report's (headers stay English). */
export interface LeagueTeamSeasonExcelLabels {
  home: string;
  away: string;
  bye: string;
  unconfirmed: string;
  postponed: string;
  substitute: string;
  inactive: string;
  withdrawn: string;
}

export const DEFAULT_LEAGUE_TEAM_SEASON_LABELS: LeagueTeamSeasonExcelLabels = {
  home: "H",
  away: "A",
  bye: "bye",
  unconfirmed: "unconfirmed",
  postponed: "postponed",
  substitute: "Sub",
  inactive: "inactive",
  withdrawn: "withdrawn",
};
const SQUAD_HEADERS = ["Bd", "Name", "Rtg", "Apps", "Games", "Pts", "%", "FF won", "FF lost", "Perf"] as const;

/**
 * Team season sheets: one sheet per team (named after the team; the route's
 * safe workbook makes the names legal and unique) — its fixtures with date
 * (league time zone), home / away, opponent, result and venue, then its
 * squad with appearances, games, points, percentage, forfeits and
 * performance, then the footnotes. The data is the print report's
 * (`loadLeagueTeamSeason`). A division without teams gets one sheet saying so.
 */
export async function buildLeagueTeamSeasonWorkbook(
  tournament: TournamentInfo,
  teams: readonly LeagueTeamSeasonExcelSheet[],
  notes: ExcelLeagueNotes | undefined,
  workbook?: ExcelJS.Workbook,
  labels: LeagueTeamSeasonExcelLabels = DEFAULT_LEAGUE_TEAM_SEASON_LABELS,
): Promise<ExcelJS.Workbook> {
  const wb = workbook ?? new ExcelJS.Workbook();
  if (teams.length === 0) {
    const sheet = wb.addWorksheet("Team Season");
    addReportHeader(sheet, tournament, "Team Season Sheets", FIXTURE_HEADERS.length);
    sheet.getCell(5, 1).value = "No teams.";
    return wb;
  }
  for (const team of teams) {
    const sheet = wb.addWorksheet(team.name);
    addReportHeader(
      sheet,
      tournament,
      `Team Season Sheet — ${team.name}${team.withdrawn ? ` (${labels.withdrawn})` : ""}${team.clubName ? ` — Club: ${team.clubName}` : ""}`,
      SQUAD_HEADERS.length,
    );
    writeLeagueSection(sheet, 5, "Fixtures");
    let row: number;
    if (team.fixtures.length === 0) {
      sheet.getCell(6, 1).value = "No fixtures yet.";
      row = 8;
    } else {
      row =
        writeLeagueTable(
          sheet,
          6,
          FIXTURE_HEADERS,
          team.fixtures.map((f) => [
            f.roundNumber,
            `${f.at ? plainDateTime(f.at) : ""}${f.postponed ? ` (${labels.postponed})` : ""}`.trim() || null,
            f.opponent === null ? null : f.home ? labels.home : labels.away,
            f.opponent ?? labels.bye,
            `${f.ownScore !== null && f.opponentScore !== null ? `${formatScore(f.ownScore)} : ${formatScore(f.opponentScore)}` : ""}${f.unconfirmed ? ` (${labels.unconfirmed})` : ""}`.trim() || null,
            f.venue,
          ]),
        ) + 1;
    }
    writeLeagueSection(sheet, row, "Squad");
    if (team.squad.length === 0) {
      sheet.getCell(row + 1, 1).value = NO_GAMES;
      row += 3;
    } else {
      row =
        writeLeagueTable(
          sheet,
          row + 1,
          SQUAD_HEADERS,
          team.squad.map((p) => [
            p.rosterBoard ?? labels.substitute,
            `${titled(p.name, p.title)}${p.stats?.official ? " †" : ""}${p.active ? "" : ` (${labels.inactive})`}`,
            p.rating || null,
            p.stats?.appearances ?? 0,
            p.stats?.games ?? 0,
            p.stats?.points ?? 0,
            pct(p.stats?.percentage ?? null),
            p.stats?.forfeitWins ?? 0,
            p.stats?.forfeitLosses ?? 0,
            p.stats?.performance ?? null,
          ]),
        ) + 1;
    }
    writeLeagueNotes(sheet, row - 1, notes);
    autoFitColumns(sheet, 5);
  }
  return wb;
}
