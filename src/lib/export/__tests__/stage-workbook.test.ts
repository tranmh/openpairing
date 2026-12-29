// src/lib/export/__tests__/stage-workbook.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Stage, Tournament } from "@/generated/prisma/client";
import type { StandingsResult } from "@/lib/tiebreak/types";

/**
 * The DB-facing half of the multi-stage Excel export
 * (docs/plans/multi-stage-pipeline.md §Exports, Phase 11): which TABLE each stage
 * of a pipeline contributes, and what the combined "Gesamtwertung" sheet says.
 *
 * The loaders are faked so the decisions under test are visible: the table choice
 * follows the STAGE's pairing system (never `tournament.type`), a stage the engine
 * cannot rank degrades to an empty sheet instead of taking the workbook down, and
 * the combined sheet carries the PARTIAL banner until the terminal stage is
 * COMPLETED.
 */

const loadStageStandings = vi.fn();
const loadFinalRanking = vi.fn();
const loadEntrantNames = vi.fn();

vi.mock("@/lib/stages/standings", () => ({
  loadStageStandings: (...a: unknown[]) => loadStageStandings(...a),
  loadEntrantNames: (...a: unknown[]) => loadEntrantNames(...a),
}));
vi.mock("@/lib/stages/final-ranking", () => ({
  loadFinalRanking: (...a: unknown[]) => loadFinalRanking(...a),
}));

import { buildStagePipelineExport } from "../stage-workbook";
import type { StageWorkbookLabels, StageWorkbookRound } from "../stage-workbook";
import { StageError } from "@/lib/stages/types";

const tournament = { id: "t1", name: "Pipeline Open", koTotalRounds: 2 } as unknown as Tournament;
const tournamentInfo = {
  name: "Pipeline Open",
  type: "SWISS",
  dateFrom: null,
  dateTo: null,
  location: null,
};

function stage(over: Partial<Stage>): Stage {
  return {
    id: "s0",
    index: 0,
    name: "Vorrunde",
    pairingSystem: "SWISS",
    status: "COMPLETED",
    rounds: 3,
    config: {},
    transitionRule: null,
    isPlayoff: false,
    parentStageId: null,
    tournamentId: "t1",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...over,
  } as unknown as Stage;
}

const labels: StageWorkbookLabels = {
  overallSheet: "Gesamtwertung",
  overallTitle: "Gesamtwertung (alle Stufen)",
  overallPartial: "Zwischenstand",
  statusWithdrawn: "zurückgezogen",
  statusCompeting: "noch im Turnier",
  standingsTitle: (name) => `${name} — Tabelle`,
  resultsTitle: (name) => `${name} — Ergebnisse`,
  rankingTitle: "Platzierung",
  roundLabel: (round, s) => `${s.name}/R${round.roundNumber}`,
};

const standings: StandingsResult = {
  rows: [
    {
      rank: 1,
      playerId: "p1",
      name: "Alpha, Ada",
      rating: 2200,
      currentRating: 2200,
      startingRank: 1,
      score: 3,
      tiebreaks: [],
    },
  ],
  tiebreakColumns: [],
  ratingPreviewOrder: "DWZ_FIRST",
};

const bracketRound: StageWorkbookRound = {
  roundNumber: 4,
  stageId: "s1",
  status: "COMPLETED",
  pairings: [
    {
      boardNumber: 1,
      whitePlayer: { name: "Alpha, Ada", startingRank: 1 },
      blackPlayer: { name: "Bravo, Ben", startingRank: 2 },
      result: "WHITE_WIN",
    },
  ],
  teamPairings: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  loadEntrantNames.mockResolvedValue({ p1: "Alpha, Ada", p2: "Bravo, Ben" });
  loadFinalRanking.mockResolvedValue({
    status: "FINAL",
    multiStage: true,
    terminalStageId: "s1",
    terminalStageComplete: true,
    kind: "individual",
    stages: [],
    entries: [],
  });
});

