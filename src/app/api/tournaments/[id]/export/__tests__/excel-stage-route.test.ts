// src/app/api/tournaments/[id]/export/__tests__/excel-stage-route.test.ts
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * `GET /api/tournaments/[id]/export/excel` for a multi-stage pipeline
 * (docs/plans/multi-stage-pipeline.md §Exports, Phase 11).
 *
 * A pipeline has no meaningful whole-tournament table (continuous round numbering
 * would fold the bracket's games into the qualifier's Buchholz), so the three
 * whole-tournament report types are answered with the stage-aware workbook — one
 * sheet per stage plus "Gesamtwertung" — and a bulk workbook gets those sheets
 * appended. Everything else, and every single-stage tournament, is untouched:
 * round-scoped reports need no stage awareness because round numbers are global.
 */

vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentReadAccess: vi.fn(async () => ({ tournament: { id: "t1" } })),
}));

const buildStagePipelineExport = vi.fn();
vi.mock("@/lib/export/stage-workbook", () => ({
  buildStagePipelineExport: (...a: unknown[]) => buildStagePipelineExport(...a),
}));

const calculateStandings = vi.fn();
const calculateTeamStandings = vi.fn();
vi.mock("@/lib/tiebreak/calculator", () => ({
  calculateStandings: (...a: unknown[]) => calculateStandings(...a),
}));
vi.mock("@/lib/tiebreak/team-calculator", () => ({
  calculateTeamStandings: (...a: unknown[]) => calculateTeamStandings(...a),
}));

const calculateKoStandings = vi.fn();
vi.mock("@/lib/knockout/ko-calculator", () => ({
  calculateKoStandings: (...a: unknown[]) => calculateKoStandings(...a),
  calculateTeamKoStandings: vi.fn(),
}));

const tournamentFindUnique = vi.fn();
const stageFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    stage: { findMany: (...a: unknown[]) => stageFindMany(...a) },
  },
}));

import { GET } from "@/app/api/tournaments/[id]/export/excel/route";

const params = Promise.resolve({ id: "t1" });
function req(query: string) {
  return new Request(`https://x/api/tournaments/t1/export/excel${query}`);
}

/** A stand-in workbook: only `xlsx.writeBuffer` is exercised by the route. */
function fakeWorkbook(marker = "STAGE-WB") {
  return {
    xlsx: { writeBuffer: vi.fn(async () => Buffer.from(marker)) },
    worksheets: [],
  };
}

function stage(over: Record<string, unknown>) {
  return {
    id: "s0",
    index: 0,
    name: "Vorrunde",
    pairingSystem: "SWISS",
    status: "COMPLETED",
    isPlayoff: false,
    rounds: 3,
    ...over,
  };
}

