import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * The public/kiosk stage read model (Phase 10, docs/plans/multi-stage-pipeline.md
 * §Public/kiosk).
 *
 * Two properties gate merge:
 *
 *  1. **Zero cost and zero information for a classic tournament** — ONE
 *     `stage.findMany` and then the shared `multiStage: false` value, so no public
 *     page can accidentally render a tab strip or a stage name for a single-stage
 *     tournament (the DOM-change guarantee, enforced here at the data layer rather
 *     than argued at each of the four call sites).
 *  2. **It never throws.** An inconsistent pipeline degrades to "the last stage";
 *     an anonymous visitor cannot fix AMBIGUOUS_ACTIVE_STAGE, and a kiosk is an
 *     unattended screen in a playing hall.
 */

vi.mock("@/lib/db", () => ({
  db: { stage: { findMany: vi.fn(), count: vi.fn() } },
}));

import { db } from "@/lib/db";
import {
  defaultStageRound,
  hasKnockoutBracket,
  loadPublicStagePipeline,
  resolveStageView,
  type PublicStagePipeline,
} from "@/lib/stages/public-surface";

type Row = {
  id: string;
  index: number;
  name: string;
  pairingSystem: string;
  status: string;
  isPlayoff: boolean;
  rounds: number;
  roundsList: { roundNumber: number; status: string }[];
};

function row(over: Partial<Row> & Pick<Row, "id" | "index">): Row {
  return {
    name: `Stufe ${over.index}`,
    pairingSystem: "SWISS",
    status: "PENDING",
    isPlayoff: false,
    rounds: 3,
    roundsList: [],
    ...over,
  };
}