describe("per-stage table choice", () => {
  it("gives a score stage the calculator's own standings table", async () => {
    loadStageStandings.mockResolvedValue({
      stageId: "s0",
      stageIndex: 0,
      stageName: "Vorrunde",
      pairingSystem: "SWISS",
      stageStatus: "COMPLETED",
      isPlayoff: false,
      kind: "individual",
      variant: "score",
      standings,
    });
    const wb = await buildStagePipelineExport({
      tournament,
      tournamentInfo,
      stages: [stage({})],
      rounds: [],
      labels,
    });
    const sheet = wb.getWorksheet("Vorrunde")!;
    expect(sheet.getCell(3, 1).value).toBe("Vorrunde — Tabelle");
    expect(sheet.getCell(6, 2).value).toBe("Alpha, Ada");
  });

  it("gives a grouped stage one block per group", async () => {
    loadStageStandings.mockResolvedValue({
      stageId: "s0",
      stageIndex: 0,
      stageName: "Gruppen",
      pairingSystem: "ROUND_ROBIN",
      stageStatus: "COMPLETED",
      isPlayoff: false,
      kind: "individual",
      variant: "grouped",
      groups: [
        { groupId: "g1", index: 0, label: "Gruppe A", standings },
        { groupId: "g2", index: 1, label: "Gruppe B", standings },
      ],
    });
    const wb = await buildStagePipelineExport({
      tournament,
      tournamentInfo,
      stages: [stage({ name: "Gruppen", pairingSystem: "ROUND_ROBIN" })],
      rounds: [],
      labels,
    });
    const sheet = wb.getWorksheet("Gruppen")!;
    expect(sheet.getCell(5, 1).value).toBe("Gruppe A");
    expect(sheet.getCell(9, 1).value).toBe("Gruppe B");
  });

  it("gives a bracket stage its games under the stage's round labels + ranking", async () => {
    loadStageStandings.mockResolvedValue({
      stageId: "s1",
      stageIndex: 1,
      stageName: "Endrunde",
      pairingSystem: "KNOCKOUT",
      stageStatus: "COMPLETED",
      isPlayoff: false,
      kind: "individual",
      variant: "bracket",
      decided: true,
      tiebreakColumns: [],
      rows: [
        { rank: 1, entrantId: "p1", playerId: "p1", name: "Alpha, Ada" },
        { rank: 2, entrantId: "p2", playerId: "p2", name: "Bravo, Ben" },
      ],
    });
    const wb = await buildStagePipelineExport({
      tournament,
      tournamentInfo,
      stages: [stage({ id: "s1", index: 1, name: "Endrunde", pairingSystem: "KNOCKOUT" })],
      rounds: [bracketRound],
      labels,
    });
    const sheet = wb.getWorksheet("Endrunde")!;
    expect(sheet.getCell(3, 1).value).toBe("Endrunde — Ergebnisse");
    expect(sheet.getCell(5, 1).value).toBe("Endrunde/R4");
    expect(sheet.getCell(7, 2).value).toBe("1. Alpha, Ada");
    expect(sheet.getCell(9, 1).value).toBe("Platzierung");
    expect(sheet.getCell(11, 2).value).toBe("Alpha, Ada");
  });

  it("dispatches on the STAGE system, not on tournament.type", async () => {
    loadStageStandings.mockImplementation(
      async (_t: unknown, s: Stage) =>
        s.pairingSystem === "KNOCKOUT"
          ? {
              stageId: s.id,
              stageIndex: s.index,
              stageName: s.name,
              pairingSystem: s.pairingSystem,
              stageStatus: s.status,
              isPlayoff: s.isPlayoff,
              kind: "individual",
              variant: "bracket",
              decided: true,
              tiebreakColumns: [],
              rows: [],
            }
          : {
              stageId: s.id,
              stageIndex: s.index,
              stageName: s.name,
              pairingSystem: s.pairingSystem,
              stageStatus: s.status,
              isPlayoff: s.isPlayoff,
              kind: "individual",
              variant: "score",
              standings,
            },
    );
    const wb = await buildStagePipelineExport({
      tournament,
      tournamentInfo,
      // Handed over out of order on purpose: pipeline order comes from `index`.
      stages: [
        stage({ id: "s1", index: 1, name: "Endrunde", pairingSystem: "KNOCKOUT" }),
        stage({}),
      ],
      rounds: [bracketRound],
      labels,
    });
    expect(wb.worksheets.map((s) => s.name)).toEqual([
      "Vorrunde",
      "Endrunde",
      "Gesamtwertung",
    ]);
    // Swiss stage got the standings table, KO stage got the results list.
    expect(wb.getWorksheet("Vorrunde")!.getCell(5, 1).value).toBe("Rank");
    expect(wb.getWorksheet("Endrunde")!.getCell(5, 1).value).toBe("Endrunde/R4");
  });

  it("only lists rounds that belong to the stage and actually hold games", async () => {
    loadStageStandings.mockResolvedValue({
      stageId: "s1",
      stageIndex: 1,
      stageName: "Endrunde",
      pairingSystem: "KNOCKOUT",
      stageStatus: "ACTIVE",
      isPlayoff: false,
      kind: "individual",
      variant: "bracket",
      decided: false,
      tiebreakColumns: [],
      rows: [],
    });
    const wb = await buildStagePipelineExport({
      tournament,
      tournamentInfo,
      stages: [stage({ id: "s1", index: 1, name: "Endrunde", pairingSystem: "KNOCKOUT" })],
      rounds: [
        // another stage's round
        { ...bracketRound, roundNumber: 1, stageId: "s0" },
        // this stage's empty (PENDING) round
        { ...bracketRound, roundNumber: 5, pairings: [], teamPairings: [] },
        bracketRound,
      ],
      labels,
    });
    const sheet = wb.getWorksheet("Endrunde")!;
    expect(sheet.getCell(5, 1).value).toBe("Endrunde/R4");
    // Nothing else: no second label line below the single round's table.
    expect(sheet.getCell(9, 1).value).toBeFalsy();
  });

  it("degrades a stage the engine cannot rank to an empty sheet (fail-soft)", async () => {
    loadStageStandings.mockRejectedValue(
      new StageError("EMPTY_ROSTER", "no slots", {}),
    );
    const wb = await buildStagePipelineExport({
      tournament,
      tournamentInfo,
      stages: [stage({ id: "s1", index: 1, name: "Endrunde" })],
      rounds: [],
      labels,
    });
    expect(wb.getWorksheet("Endrunde")!.getCell(5, 1).value).toBe(
      "No standings yet",
    );
  });

  it("propagates a non-stage error rather than hiding a bug", async () => {
    loadStageStandings.mockRejectedValue(new Error("connection lost"));
    await expect(
      buildStagePipelineExport({
        tournament,
        tournamentInfo,
        stages: [stage({})],
        rounds: [],
        labels,
      }),
    ).rejects.toThrow("connection lost");
  });
});

