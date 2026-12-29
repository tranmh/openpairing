import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import {
  buildProgressWorkbook,
  buildTeamProgressWorkbook,
  DEFAULT_PROGRESS_LABELS,
  type TournamentInfo,
} from "../excel";
import { buildProgressTable, buildTeamProgressTable } from "@/lib/reports/progress";

const tournament: TournamentInfo = {
  name: "City Open 2026",
  type: "SWISS",
  dateFrom: new Date("2026-03-15"),
  dateTo: new Date("2026-03-17"),
  location: "Berlin",
};

const table = buildProgressTable(
  [
    { playerId: "a", name: "Anna", rank: 1, score: 1.5 },
    { playerId: "b", name: "Ben", rank: 2, score: 1 },
    { playerId: "c", name: "Cleo", rank: 3, score: 0.5 },
  ],
  [
    {
      roundNumber: 1,
      pairings: [
        { whitePlayerId: "a", blackPlayerId: "c", result: "WHITE_WIN" },
        { whitePlayerId: "b", blackPlayerId: null, result: "BYE" },
      ],
    },
    {
      roundNumber: 2,
      pairings: [
        { whitePlayerId: "b", blackPlayerId: "a", result: "DRAW" },
        { whitePlayerId: "c", blackPlayerId: null, result: "HALF_POINT_BYE" },
      ],
    },
  ],
);

describe("buildProgressWorkbook", () => {
  it("writes one cell + one running-score column per round and the total", async () => {
    const wb = await buildProgressWorkbook(tournament, table);
    const sheet = wb.getWorksheet("Progress table");
    expect(sheet).toBeDefined();
    expect(sheet!.getCell(3, 1).value).toBe("Progress table");

    const header = [1, 2, 3, 4, 5, 6, 7].map((c) => sheet!.getCell(5, c).value);
    expect(header).toEqual(["Rk", "Name", "R1", "Σ", "R2", "Σ", "Pts"]);

    // Anna: R1 beat #3 with white, R2 drew #2 with black.
    expect([1, 2, 3, 4, 5, 6, 7].map((c) => sheet!.getCell(6, c).value)).toEqual([
      1, "Anna", "3w1", 1, "2b½", 1.5, 1.5,
    ]);
    // Ben: bye then draw with white.
    expect(sheet!.getCell(7, 3).value).toBe("+");
    expect(sheet!.getCell(7, 5).value).toBe("1w½");
    // Cleo: half-point bye in R2.
    expect(sheet!.getCell(8, 5).value).toBe("½");
    expect(sheet!.getCell(8, 6).value).toBe(0.5);
  });

  it("uses localized labels and colour letters", async () => {
    const wb = await buildProgressWorkbook(tournament, table, {
      ...DEFAULT_PROGRESS_LABELS,
      title: "Fortschrittstabelle",
      rank: "Rg.",
      points: "Pkt.",
      white: "w",
      black: "s",
    });
    const sheet = wb.getWorksheet("Fortschrittstabelle");
    expect(sheet).toBeDefined();
    expect(sheet!.getCell(5, 1).value).toBe("Rg.");
    expect(sheet!.getCell(6, 5).value).toBe("2s½");
  });

  it("appends a sheet to an existing workbook (bulk mode)", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Other");
    await buildProgressWorkbook(tournament, table, DEFAULT_PROGRESS_LABELS, wb);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Other", "Progress table"]);
  });

  it("sanitizes characters Excel forbids in sheet names", async () => {
    const wb = await buildProgressWorkbook(tournament, table, {
      ...DEFAULT_PROGRESS_LABELS,
      title: "Progress [A/B]: final?",
    });
    expect(wb.worksheets[0].name).not.toMatch(/[[\]:*?/\\]/);
  });
});

describe("buildTeamProgressWorkbook", () => {
  it("writes opponent + board points and running match points", async () => {
    const teamTable = buildTeamProgressTable(
      [
        { teamId: "x", name: "Team X", rank: 1, matchPoints: 2, gamePoints: 3 },
        { teamId: "y", name: "Team Y", rank: 2, matchPoints: 0, gamePoints: 1 },
      ],
      [
        {
          roundNumber: 1,
          teamPairings: [{ homeTeamId: "x", awayTeamId: "y", homeScore: 3, awayScore: 1, boardPairings: [] }],
        },
      ],
      { pairingsAccordingTo: "MATCH_POINTS_2_1_0", matchPointsForBye: 2, pointsForBye: 0.5, boardCount: 4 },
    );
    const wb = await buildTeamProgressWorkbook({ ...tournament, type: "SWISS_TEAM" }, teamTable);
    const sheet = wb.worksheets[0];
    expect([1, 2, 3, 4, 5, 6].map((c) => sheet.getCell(5, c).value)).toEqual([
      "Rk", "Team", "R1", "Σ", "MP", "GP",
    ]);
    expect([1, 2, 3, 4, 5, 6].map((c) => sheet.getCell(6, c).value)).toEqual([
      1, "Team X", "2 3", 2, 2, 3,
    ]);
    expect(sheet.getCell(7, 3).value).toBe("1 1");
    expect(sheet.getCell(7, 4).value).toBe(0);
  });
});
