// src/lib/export/__tests__/excel-stage-sheets.test.ts
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";
import {
  buildStagePipelineWorkbook,
  buildStandingsWorkbook,
  buildCrosstableWorkbook,
  buildResultsWorkbook,
  type StagePipelineSheet,
  type StageOverallSheet,
  type TournamentInfo,
  type IndividualPairing,
  type TeamMatch,
} from "../excel";
import type { StandingsResult } from "@/lib/tiebreak/types";
import type { TeamStandingsResult } from "@/lib/tiebreak/team-types";
import {
  PIN_EXCEL_TOURNAMENT,
  PIN_EXCEL_STANDINGS,
  PIN_EXCEL_CROSSTABLE,
  dumpWorkbook,
} from "./fixtures/single-stage-pins";

/**
 * Excel export of a multi-stage pipeline (docs/plans/multi-stage-pipeline.md
 * §Exports, Phase 11) plus the single-stage byte-identity pin.
 *
 * The golden fixture is the canonical v1 combo: a 4-player Swiss qualifier
 * ("Vorrunde") feeding a 2-round knockout ("Endrunde"), with the combined
 * "Gesamtwertung" on top.
 */

const tournament: TournamentInfo = {
  name: "Pipeline Open 2026",
  type: "SWISS",
  dateFrom: new Date("2026-05-01"),
  dateTo: new Date("2026-05-03"),
  location: "Stuttgart",
};

const qualifierStandings: StandingsResult = {
  rows: [
    {
      rank: 1,
      playerId: "p1",
      name: "Alpha, Ada",
      rating: 2200,
      currentRating: 2200,
      startingRank: 1,
      score: 3,
      tiebreaks: [{ type: "BUCHHOLZ", value: 4 }],
    },
    {
      rank: 2,
      playerId: "p2",
      name: "Bravo, Ben",
      rating: 2100,
      currentRating: 2100,
      startingRank: 2,
      score: 2,
      tiebreaks: [{ type: "BUCHHOLZ", value: 5 }],
    },
    {
      rank: 3,
      playerId: "p3",
      name: "Charlie, Cid",
      rating: 2000,
      currentRating: 2000,
      startingRank: 3,
      score: 1,
      tiebreaks: [{ type: "BUCHHOLZ", value: 5 }],
    },
    {
      rank: 4,
      playerId: "p4",
      name: "Delta, Dee",
      rating: 1900,
      currentRating: 1900,
      startingRank: 4,
      score: 0,
      tiebreaks: [{ type: "BUCHHOLZ", value: 6 }],
    },
  ],
  tiebreakColumns: [{ type: "BUCHHOLZ", abbreviation: "BH" }],
  ratingPreviewOrder: "DWZ_FIRST",
};

const bracketPairings = (
  white: string,
  black: string,
  result: string,
): IndividualPairing[] => [
  {
    boardNumber: 1,
    whitePlayer: { name: white, startingRank: 1 },
    blackPlayer: { name: black, startingRank: 2 },
    result,
  },
];

const stageSheets: StagePipelineSheet[] = [
  {
    kind: "score",
    sheetName: "Vorrunde",
    reportTitle: "Vorrunde — Tabelle",
    isTeam: false,
    standings: qualifierStandings,
    teamStandings: null,
  },
  {
    kind: "results",
    sheetName: "Endrunde",
    reportTitle: "Endrunde — Ergebnisse",
    isTeam: false,
    rounds: [
      {
        label: "Halbfinale",
        pairings: bracketPairings("Alpha, Ada", "Delta, Dee", "WHITE_WIN"),
        teamPairings: [],
      },
      {
        label: "Finale",
        pairings: bracketPairings("Alpha, Ada", "Bravo, Ben", "DRAW"),
        teamPairings: [],
      },
    ],
    ranking: [
      { rank: 1, name: "Alpha, Ada" },
      { rank: 2, name: "Bravo, Ben" },
    ],
    rankingTitle: "Platzierung",
  },
];