const TOURNAMENT = {
  id: "t1",
  name: "Pipeline Open",
  type: "SWISS",
  dateFrom: new Date("2026-05-01"),
  dateTo: new Date("2026-05-05"),
  location: "Stuttgart",
  rounds: 5,
  sortingDisplay: "DWZ",
  isSchoolTournament: false,
  chess960: false,
  chess960Mode: null,
  chess960Sp: null,
  koTotalRounds: 2,
  federation: "GER",
  timeControl: "90/40+30",
  timeControlType: "CLASSICAL",
  chiefArbiter: null,
  chiefArbiterFideId: null,
  deputyChiefArbiter: null,
  arbiters: null,
  players: [
    {
      id: "p1",
      name: "Alpha, Ada",
      title: null,
      ratingNational: 2000,
      ratingInternational: 2100,
      dwzIndex: 20,
      fideId: null,
      nationalId: null,
      federation: "GER",
      club: null,
      klassenstufe: null,
      sex: "F",
      active: true,
      birthDate: new Date("1995-01-01"),
      startingRank: 1,
    },
  ],
  teams: [],
  roundsList: [
    {
      roundNumber: 1,
      stageId: "s0",
      status: "COMPLETED",
      koBracketType: null,
      koRoundIndex: null,
      koTiebreakStage: null,
      chess960Sp: null,
      pairings: [],
      teamPairings: [],
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  tournamentFindUnique.mockResolvedValue(TOURNAMENT);
  stageFindMany.mockResolvedValue([stage({})]);
  calculateStandings.mockResolvedValue({
    rows: [],
    tiebreakColumns: [],
    ratingPreviewOrder: "DWZ_FIRST",
  });
  calculateTeamStandings.mockResolvedValue({ rows: [], tiebreakColumns: [] });
  buildStagePipelineExport.mockImplementation(async () => fakeWorkbook());
});

describe("single-stage tournaments never reach the stage path", () => {
  test("standings report builds the classic workbook", async () => {
    const res = await GET(req("?type=standings"), { params });
    expect(res.status).toBe(200);
    expect(buildStagePipelineExport).not.toHaveBeenCalled();
    expect(calculateStandings).toHaveBeenCalled();
    expect(res.headers.get("Content-Disposition")).toContain(
      'filename="pipeline-open-standings-round-1.xlsx"',
    );
  });

  test("a single-stage KO builds its crosstable ranked by the bracket (F-B6)", async () => {
    tournamentFindUnique.mockResolvedValue({ ...TOURNAMENT, type: "KNOCKOUT" });
    stageFindMany.mockResolvedValue([stage({ pairingSystem: "KNOCKOUT" })]);
    calculateKoStandings.mockResolvedValue({ entries: [], isComplete: false });
    const res = await GET(req("?type=crosstable"), { params });
    expect(res.status).toBe(200);
    expect(buildStagePipelineExport).not.toHaveBeenCalled();
    expect(calculateKoStandings).toHaveBeenCalledWith("t1", {});
  });

  test("bulk mode does not append stage sheets", async () => {
    const res = await GET(req("?bulk=true&reports=starting-rank"), { params });
    expect(res.status).toBe(200);
    expect(buildStagePipelineExport).not.toHaveBeenCalled();
  });
});

describe("a pipeline answers the whole-tournament reports with stage sheets", () => {
  beforeEach(() => {
    stageFindMany.mockResolvedValue([
      stage({}),
      stage({ id: "s1", index: 1, name: "Endrunde", pairingSystem: "KNOCKOUT" }),
    ]);
  });

  test.each(["standings", "standings-2col", "crosstable"])(
    "?type=%s → the stage workbook, not a whole-tournament table",
    async (type) => {
      const res = await GET(req(`?type=${type}`), { params });
      expect(res.status).toBe(200);
      expect(await res.text()).toBe("STAGE-WB");
      expect(buildStagePipelineExport).toHaveBeenCalledTimes(1);
      expect(calculateStandings).not.toHaveBeenCalled();
      expect(res.headers.get("Content-Disposition")).toContain(
        'filename="pipeline-open-stages.xlsx"',
      );
    },
  );

  test("round-scoped reports are untouched — round numbers are global", async () => {
    const res = await GET(req("?type=results&round=1"), { params });
    expect(res.status).toBe(200);
    expect(buildStagePipelineExport).not.toHaveBeenCalled();
  });

  test("a KO-first pipeline is not blocked by the single-stage KO gate", async () => {
    tournamentFindUnique.mockResolvedValue({ ...TOURNAMENT, type: "KNOCKOUT" });
    stageFindMany.mockResolvedValue([
      stage({ pairingSystem: "KNOCKOUT" }),
      stage({ id: "s1", index: 1, name: "Platzierung", pairingSystem: "PLACEMENT_BRACKET" }),
    ]);
    const res = await GET(req("?type=standings"), { params });
    expect(res.status).toBe(200);
    expect(buildStagePipelineExport).toHaveBeenCalledTimes(1);
  });

  test("bulk mode appends the stage sheets once and skips the flat tables", async () => {
    const res = await GET(
      req("?bulk=true&reports=starting-rank,standings:1,crosstable"),
      { params },
    );
    expect(res.status).toBe(200);
    expect(calculateStandings).not.toHaveBeenCalled();
    expect(calculateTeamStandings).not.toHaveBeenCalled();
    expect(buildStagePipelineExport).toHaveBeenCalledTimes(1);
    // Appended INTO the bulk workbook (a workbook argument was handed over).
    expect(buildStagePipelineExport.mock.calls[0][0].workbook).toBeTruthy();
  });

  test("bulk mode appends stage sheets even when no table report was ticked", async () => {
    await GET(req("?bulk=true&reports=starting-rank"), { params });
    expect(buildStagePipelineExport).toHaveBeenCalledTimes(1);
  });

  test("hands the stages, rounds and translated labels to the builder", async () => {
    await GET(req("?type=standings"), { params });
    const args = buildStagePipelineExport.mock.calls[0][0];
    expect(args.stages.map((s: { id: string }) => s.id)).toEqual(["s0", "s1"]);
    expect(args.rounds).toEqual([
      expect.objectContaining({ roundNumber: 1, stageId: "s0" }),
    ]);
    expect(args.tournamentInfo.name).toBe("Pipeline Open");
    expect(args.labels.overallSheet).toBe("reports.stageOverallSheet");
    expect(args.labels.standingsTitle("Vorrunde")).toBe(
      "reports.stageSheetStandings",
    );
    // The round label goes through the stage-aware label helper with a root
    // translator, so a bracket round is named by bracket POSITION (round 1 of a
    // 2-round bracket is the semi-final), never "Runde 1".
    expect(
      args.labels.roundLabel(
        { roundNumber: 1, stageId: "s1", status: "COMPLETED", pairings: [], teamPairings: [] },
        { id: "s1", name: "Endrunde", pairingSystem: "KNOCKOUT", isPlayoff: false },
      ),
    ).toBe("knockout.roundLabel.semiFinal");
  });
});
