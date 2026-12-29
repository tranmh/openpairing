// src/lib/export/__tests__/fixtures/single-stage-pins.ts
/**
 * Shared crafted fixture for the **single-stage byte-identity pins** of the three
 * exporters (Phase 11 of docs/plans/multi-stage-pipeline.md §Exports).
 *
 * The stage pipeline must not move a single byte of a classic tournament's TRF,
 * DWZ or Excel output. The three `crafted/single-stage-pin.*` files were generated
 * from this fixture with the code as it stood BEFORE the stage-aware export work
 * (commit 83c2a0e) and are asserted verbatim afterwards, so any drift in the
 * shared code paths fails loudly instead of silently changing what an arbiter
 * uploads to FIDE or the DSB Wertungsportal.
 */
import type ExcelJS from "exceljs";
import type { TrfPlayer, TrfRound, TrfTournamentData } from "../../trf-export";
import type {
  DwzExportOptions,
  DwzGame,
  DwzPlayer,
  DwzTournamentData,
} from "../../dwz-export";
import type { TournamentInfo } from "../../excel";
import type { StandingsResult } from "@/lib/tiebreak/types";
import type { CrosstableRow } from "@/lib/reports/crosstable";

// ─── TRF ───────────────────────────────────────────────────────────────────

export const PIN_TRF_TOURNAMENT: TrfTournamentData = {
  name: "Pin Open 2026",
  city: "Göppingen",
  federation: "GER",
  chiefArbiter: "Schmidt, Jörg",
  deputyArbiter: null,
  dateFrom: new Date("2026-04-10"),
  dateTo: new Date("2026-04-12"),
  timeControl: "90/40+30+30",
  rounds: 3,
  remarks: null,
  type: "SWISS",
};

export const PIN_TRF_PLAYERS: TrfPlayer[] = [
  {
    id: "p1",
    name: "Carlsen, Magnus",
    startingRank: 1,
    title: "GM",
    ratingInternational: 2830,
    fideId: "1503014",
    birthDate: new Date("1990-11-30"),
    federation: "NOR",
    sex: "M",
  },
  {
    id: "p2",
    name: "Müller, Hans",
    startingRank: 2,
    title: null,
    ratingInternational: 2100,
    fideId: "4600001",
    birthDate: new Date("1985-01-01"),
    federation: "GER",
    sex: "M",
  },
  {
    id: "p3",
    name: "Novak, Petra",
    startingRank: 3,
    title: "WFM",
    ratingInternational: 1980,
    fideId: "4600002",
    birthDate: new Date("2004-07-19"),
    federation: "CZE",
    sex: "F",
  },
  {
    id: "p4",
    name: "Weber, Klaus",
    startingRank: 4,
    title: null,
    ratingInternational: 0,
    fideId: null,
    birthDate: null,
    federation: "GER",
    sex: null,
  },
];

export const PIN_TRF_ROUNDS: TrfRound[] = [
  {
    roundNumber: 1,
    pairings: [
      { whitePlayerId: "p1", blackPlayerId: "p4", result: "WHITE_WIN" },
      { whitePlayerId: "p3", blackPlayerId: "p2", result: "DRAW" },
    ],
  },
  {
    roundNumber: 2,
    pairings: [
      { whitePlayerId: "p2", blackPlayerId: "p1", result: "BLACK_WIN" },
      { whitePlayerId: "p4", blackPlayerId: null, result: "HALF_POINT_BYE" },
    ],
  },
  {
    roundNumber: 3,
    pairings: [
      { whitePlayerId: "p1", blackPlayerId: "p3", result: "WHITE_WIN_FORFEIT" },
      { whitePlayerId: "p2", blackPlayerId: "p4", result: "WHITE_WIN" },
    ],
  },
];

// ─── DWZ ───────────────────────────────────────────────────────────────────

export const PIN_DWZ_TOURNAMENT: DwzTournamentData = {
  id: "ckpinid0000000001",
  name: "Pin Open 2026",
  type: "SWISS",
  location: "Göppingen",
  timeControl: "90/40+30+30",
  dateFrom: new Date("2026-04-10"),
  dateTo: new Date("2026-04-12"),
  rounds: 3,
  website: null,
  remarks: null,
  ageGroups: null,
  sender: "Schmidt, Jörg",
};

export const PIN_DWZ_PLAYERS: DwzPlayer[] = [
  {
    startingRank: 1,
    name: "Carlsen, Magnus",
    ratingInternational: 2830,
    fideId: "1503014",
    nationalId: "C0101-1014",
    pkz: "10203040",
    club: "SC Göppingen",
    birthDate: new Date(Date.UTC(1990, 10, 30)),
    sex: "M",
    active: true,
  },
  {
    startingRank: 2,
    name: "Müller, Hans",
    ratingInternational: 2100,
    fideId: "4600001",
    nationalId: "C0101-1015",
    pkz: null,
    club: "SC Göppingen",
    birthDate: new Date(Date.UTC(1985, 0, 1)),
    sex: "M",
    active: true,
  },
  {
    startingRank: 3,
    name: "Novak, Petra",
    ratingInternational: 1980,
    fideId: "4600002",
    nationalId: null,
    pkz: null,
    club: null,
    birthDate: new Date(Date.UTC(2004, 6, 19)),
    sex: "F",
    active: true,
  },
  {
    startingRank: 4,
    name: "Weber, Klaus",
    ratingInternational: 0,
    fideId: null,
    nationalId: "C0102-77",
    pkz: null,
    club: "SF Ulm",
    birthDate: new Date(Date.UTC(1971, 3, 2)),
    sex: "M",
    active: false,
  },
];