const overall: StageOverallSheet = {
  sheetName: "Gesamtwertung",
  reportTitle: "Gesamtwertung (alle Stufen)",
  partialNote: null,
  rows: [
    {
      rank: 1,
      name: "Alpha, Ada",
      score: 0,
      stageName: "Endrunde",
      stageRank: 1,
      status: "",
    },
    {
      rank: 2,
      name: "Bravo, Ben",
      score: 0,
      stageName: "Endrunde",
      stageRank: 2,
      status: "",
    },
    {
      rank: 3,
      name: "Charlie, Cid",
      score: 1,
      stageName: "Vorrunde",
      stageRank: 3,
      status: "",
    },
    {
      rank: 4,
      name: "Delta, Dee",
      score: 0,
      stageName: "Vorrunde",
      stageRank: 4,
      status: "zurückgezogen",
    },
  ],
};

describe("buildStagePipelineWorkbook — sheet structure", () => {
  it("writes one sheet per stage, in pipeline order, plus Gesamtwertung last", async () => {
    const wb = await buildStagePipelineWorkbook(tournament, stageSheets, overall);
    expect(wb.worksheets.map((s) => s.name)).toEqual([
      "Vorrunde",
      "Endrunde",
      "Gesamtwertung",
    ]);
  });

  it("names sheets from the arbiter's stage names, deduped case-insensitively", async () => {
    const wb = await buildStagePipelineWorkbook(
      tournament,
      [
        { ...stageSheets[0], sheetName: "Stichkampf" },
        { ...stageSheets[1], sheetName: "stichkampf" },
      ],
      null,
    );
    expect(wb.worksheets.map((s) => s.name)).toEqual([
      "Stichkampf",
      "stichkampf (2)",
    ]);
  });

  it("sanitizes Excel-illegal characters and the 31-char limit", async () => {
    const wb = await buildStagePipelineWorkbook(
      tournament,
      [
        {
          ...stageSheets[0],
          sheetName: "Gruppe A/B: Vorrunde mit sehr langem Namen",
        },
      ],
      null,
    );
    const name = wb.worksheets[0].name;
    expect(name.length).toBeLessThanOrEqual(31);
    expect(name).not.toMatch(/[*?:\\/[\]]/);
  });

  it("falls back to a positional name when a stage name is unusable", async () => {
    const wb = await buildStagePipelineWorkbook(
      tournament,
      [{ ...stageSheets[0], sheetName: "///" }],
      null,
    );
    expect(wb.worksheets[0].name).toBe("Stage 1");
  });

  it("omits the Gesamtwertung sheet when no combined ranking exists", async () => {
    const wb = await buildStagePipelineWorkbook(tournament, stageSheets, null);
    expect(wb.worksheets.map((s) => s.name)).toEqual(["Vorrunde", "Endrunde"]);
  });

  it("appends into a caller-provided workbook without clobbering its sheets", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Starting Rank");
    await buildStagePipelineWorkbook(tournament, stageSheets, overall, wb);
    expect(wb.worksheets.map((s) => s.name)).toEqual([
      "Starting Rank",
      "Vorrunde",
      "Endrunde",
      "Gesamtwertung",
    ]);
  });
});

describe("buildStagePipelineWorkbook — score stage sheet", () => {
  it("renders the SAME table the classic standings sheet renders", async () => {
    const stageWb = await buildStagePipelineWorkbook(
      tournament,
      [stageSheets[0]],
      null,
    );
    const classicWb = await buildStandingsWorkbook(
      tournament,
      qualifierStandings,
      null,
      false,
      3,
    );
    const stageSheet = dumpWorkbook(stageWb)[0];
    const classicSheet = dumpWorkbook(classicWb)[0];

    // Row 3 is the report title and differs by design; everything from the
    // header row down must be identical, cell for cell.
    const fromHeader = (cells: Record<string, string>) =>
      Object.fromEntries(
        Object.entries(cells).filter(([key]) => Number(key.split(":")[0]) >= 5),
      );
    expect(fromHeader(stageSheet.cells)).toEqual(fromHeader(classicSheet.cells));
  });

  it("says so instead of writing empty headers for a stage with no table", async () => {
    const wb = await buildStagePipelineWorkbook(
      tournament,
      [
        {
          kind: "score",
          sheetName: "Endrunde",
          reportTitle: "Endrunde — Tabelle",
          isTeam: false,
          standings: null,
          teamStandings: null,
        },
      ],
      null,
    );
    expect(wb.worksheets[0].getCell(5, 1).value).toBe("No standings yet");
  });

  it("renders a team score stage with the team columns", async () => {
    const teamStandings: TeamStandingsResult = {
      rows: [
        {
          rank: 1,
          teamId: "t1",
          name: "SC Alpha",
          shortName: null,
          averageRating: 2100,
          startingRank: 1,
          matchPoints: 4,
          gamePoints: 6.5,
          tiebreaks: [{ type: "BUCHHOLZ", value: 8 }],
        },
      ],
      tiebreakColumns: [{ type: "BUCHHOLZ", abbreviation: "BH" }],
    };
    const wb = await buildStagePipelineWorkbook(
      tournament,
      [
        {
          kind: "score",
          sheetName: "Vorrunde",
          reportTitle: "Vorrunde — Tabelle",
          isTeam: true,
          standings: null,
          teamStandings,
        },
      ],
      null,
    );
    const sheet = wb.worksheets[0];
    expect([1, 2, 3, 4, 5, 6].map((c) => sheet.getCell(5, c).value)).toEqual([
      "Rank",
      "Team",
      "Avg Rtg",
      "MP",
      "GP",
      "BH",
    ]);
    expect(sheet.getCell(6, 2).value).toBe("SC Alpha");
    expect(sheet.getCell(6, 4).value).toBe(4);
  });
});