function mockStages(rows: Row[]) {
  vi.mocked(db.stage.findMany).mockResolvedValue(rows as never);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("loadPublicStagePipeline", () => {
  test("a single-stage tournament: one query, multiStage false, no stage data", async () => {
    mockStages([row({ id: "s0", index: 0, status: "ACTIVE" })]);
    const pipeline = await loadPublicStagePipeline("t1");

    expect(pipeline).toEqual({
      multiStage: false,
      stages: [],
      activeStageId: null,
      finalRankingAvailable: false,
    });
    expect(db.stage.findMany).toHaveBeenCalledTimes(1);
  });

  test("a tournament with NO stage row degrades the same way, never throws", async () => {
    mockStages([]);
    await expect(loadPublicStagePipeline("t1")).resolves.toMatchObject({
      multiStage: false,
    });
  });

  test("splits each stage's rounds into paired and completed, index order", async () => {
    mockStages([
      row({
        id: "s0",
        index: 0,
        status: "COMPLETED",
        roundsList: [
          { roundNumber: 1, status: "COMPLETED" },
          { roundNumber: 2, status: "COMPLETED" },
          { roundNumber: 3, status: "COMPLETED" },
        ],
      }),
      row({
        id: "s1",
        index: 1,
        status: "ACTIVE",
        pairingSystem: "KNOCKOUT",
        rounds: 0,
        roundsList: [
          { roundNumber: 4, status: "COMPLETED" },
          { roundNumber: 5, status: "PAIRED" },
          { roundNumber: 6, status: "PENDING" },
        ],
      }),
    ]);
    const pipeline = await loadPublicStagePipeline("t1");

    expect(pipeline.multiStage).toBe(true);
    expect(pipeline.activeStageId).toBe("s1");
    // PENDING is not "paired": it has no pairings a visitor could look at.
    expect(pipeline.stages[1].pairedRoundNumbers).toEqual([4, 5]);
    expect(pipeline.stages[1].completedRoundNumbers).toEqual([4]);
    expect(pipeline.stages.map((s) => s.index)).toEqual([0, 1]);
  });

  test("the active stage is ACTIVE, else the lowest-index PENDING, else the last", async () => {
    mockStages([
      row({ id: "s0", index: 0, status: "COMPLETED" }),
      row({ id: "s1", index: 1, status: "PENDING" }),
      row({ id: "s2", index: 2, status: "PENDING" }),
    ]);
    expect((await loadPublicStagePipeline("t1")).activeStageId).toBe("s1");

    mockStages([
      row({ id: "s0", index: 0, status: "COMPLETED" }),
      row({ id: "s1", index: 1, status: "COMPLETED" }),
    ]);
    expect((await loadPublicStagePipeline("t1")).activeStageId).toBe("s1");
  });

  test("two ACTIVE stages resolve to the first rather than throwing", async () => {
    // `resolveActiveStage` raises AMBIGUOUS_ACTIVE_STAGE here — correct for the
    // arbiter's write path, fatal for a public page.
    mockStages([
      row({ id: "s0", index: 0, status: "ACTIVE" }),
      row({ id: "s1", index: 1, status: "ACTIVE" }),
    ]);
    await expect(loadPublicStagePipeline("t1")).resolves.toMatchObject({
      activeStageId: "s0",
      multiStage: true,
    });
  });

  test("finalRankingAvailable tracks the TERMINAL stage only", async () => {
    mockStages([
      row({ id: "s0", index: 0, status: "COMPLETED" }),
      row({ id: "s1", index: 1, status: "ACTIVE" }),
    ]);
    expect((await loadPublicStagePipeline("t1")).finalRankingAvailable).toBe(false);

    mockStages([
      // Stage 0 reopened while the bracket is already decided: still not an Endstand.
      row({ id: "s0", index: 0, status: "ACTIVE" }),
      row({ id: "s1", index: 1, status: "COMPLETED" }),
    ]);
    expect((await loadPublicStagePipeline("t1")).finalRankingAvailable).toBe(true);
  });
});

describe("resolveStageView", () => {
  const pipeline: PublicStagePipeline = {
    multiStage: true,
    activeStageId: "s1",
    finalRankingAvailable: true,
    stages: [
      {
        id: "s0",
        index: 0,
        name: "Vorrunde",
        pairingSystem: "SWISS",
        status: "COMPLETED",
        isPlayoff: false,
        plannedRounds: 3,
        pairedRoundNumbers: [1, 2, 3],
        completedRoundNumbers: [1, 2, 3],
      },
      {
        id: "s1",
        index: 1,
        name: "Endrunde",
        pairingSystem: "KNOCKOUT",
        status: "COMPLETED",
        isPlayoff: false,
        plannedRounds: 0,
        pairedRoundNumbers: [4, 5],
        completedRoundNumbers: [4],
      },
    ],
  };

  test("a single-stage tournament has no stage view at all", () => {
    expect(
      resolveStageView(
        { multiStage: false, stages: [], activeStageId: null, finalRankingAvailable: false },
        "s0",
      ),
    ).toEqual({ view: "none" });
  });

  test("an explicit stage id wins", () => {
    const view = resolveStageView(pipeline, "s0");
    expect(view).toMatchObject({ view: "stage" });
    expect(view.view === "stage" && view.stage.name).toBe("Vorrunde");
  });

  test("no param falls back to the stage on show", () => {
    const view = resolveStageView(pipeline, undefined);
    expect(view.view === "stage" && view.stage.id).toBe("s1");
  });

  test("an unknown id falls back instead of 404ing (stale bookmark)", () => {
    const view = resolveStageView(pipeline, "deleted-stage");
    expect(view.view === "stage" && view.stage.id).toBe("s1");
  });

  test("?stage=final is the Endstand — but only once it exists", () => {
    expect(resolveStageView(pipeline, "final")).toEqual({ view: "final" });
    expect(
      resolveStageView({ ...pipeline, finalRankingAvailable: false }, "final"),
    ).toMatchObject({ view: "stage" });
    // Pages that have no Endstand tab at all (pairings, crosstable) opt out.
    expect(resolveStageView(pipeline, "final", { allowFinal: false })).toMatchObject({
      view: "stage",
    });
  });

  test("defaultStageRound prefers the last completed, then the last paired", () => {
    expect(defaultStageRound(pipeline.stages[1])).toBe(4);
    expect(
      defaultStageRound({ ...pipeline.stages[1], completedRoundNumbers: [] }),
    ).toBe(5);
    expect(
      defaultStageRound({
        ...pipeline.stages[1],
        completedRoundNumbers: [],
        pairedRoundNumbers: [],
      }),
    ).toBeNull();
  });
});

/**
 * Phase 3 (docs/plans/arbiter-flexibility.md): "convert to knockout" mid-event
 * appends a KNOCKOUT(_TEAM) stage and keeps `tournament.type` (stage 0's system),
 * as every Swiss → KO pipeline does. The bracket surfaces (public bracket tab and
 * page, kiosk view, bracket JSON) decide on this, not on the type alone.
 */
describe("hasKnockoutBracket", () => {
  test.each(["KNOCKOUT", "KNOCKOUT_TEAM"])(
    "a %s tournament has a bracket without a query",
    async (type) => {
      await expect(hasKnockoutBracket({ id: "t1", type })).resolves.toBe(true);
      expect(db.stage.count).not.toHaveBeenCalled();
    },
  );

  test.each(["SWISS", "ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM"])(
    "a %s tournament has one when a knockout stage exists",
    async (type) => {
      vi.mocked(db.stage.count).mockResolvedValue(1 as never);
      await expect(hasKnockoutBracket({ id: "t1", type })).resolves.toBe(true);
      expect(vi.mocked(db.stage.count).mock.calls[0][0]).toEqual({
        where: { tournamentId: "t1", pairingSystem: { in: ["KNOCKOUT", "KNOCKOUT_TEAM"] } },
      });
    },
  );

  test("a classic Swiss (no knockout stage) has none", async () => {
    vi.mocked(db.stage.count).mockResolvedValue(0 as never);
    await expect(hasKnockoutBracket({ id: "t1", type: "SWISS" })).resolves.toBe(false);
  });
});