export const PIN_DWZ_GAMES: DwzGame[] = [
  { round: 1, whiteStartingRank: 1, blackStartingRank: 4, result: "WHITE_WIN" },
  { round: 1, whiteStartingRank: 3, blackStartingRank: 2, result: "DRAW" },
  { round: 2, whiteStartingRank: 2, blackStartingRank: 1, result: "BLACK_WIN" },
  {
    round: 2,
    whiteStartingRank: 4,
    blackStartingRank: null,
    result: "HALF_POINT_BYE",
  },
  {
    round: 3,
    whiteStartingRank: 1,
    blackStartingRank: 3,
    result: "WHITE_WIN_FORFEIT",
  },
  { round: 3, whiteStartingRank: 2, blackStartingRank: 4, result: "WHITE_WIN" },
];

export const PIN_DWZ_OPTIONS: DwzExportOptions = {
  fileUUID: "99999999-8888-7777-6666-555555555555",
  creationDate: new Date("2026-04-13T08:30:00.000Z"),
  system: "OpenPairing2-Pin",
};

// ─── Excel ─────────────────────────────────────────────────────────────────

export const PIN_EXCEL_TOURNAMENT: TournamentInfo = {
  name: "Pin Open 2026",
  type: "SWISS",
  dateFrom: new Date("2026-04-10"),
  dateTo: new Date("2026-04-12"),
  location: "Göppingen",
};

export const PIN_EXCEL_STANDINGS: StandingsResult = {
  rows: [
    {
      rank: 1,
      playerId: "p1",
      name: "Carlsen, Magnus",
      rating: 2830,
      currentRating: 2830,
      startingRank: 1,
      score: 3,
      tiebreaks: [{ type: "BUCHHOLZ", value: 4.5 }],
    },
    {
      rank: 2,
      playerId: "p2",
      name: "Müller, Hans",
      rating: 2100,
      currentRating: 2100,
      startingRank: 2,
      score: 1.5,
      tiebreaks: [{ type: "BUCHHOLZ", value: 5 }],
    },
    {
      rank: 3,
      playerId: "p3",
      name: "Novak, Petra",
      rating: 1980,
      currentRating: 1980,
      startingRank: 3,
      score: 0.5,
      tiebreaks: [{ type: "BUCHHOLZ", value: 4.5 }],
    },
    {
      rank: 4,
      playerId: "p4",
      name: "Weber, Klaus",
      rating: 0,
      currentRating: 0,
      startingRank: 4,
      score: 0.5,
      tiebreaks: [{ type: "BUCHHOLZ", value: 4 }],
      withdrawn: true,
    },
  ],
  tiebreakColumns: [{ type: "BUCHHOLZ", abbreviation: "BH" }],
  ratingPreviewOrder: "DWZ_FIRST",
};

export const PIN_EXCEL_CROSSTABLE: CrosstableRow[] = [
  {
    playerId: "p1",
    name: "Carlsen, Magnus",
    rating: 2830,
    rank: 1,
    score: 3,
    cells: [
      null,
      { results: [{ score: "1", roundNumber: 2 }] },
      { results: [{ score: "+", roundNumber: 3 }] },
      { results: [{ score: "1", roundNumber: 1 }] },
    ],
  },
  {
    playerId: "p2",
    name: "Müller, Hans",
    rating: 2100,
    rank: 2,
    score: 1.5,
    cells: [
      { results: [{ score: "0", roundNumber: 2 }] },
      null,
      { results: [{ score: "½", roundNumber: 1 }] },
      { results: [{ score: "1", roundNumber: 3 }] },
    ],
  },
  {
    playerId: "p3",
    name: "Novak, Petra",
    rating: 1980,
    rank: 3,
    score: 0.5,
    cells: [
      { results: [{ score: "-", roundNumber: 3 }] },
      { results: [{ score: "½", roundNumber: 1 }] },
      null,
      { results: [] },
    ],
  },
  {
    playerId: "p4",
    name: "Weber, Klaus",
    rating: 0,
    rank: 4,
    score: 0.5,
    cells: [
      { results: [{ score: "0", roundNumber: 1 }] },
      { results: [{ score: "0", roundNumber: 3 }] },
      { results: [] },
      null,
    ],
  },
];

// ─── Workbook dump ─────────────────────────────────────────────────────────

export interface WorkbookDumpSheet {
  name: string;
  rowCount: number;
  columnWidths: (number | undefined)[];
  cells: Record<string, string>;
}

/**
 * Stable, diffable serialization of a workbook: sheet names in order, row count,
 * resolved column widths and every non-empty cell keyed `row:col`. Deliberately
 * NOT the `.xlsx` bytes — the zip embeds a creation timestamp, so a byte compare
 * of the archive would fail on every run while telling us nothing about content.
 */
export function dumpWorkbook(wb: ExcelJS.Workbook): WorkbookDumpSheet[] {
  return wb.worksheets.map((sheet) => {
    const cells: Record<string, string> = {};
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        const value = cell.value;
        if (value === null || value === undefined || value === "") return;
        cells[`${rowNumber}:${colNumber}`] = String(value);
      });
    });
    return {
      name: sheet.name,
      rowCount: sheet.rowCount,
      columnWidths: sheet.columns.map((column) => column.width),
      cells,
    };
  });
}
