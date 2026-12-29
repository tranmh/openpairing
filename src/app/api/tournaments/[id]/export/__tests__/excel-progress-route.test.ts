// src/app/api/tournaments/[id]/export/__tests__/excel-progress-route.test.ts
import { describe, test, expect, vi, beforeEach } from "vitest";
import ExcelJS from "exceljs";

/**
 * `GET /api/tournaments/[id]/export/excel?type=progress` — the progress table
 * (Fortschrittstabelle). Follows the crosstable's rules: individual and team
 * variants for SWISS / ROUND_ROBIN / WAM / SWISS_TEAM / RR_TEAM, the bracket's
 * table for KNOCKOUT + KNOCKOUT_TEAM (F-C3), stage workbook for a multi-stage
 * pipeline.
 */

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => {
    const t = (key: string, values?: Record<string, unknown>) =>
      `${ns ? `${ns}.` : ""}${key}${values ? JSON.stringify(values) : ""}`;
    return t;
  }),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentReadAccess: vi.fn(async () => ({ tournament: { id: "t1" } })),
}));

const buildStagePipelineExport = vi.fn();
vi.mock("@/lib/export/stage-workbook", () => ({
  buildStagePipelineExport: (...a: unknown[]) => buildStagePipelineExport(...a),
}));

const loadProgressTable = vi.fn();
const loadTeamProgressTable = vi.fn();
vi.mock("@/lib/reports/progress-data", () => ({
  loadProgressTable: (...a: unknown[]) => loadProgressTable(...a),
  loadTeamProgressTable: (...a: unknown[]) => loadTeamProgressTable(...a),
}));

const loadKnockoutProgressTable = vi.fn();
vi.mock("@/lib/reports/knockout-progress-data", () => ({
  loadKnockoutProgressTable: (...a: unknown[]) => loadKnockoutProgressTable(...a),
}));

const tournamentFindUnique = vi.fn();
const stageFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    stage: { findMany: (...a: unknown[]) => stageFindMany(...a) },
  },
}));

import { GET } from "@/app/api/tournaments/[id]/export/excel/route";
import { buildProgressTable, buildTeamProgressTable } from "@/lib/reports/progress";
import { buildKnockoutProgressTable } from "@/lib/reports/knockout-progress";

const params = Promise.resolve({ id: "t1" });
const req = (query: string) => new Request(`https://x/api/tournaments/t1/export/excel${query}`);

const TOURNAMENT = {
  id: "t1",
  name: "Progress Open",
  type: "SWISS",
  dateFrom: new Date("2026-05-01"),
  dateTo: new Date("2026-05-05"),
  location: "Stuttgart",
  rounds: 5,
  sortingDisplay: "NATIONAL_RATING",
  isSchoolTournament: false,
  chess960: false,
  chess960Mode: null,
  koTotalRounds: null,
  players: [],
  teams: [],
  roundsList: [],
};