describe("Gesamtwertung sheet", () => {
  beforeEach(() => {
    loadStageStandings.mockResolvedValue({
      stageId: "s0",
      stageIndex: 0,
      stageName: "Vorrunde",
      pairingSystem: "SWISS",
      stageStatus: "COMPLETED",
      isPlayoff: false,
      kind: "individual",
      variant: "score",
      standings,
    });
  });

  it("resolves entrant names and the exit stage of every entry", async () => {
    loadFinalRanking.mockResolvedValue({
      status: "FINAL",
      multiStage: true,
      terminalStageId: "s1",
      terminalStageComplete: true,
      kind: "individual",
      stages: [],
      entries: [
        {
          entrantId: "p1",
          rank: 1,
          exitStageId: "s1",
          exitStageIndex: 1,
          exitStageName: "Endrunde",
          exitStageSystem: "KNOCKOUT",
          exitRank: 1,
          boundaryStageIndex: 1,
          boundaryRank: 1,
          score: 0,
          tiebreaks: [],
        },
        {
          entrantId: "p2",
          rank: 2,
          exitStageId: "s0",
          exitStageIndex: 0,
          exitStageName: "Vorrunde",
          exitStageSystem: "SWISS",
          exitRank: 3,
          boundaryStageIndex: 0,
          boundaryRank: 3,
          score: 2.5,
          tiebreaks: [],
          withdrawn: true,
        },
      ],
    });
    const wb = await buildStagePipelineExport({
      tournament,
      tournamentInfo,
      stages: [stage({})],
      rounds: [],
      labels,
    });
    const sheet = wb.getWorksheet("Gesamtwertung")!;
    expect(sheet.getCell(4, 1).value).toBeFalsy(); // FINAL → no banner
    expect([1, 2, 3, 4, 5, 6].map((c) => sheet.getCell(6, c).value)).toEqual([
      1,
      "Alpha, Ada",
      0,
      "Endrunde",
      1,
      "",
    ]);
    expect([1, 2, 3, 4, 5, 6].map((c) => sheet.getCell(7, c).value)).toEqual([
      2,
      "Bravo, Ben",
      2.5,
      "Vorrunde",
      3,
      "zurückgezogen",
    ]);
  });

  it("stamps the PARTIAL banner and flags entrants still competing", async () => {
    loadFinalRanking.mockResolvedValue({
      status: "PARTIAL",
      multiStage: true,
      terminalStageId: "s1",
      terminalStageComplete: false,
      kind: "individual",
      stages: [],
      entries: [
        {
          entrantId: "p1",
          rank: 1,
          exitStageId: "s1",
          exitStageIndex: 1,
          exitStageName: "Endrunde",
          exitStageSystem: "KNOCKOUT",
          exitRank: null,
          boundaryStageIndex: 1,
          boundaryRank: null,
          score: 0,
          tiebreaks: [],
          stillCompeting: true,
        },
      ],
    });
    const wb = await buildStagePipelineExport({
      tournament,
      tournamentInfo,
      stages: [stage({})],
      rounds: [],
      labels,
    });
    const sheet = wb.getWorksheet("Gesamtwertung")!;
    expect(sheet.getCell(4, 1).value).toBe("Zwischenstand");
    expect(sheet.getCell(7, 6).value).toBe("noch im Turnier");
  });

  it("falls back to the entrant id when a name cannot be resolved", async () => {
    loadEntrantNames.mockResolvedValue({});
    loadFinalRanking.mockResolvedValue({
      status: "FINAL",
      multiStage: true,
      terminalStageId: "s0",
      terminalStageComplete: true,
      kind: "individual",
      stages: [],
      entries: [
        {
          entrantId: "ghost",
          rank: 1,
          exitStageId: "s0",
          exitStageIndex: 0,
          exitStageName: "Vorrunde",
          exitStageSystem: "SWISS",
          exitRank: 1,
          boundaryStageIndex: 0,
          boundaryRank: 1,
          score: 1,
          tiebreaks: [],
        },
      ],
    });
    const wb = await buildStagePipelineExport({
      tournament,
      tournamentInfo,
      stages: [stage({})],
      rounds: [],
      labels,
    });
    expect(wb.getWorksheet("Gesamtwertung")!.getCell(6, 2).value).toBe("ghost");
  });

  it("still writes the stage sheets when no combined ranking can be computed", async () => {
    loadFinalRanking.mockRejectedValue(
      new StageError("NO_STAGES", "broken backfill", {}),
    );
    const wb = await buildStagePipelineExport({
      tournament,
      tournamentInfo,
      stages: [stage({})],
      rounds: [],
      labels,
    });
    expect(wb.worksheets.map((s) => s.name)).toEqual(["Vorrunde"]);
  });
});
