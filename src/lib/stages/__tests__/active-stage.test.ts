import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * `resolveActiveStage` decides which stage of the pipeline round generation
 * belongs to. It is the prelude of POST /api/tournaments/[id]/rounds, so its
 * edge cases are exactly the ones that could break classic single-stage
 * tournaments — hence the single-stage "always resolves, whatever its status"
 * rule is pinned here.
 */

vi.mock("@/lib/db", () => ({
  db: {
    stage: { findMany: vi.fn() },
    stageSlot: { findMany: vi.fn() },
    stageGroup: { findMany: vi.fn() },
  },
}));

import {
  resolveActiveStage,
  loadStageSlots,
  loadStageGroups,
  loadStageContext,
} from "@/lib/stages/active-stage";
import { StageError, isStageError } from "@/lib/stages/types";
import { db } from "@/lib/db";

type StageRow = {
  id: string;
  index: number;
  status: "PENDING" | "ACTIVE" | "COMPLETED";
  pairingSystem: string;
  rounds: number;
  transitionRule: unknown;
};

function stage(
  id: string,
  index: number,
  status: StageRow["status"],
  extra: Partial<StageRow> = {},
): StageRow {
  return {
    id,
    index,
    status,
    pairingSystem: "SWISS",
    rounds: 5,
    transitionRule: null,
    ...extra,
  };
}

/** Stages are returned `index` ASC by the query; mimic that in the mock. */
function mockStages(rows: StageRow[]): void {
  vi.mocked(db.stage.findMany).mockResolvedValue(
    [...rows].sort((a, b) => a.index - b.index) as never,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("resolveActiveStage — no stages", () => {
  test("throws NO_STAGES (backfill invariant broken)", async () => {
    mockStages([]);
    await expect(resolveActiveStage("t1")).rejects.toBeInstanceOf(StageError);
    await expect(resolveActiveStage("t1")).rejects.toMatchObject({
      code: "NO_STAGES",
      tournamentId: "t1",
    });
  });

  test("isStageError narrows the thrown error", async () => {
    mockStages([]);
    try {
      await resolveActiveStage("t1");
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(isStageError(err)).toBe(true);
      if (isStageError(err)) expect(err.code).toBe("NO_STAGES");
    }
  });

  test("queries only this tournament's stages, ordered by index", async () => {
    mockStages([stage("s1", 0, "ACTIVE")]);
    await resolveActiveStage("t1");
    expect(db.stage.findMany).toHaveBeenCalledWith({
      where: { tournamentId: "t1" },
      orderBy: { index: "asc" },
    });
  });
});

describe("resolveActiveStage — single stage (every classic tournament)", () => {
  test("PENDING stage resolves with activating=true", async () => {
    mockStages([stage("s1", 0, "PENDING")]);
    const res = await resolveActiveStage("t1");
    expect(res.stage.id).toBe("s1");
    expect(res.activating).toBe(true);
    expect(res.stages).toHaveLength(1);
  });

  test("ACTIVE stage resolves with activating=false", async () => {
    mockStages([stage("s1", 0, "ACTIVE")]);
    const res = await resolveActiveStage("t1");
    expect(res.stage.id).toBe("s1");
    expect(res.activating).toBe(false);
  });

  test("COMPLETED single stage still resolves — the tournament guards decide", async () => {
    // Reopen flow: deleting all rounds resets the tournament to SETUP while the
    // stage row may still read COMPLETED. Refusing here would break a flow that
    // works today, so the single stage is always resolvable.
    mockStages([stage("s1", 0, "COMPLETED")]);
    const res = await resolveActiveStage("t1");
    expect(res.stage.id).toBe("s1");
    expect(res.activating).toBe(false);
  });
});

describe("resolveActiveStage — multi-stage pipeline", () => {
  test("the single ACTIVE stage wins over PENDING successors", async () => {
    mockStages([
      stage("s0", 0, "COMPLETED"),
      stage("s1", 1, "ACTIVE"),
      stage("s2", 2, "PENDING"),
    ]);
    const res = await resolveActiveStage("t1");
    expect(res.stage.id).toBe("s1");
    expect(res.activating).toBe(false);
    expect(res.stages.map((s) => s.id)).toEqual(["s0", "s1", "s2"]);
  });

  test("completed first stage + pending next → lowest-index PENDING, activating", async () => {
    mockStages([
      stage("s0", 0, "COMPLETED"),
      stage("s2", 2, "PENDING"),
      stage("s1", 1, "PENDING"),
    ]);
    const res = await resolveActiveStage("t1");
    expect(res.stage.id).toBe("s1");
    expect(res.activating).toBe(true);
  });

  test("two ACTIVE stages → AMBIGUOUS_ACTIVE_STAGE", async () => {
    mockStages([
      stage("s0", 0, "ACTIVE"),
      stage("s1", 1, "ACTIVE"),
      stage("s2", 2, "PENDING"),
    ]);
    await expect(resolveActiveStage("t1")).rejects.toMatchObject({
      code: "AMBIGUOUS_ACTIVE_STAGE",
    });
  });

  test("every stage COMPLETED → ALL_STAGES_COMPLETED", async () => {
    mockStages([stage("s0", 0, "COMPLETED"), stage("s1", 1, "COMPLETED")]);
    await expect(resolveActiveStage("t1")).rejects.toMatchObject({
      code: "ALL_STAGES_COMPLETED",
    });
  });

  test("accepts an explicit executor (transaction client)", async () => {
    const tx = {
      stage: { findMany: vi.fn().mockResolvedValue([stage("s9", 0, "ACTIVE")]) },
    };
    const res = await resolveActiveStage("t1", tx as never);
    expect(res.stage.id).toBe("s9");
    expect(db.stage.findMany).not.toHaveBeenCalled();
  });
});

describe("stage roster loading", () => {
  test("loadStageSlots reads the stage roster in seed order", async () => {
    vi.mocked(db.stageSlot.findMany).mockResolvedValue([
      { id: "sl1", seed: 1 },
    ] as never);
    const slots = await loadStageSlots("s1");
    expect(db.stageSlot.findMany).toHaveBeenCalledWith({
      where: { stageId: "s1" },
      orderBy: { seed: "asc" },
    });
    expect(slots).toHaveLength(1);
  });

  test("loadStageGroups reads a grouped stage's groups in index order", async () => {
    vi.mocked(db.stageGroup.findMany).mockResolvedValue([
      { id: "gA", index: 0, label: "Gruppe A" },
    ] as never);
    const groups = await loadStageGroups("s1");
    expect(db.stageGroup.findMany).toHaveBeenCalledWith({
      where: { stageId: "s1" },
      orderBy: { index: "asc" },
    });
    expect(groups).toHaveLength(1);
  });

  test("loadStageContext bundles tournament + stage + slots + groups + client", async () => {
    vi.mocked(db.stageSlot.findMany).mockResolvedValue([] as never);
    vi.mocked(db.stageGroup.findMany).mockResolvedValue([] as never);
    const tournament = { id: "t1", type: "SWISS" } as never;
    const st = stage("s1", 0, "ACTIVE") as never;
    const ctx = await loadStageContext(tournament, st);
    expect(ctx.tournament).toBe(tournament);
    expect(ctx.stage).toBe(st);
    expect(ctx.slots).toEqual([]);
    expect(ctx.groups).toEqual([]);
    expect(ctx.db).toBe(db);
  });
});