const TABLE = buildProgressTable(
  [
    { playerId: "a", name: "Anna", rank: 1, score: 1 },
    { playerId: "b", name: "Ben", rank: 2, score: 0 },
  ],
  [{ roundNumber: 1, pairings: [{ whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN" }] }],
);
const TEAM_TABLE = buildTeamProgressTable(
  [
    { teamId: "x", name: "X", rank: 1, matchPoints: 2, gamePoints: 3 },
    { teamId: "y", name: "Y", rank: 2, matchPoints: 0, gamePoints: 1 },
  ],
  [{ roundNumber: 1, teamPairings: [{ homeTeamId: "x", awayTeamId: "y", homeScore: 3, awayScore: 1, boardPairings: [] }] }],
  { pairingsAccordingTo: "MATCH_POINTS_2_1_0", matchPointsForBye: 2, pointsForBye: 0.5, boardCount: 4 },
);

/** A two-player bracket: Anna beat Ben in the final. */
const KO_TABLE = (team: boolean) =>
  buildKnockoutProgressTable({
    entrants: [
      { id: "a", name: "Anna" },
      { id: "b", name: "Ben" },
    ],
    rounds: [
      {
        roundNumber: 1,
        koBracketType: "WINNER",
        koRoundIndex: 0,
        koTiebreakStage: null,
        koParentRoundNumber: null,
        koManualResolutions: null,
        games: [
          team
            ? { slot: 1, matchNumber: 1, a: "a", b: "b", aScore: 3, bScore: 1, open: 0 }
            : { slot: 1, matchNumber: 1, a: "a", b: "b", aScore: 1, bScore: 0, open: 0, result: "WHITE_WIN" },
        ],
      },
    ],
    ranks: new Map([
      ["a", 1],
      ["b", 2],
    ]),
    team,
    koTotalRounds: 1,
  });

async function readWorkbook(res: Response) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await res.arrayBuffer());
  return wb;
}

beforeEach(() => {
  vi.clearAllMocks();
  tournamentFindUnique.mockResolvedValue(TOURNAMENT);
  stageFindMany.mockResolvedValue([]);
  loadProgressTable.mockResolvedValue(TABLE);
  loadTeamProgressTable.mockResolvedValue(TEAM_TABLE);
  buildStagePipelineExport.mockImplementation(async () => ({
    xlsx: { writeBuffer: vi.fn(async () => Buffer.from("STAGE-WB")) },
    worksheets: [],
  }));
});

describe("single report", () => {
  test.each(["SWISS", "ROUND_ROBIN", "WAM"])("%s → individual progress sheet", async (type) => {
    tournamentFindUnique.mockResolvedValue({ ...TOURNAMENT, type });
    const res = await GET(req("?type=progress"), { params });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain('filename="progress-open-progress.xlsx"');
    expect(loadProgressTable).toHaveBeenCalledWith("t1");
    expect(loadTeamProgressTable).not.toHaveBeenCalled();
    const wb = await readWorkbook(res);
    const sheet = wb.getWorksheet("reports.progressTable")!;
    expect(sheet).toBeDefined();
    expect(sheet.getCell(5, 3).value).toBe('reports.progressColRound{"round":1}');
    // Localized colour letter from the reports bundle.
    expect(sheet.getCell(6, 3).value).toBe("2reports.progressColorWhite1");
  });

  test.each(["SWISS_TEAM", "RR_TEAM"])("%s → team progress sheet", async (type) => {
    tournamentFindUnique.mockResolvedValue({ ...TOURNAMENT, type });
    const res = await GET(req("?type=progress"), { params });
    expect(res.status).toBe(200);
    expect(loadTeamProgressTable).toHaveBeenCalledWith("t1");
    expect(loadProgressTable).not.toHaveBeenCalled();
    const wb = await readWorkbook(res);
    expect(wb.worksheets[0].getCell(6, 3).value).toBe("2 3");
  });

  test.each(["KNOCKOUT", "KNOCKOUT_TEAM"])("%s → the bracket's progress sheet (F-C3)", async (type) => {
    const team = type === "KNOCKOUT_TEAM";
    tournamentFindUnique.mockResolvedValue({ ...TOURNAMENT, type });
    loadKnockoutProgressTable.mockResolvedValue(KO_TABLE(team));
    const res = await GET(req("?type=progress"), { params });
    expect(res.status).toBe(200);
    expect(loadKnockoutProgressTable).toHaveBeenCalledWith("t1", type);
    expect(loadProgressTable).not.toHaveBeenCalled();
    expect(loadTeamProgressTable).not.toHaveBeenCalled();
    const sheet = (await readWorkbook(res)).getWorksheet("reports.progressTable")!;
    expect(sheet.getRow(5).values).toEqual([
      undefined,
      "#",
      team ? "reports.progressColTeam" : "reports.progressColName",
      "knockout.roundLabel.final",
      "±",
      "reports.progressColPlace",
    ]);
    expect(sheet.getRow(6).values).toEqual([
      undefined,
      1,
      "Anna",
      team ? "2 3–1" : "2reports.progressColorWhite1",
      "reports.progressKoWon",
      1,
    ]);
    expect(sheet.getRow(7).values).toEqual([
      undefined,
      2,
      "Ben",
      team ? "1 1–3" : "1reports.progressColorBlack0",
      "reports.progressKoLost",
      2,
    ]);
  });

  test("a multi-stage pipeline gets the stage workbook", async () => {
    stageFindMany.mockResolvedValue([
      { id: "s0", index: 0, name: "Vorrunde", pairingSystem: "SWISS", isPlayoff: false },
      { id: "s1", index: 1, name: "Finale", pairingSystem: "KNOCKOUT", isPlayoff: false },
    ]);
    const res = await GET(req("?type=progress"), { params });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("STAGE-WB");
    expect(loadProgressTable).not.toHaveBeenCalled();
  });
});

describe("bulk mode", () => {
  test("adds the progress sheet next to other reports", async () => {
    const res = await GET(req("?bulk=true&reports=starting-rank,progress"), { params });
    expect(res.status).toBe(200);
    const wb = await readWorkbook(res);
    expect(wb.worksheets.map((w) => w.name)).toContain("reports.progressTable");
  });

  // F-C3: the reports page offers a knockout's progress table, so the bulk
  // export builds it (it was refused by name before).
  test("builds the progress entry of a KO tournament", async () => {
    tournamentFindUnique.mockResolvedValue({ ...TOURNAMENT, type: "KNOCKOUT" });
    loadKnockoutProgressTable.mockResolvedValue(KO_TABLE(false));
    const res = await GET(req("?bulk=true&reports=starting-rank,progress"), { params });
    expect(res.status).toBe(200);
    const wb = await readWorkbook(res);
    expect(wb.worksheets.map((w) => w.name)).toContain("reports.progressTable");
    expect(loadProgressTable).not.toHaveBeenCalled();
  });
});