describe("buildStagePipelineWorkbook — grouped stage sheet", () => {
  it("writes one standings block per group, each headed by its label", async () => {
    const groupStandings = (name: string): StandingsResult => ({
      ...qualifierStandings,
      rows: [{ ...qualifierStandings.rows[0], name }],
    });
    const wb = await buildStagePipelineWorkbook(
      tournament,
      [
        {
          kind: "grouped",
          sheetName: "Gruppenphase",
          reportTitle: "Gruppenphase — Tabelle",
          isTeam: false,
          groups: [
            {
              label: "Gruppe A",
              standings: groupStandings("Alpha, Ada"),
              teamStandings: null,
            },
            {
              label: "Gruppe B",
              standings: groupStandings("Bravo, Ben"),
              teamStandings: null,
            },
          ],
        },
      ],
      null,
    );
    const sheet = wb.worksheets[0];
    expect(sheet.getCell(5, 1).value).toBe("Gruppe A");
    expect(sheet.getCell(6, 1).value).toBe("Rank");
    expect(sheet.getCell(7, 2).value).toBe("Alpha, Ada");
    // blank row 8, then group B's block
    expect(sheet.getCell(9, 1).value).toBe("Gruppe B");
    expect(sheet.getCell(10, 1).value).toBe("Rank");
    expect(sheet.getCell(11, 2).value).toBe("Bravo, Ben");
  });
});

describe("buildStagePipelineWorkbook — bracket stage sheet", () => {
  it("lists the games round by round under the stage's own round labels", async () => {
    const wb = await buildStagePipelineWorkbook(
      tournament,
      [stageSheets[1]],
      null,
    );
    const sheet = wb.worksheets[0];
    expect(sheet.getCell(5, 1).value).toBe("Halbfinale");
    expect([1, 2, 3, 4].map((c) => sheet.getCell(6, c).value)).toEqual([
      "Bd",
      "White",
      "Result",
      "Black",
    ]);
    expect(sheet.getCell(7, 2).value).toBe("1. Alpha, Ada");
    expect(sheet.getCell(7, 3).value).toBe("1 - 0");
    // blank row 8; second round starts at 9
    expect(sheet.getCell(9, 1).value).toBe("Finale");
    expect(sheet.getCell(11, 3).value).toBe("½ - ½");
    // ranking block below the games
    expect(sheet.getCell(13, 1).value).toBe("Platzierung");
    expect(sheet.getCell(14, 1).value).toBe("Rank");
    expect(sheet.getCell(15, 2).value).toBe("Alpha, Ada");
  });

  it("renders the same board tables the classic results sheet renders", async () => {
    const teamMatch: TeamMatch = {
      homeTeam: { name: "SC Alpha" },
      awayTeam: { name: "SF Bravo" },
      homeScore: 2.5,
      awayScore: 1.5,
      boardPairings: [
        {
          boardNumber: 1,
          whitePlayer: { name: "Alpha, Ada" },
          blackPlayer: { name: "Bravo, Ben" },
          result: "DRAW",
        },
      ],
    };
    const stageWb = await buildStagePipelineWorkbook(
      tournament,
      [
        {
          kind: "results",
          sheetName: "Endrunde",
          reportTitle: "Endrunde — Ergebnisse",
          isTeam: true,
          rounds: [{ label: "Finale", pairings: [], teamPairings: [teamMatch] }],
        },
      ],
      null,
    );
    const classicWb = await buildResultsWorkbook(
      tournament,
      [],
      6,
      [teamMatch],
      true,
    );
    const stageCells = dumpWorkbook(stageWb)[0].cells;
    const classicCells = dumpWorkbook(classicWb)[0].cells;
    // The stage sheet shifts everything one row down (the round-label line), so
    // compare its rows 6.. against the classic sheet's rows 5..
    const shifted = Object.fromEntries(
      Object.entries(stageCells)
        .filter(([key]) => Number(key.split(":")[0]) >= 6)
        .map(([key, value]) => {
          const [row, col] = key.split(":");
          return [`${Number(row) - 1}:${col}`, value];
        }),
    );
    const classicFromHeader = Object.fromEntries(
      Object.entries(classicCells).filter(
        ([key]) => Number(key.split(":")[0]) >= 5,
      ),
    );
    expect(shifted).toEqual(classicFromHeader);
  });
});

describe("buildStagePipelineWorkbook — Gesamtwertung sheet", () => {
  it("writes rank, name, score, exit stage, stage rank and status", async () => {
    const wb = await buildStagePipelineWorkbook(tournament, [], overall);
    const sheet = wb.getWorksheet("Gesamtwertung")!;
    expect(sheet.getCell(3, 1).value).toBe("Gesamtwertung (alle Stufen)");
    expect([1, 2, 3, 4, 5, 6].map((c) => sheet.getCell(5, c).value)).toEqual([
      "Rank",
      "Name",
      "Score",
      "Stage",
      "Stage Rank",
      "Status",
    ]);
    expect([1, 2, 3, 4, 5, 6].map((c) => sheet.getCell(6, c).value)).toEqual([
      1,
      "Alpha, Ada",
      0,
      "Endrunde",
      1,
      "",
    ]);
    expect(sheet.getCell(9, 2).value).toBe("Delta, Dee");
    expect(sheet.getCell(9, 4).value).toBe("Vorrunde");
    expect(sheet.getCell(9, 6).value).toBe("zurückgezogen");
  });

  it("stamps the PARTIAL banner above the table and shifts the rows down", async () => {
    const wb = await buildStagePipelineWorkbook(tournament, [], {
      ...overall,
      partialNote: "Zwischenstand",
    });
    const sheet = wb.getWorksheet("Gesamtwertung")!;
    expect(sheet.getCell(4, 1).value).toBe("Zwischenstand");
    expect(sheet.getCell(6, 1).value).toBe("Rank");
    expect(sheet.getCell(7, 2).value).toBe("Alpha, Ada");
  });

  it("leaves the stage-rank cell blank while an entrant is still competing", async () => {
    const wb = await buildStagePipelineWorkbook(tournament, [], {
      ...overall,
      rows: [
        {
          rank: 1,
          name: "Alpha, Ada",
          score: 2,
          stageName: "Endrunde",
          stageRank: null,
          status: "noch im Turnier",
        },
      ],
    });
    const sheet = wb.getWorksheet("Gesamtwertung")!;
    expect(sheet.getCell(6, 5).value).toBeFalsy();
    expect(sheet.getCell(6, 6).value).toBe("noch im Turnier");
  });
});

describe("single-stage byte-identity pin", () => {
  it("standings + crosstable workbooks are unchanged by the stage pipeline", async () => {
    const wb = new ExcelJS.Workbook();
    await buildStandingsWorkbook(
      PIN_EXCEL_TOURNAMENT,
      PIN_EXCEL_STANDINGS,
      null,
      false,
      3,
      wb,
    );
    await buildCrosstableWorkbook(
      PIN_EXCEL_TOURNAMENT,
      PIN_EXCEL_CROSSTABLE,
      [],
      false,
      wb,
    );
    const expected = JSON.parse(
      readFileSync(
        join(__dirname, "fixtures", "crafted", "single-stage-pin.excel.json"),
        "utf8",
      ),
    );
    expect(dumpWorkbook(wb)).toEqual(expected);
  });
});
