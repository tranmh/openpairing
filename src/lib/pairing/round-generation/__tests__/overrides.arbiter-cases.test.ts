/**
 * Arbiter cases for "accept and continue" in round generation
 * (src/lib/pairing/round-generation/overrides.ts): what accepting a class-i
 * block changes — reopening a finished tournament, one more round than
 * planned, a hand-made round after a finished round-robin / WAM schedule —
 * as the preview simulates it (`simulateGenerationOverrides`) and as the
 * round-creating transaction writes it (`writeAcceptedOverrides`).
 */
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Stage, Tournament } from "@/generated/prisma/client";

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/audit", async () => (await import("@/test/mocks/audit")).auditMock());
const syncSingleStageRounds = vi.fn(async (..._args: unknown[]) => undefined);
vi.mock("@/lib/stages/ensure-stage", () => ({
  syncSingleStageRounds: (...args: unknown[]) => syncSingleStageRounds(...args),
}));

import { logAudit } from "@/lib/audit";
import type { BlockInstance } from "@/lib/blocks/response";
import { simulateGenerationOverrides, writeAcceptedOverrides, type OverrideStep } from "../overrides";

const tournament = (over: Partial<Tournament> = {}) =>
  ({ id: "T1", status: "IN_PROGRESS", rounds: 7, completedAt: null, ...over }) as Tournament;
const stage = (over: Partial<Stage> = {}) => ({ id: "S1", rounds: 7, ...over }) as Stage;
const block = (code: BlockInstance["code"], extra: Partial<BlockInstance> = {}): BlockInstance => ({
  code,
  error: { ns: "tournamentApi", key: "x" },
  ...extra,
});

describe("simulateGenerationOverrides — nothing accepted", () => {
  test("no steps, the same tournament and stage", () => {
    const t = tournament();
    const s = stage();
    const out = simulateGenerationOverrides({ tournament: t, activeStage: s, isMultiStage: false, overrides: [], nextRoundNumber: 3 });
    expect(out.steps).toEqual([]);
    expect(out.tournament).toBe(t);
    expect(out.activeStage).toBe(s);
  });
});

describe("simulateGenerationOverrides — reopening a finished tournament", () => {
  test("COMPLETED → IN_PROGRESS, the completion clock cleared, a status-change entry", () => {
    const t = tournament({ status: "COMPLETED", completedAt: new Date("2026-12-01T18:00:00Z") });
    const out = simulateGenerationOverrides({
      tournament: t,
      activeStage: stage(),
      isMultiStage: false,
      overrides: [block("TOURNAMENT_COMPLETED")],
      nextRoundNumber: 8,
    });
    expect(out.steps).toHaveLength(1);
    expect(out.steps[0]).toMatchObject({
      before: { status: "COMPLETED" },
      after: { status: "IN_PROGRESS" },
      tournamentData: { status: "IN_PROGRESS", completedAt: null },
      statusChanged: true,
    });
    expect(out.tournament.status).toBe("IN_PROGRESS");
  });

  test("the input tournament is not mutated (the preview writes nothing)", () => {
    const t = tournament({ status: "COMPLETED" });
    simulateGenerationOverrides({ tournament: t, activeStage: stage(), isMultiStage: false, overrides: [block("TOURNAMENT_COMPLETED")], nextRoundNumber: 8 });
    expect(t.status).toBe("COMPLETED");
  });

  test("reopening does not touch the round budget", () => {
    const out = simulateGenerationOverrides({
      tournament: tournament({ status: "COMPLETED", rounds: 5 }),
      activeStage: stage({ rounds: 5 }),
      isMultiStage: false,
      overrides: [block("TOURNAMENT_COMPLETED")],
      nextRoundNumber: 6,
    });
    expect(out.tournament.rounds).toBe(5);
    expect(out.steps[0].tournamentData?.rounds).toBeUndefined();
    expect(out.steps[0].syncSingleStageRounds).toBeUndefined();
  });
});

describe("simulateGenerationOverrides — one more round than planned", () => {
  test("single stage: 7 → 8 on the tournament and the implicit stage", () => {
    const out = simulateGenerationOverrides({
      tournament: tournament({ rounds: 7 }),
      activeStage: stage({ rounds: 7 }),
      isMultiStage: false,
      overrides: [block("ROUNDS_LIMIT_REACHED")],
      nextRoundNumber: 8,
    });
    expect(out.steps[0]).toMatchObject({
      before: { rounds: 7 },
      after: { rounds: 8 },
      tournamentData: { rounds: 8 },
      syncSingleStageRounds: 8,
    });
    expect(out.steps[0].stageRounds).toBeUndefined();
    expect(out.tournament.rounds).toBe(8);
    expect(out.activeStage.rounds).toBe(8);
  });

  test("a one-round tournament: 1 → 2", () => {
    const out = simulateGenerationOverrides({
      tournament: tournament({ rounds: 1 }),
      activeStage: stage({ rounds: 1 }),
      isMultiStage: false,
      overrides: [block("ROUNDS_LIMIT_REACHED")],
      nextRoundNumber: 2,
    });
    expect(out.tournament.rounds).toBe(2);
  });

  test("pipeline (Swiss 5 + KO 3 = 8): the Swiss stage grows to 6, the pipeline total to 9", () => {
    const out = simulateGenerationOverrides({
      tournament: tournament({ rounds: 8 }),
      activeStage: stage({ rounds: 5 }),
      isMultiStage: true,
      overrides: [block("ROUNDS_LIMIT_REACHED")],
      nextRoundNumber: 6,
    });
    expect(out.steps[0]).toMatchObject({
      before: { rounds: 8, stageRounds: 5 },
      after: { rounds: 9, stageRounds: 6 },
      tournamentData: { rounds: 9 },
      stageRounds: 6,
    });
    expect(out.steps[0].syncSingleStageRounds).toBeUndefined();
    expect(out.activeStage.rounds).toBe(6);
    expect(out.tournament.rounds).toBe(9);
  });

  test("pipeline whose active stage has no own budget (0): only the total grows, the stage is left", () => {
    const s = stage({ rounds: 0 });
    const out = simulateGenerationOverrides({
      tournament: tournament({ rounds: 4 }),
      activeStage: s,
      isMultiStage: true,
      overrides: [block("ROUNDS_LIMIT_REACHED")],
      nextRoundNumber: 5,
    });
    expect(out.tournament.rounds).toBe(5);
    expect(out.activeStage).toBe(s);
    expect(out.steps[0].stageRounds).toBeUndefined();
  });

  test("reopen and one more round together: both steps, in the order accepted", () => {
    const out = simulateGenerationOverrides({
      tournament: tournament({ status: "COMPLETED", rounds: 7 }),
      activeStage: stage({ rounds: 7 }),
      isMultiStage: false,
      overrides: [block("TOURNAMENT_COMPLETED"), block("ROUNDS_LIMIT_REACHED")],
      nextRoundNumber: 8,
    });
    expect(out.steps.map((s) => s.block.code)).toEqual(["TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"]);
    expect(out.tournament).toMatchObject({ status: "IN_PROGRESS", rounds: 8 });
  });
});

describe("simulateGenerationOverrides — a hand-made round after the schedule", () => {
  test("round robin of 8 (7 rounds), hand-made round 8: the planned rounds become 8", () => {
    const out = simulateGenerationOverrides({
      tournament: tournament({ rounds: 7 }),
      activeStage: stage({ rounds: 7 }),
      isMultiStage: false,
      overrides: [block("SCHEDULE_ALREADY_GENERATED", { manual: true })],
      nextRoundNumber: 8,
    });
    expect(out.steps[0]).toMatchObject({ before: { rounds: 7 }, after: { rounds: 8 }, tournamentData: { rounds: 8 }, syncSingleStageRounds: 8 });
    expect(out.activeStage.rounds).toBe(8);
  });

  test("the planned rounds already cover the next round: nothing to write, only the audit step", () => {
    const t = tournament({ rounds: 9 });
    const out = simulateGenerationOverrides({
      tournament: t,
      activeStage: stage({ rounds: 9 }),
      isMultiStage: false,
      overrides: [block("SCHEDULE_ALREADY_GENERATED", { manual: true })],
      nextRoundNumber: 8,
    });
    expect(out.steps).toEqual([{ block: expect.objectContaining({ code: "SCHEDULE_ALREADY_GENERATED" }) }]);
    expect(out.tournament).toBe(t);
  });

  test("a gap (rounds 5, next 9 after other hand-made rounds): jumps to the next round, not +1", () => {
    const out = simulateGenerationOverrides({
      tournament: tournament({ rounds: 5 }),
      activeStage: stage({ rounds: 5 }),
      isMultiStage: false,
      overrides: [block("SCHEDULE_ALREADY_GENERATED", { manual: true })],
      nextRoundNumber: 9,
    });
    expect(out.tournament.rounds).toBe(9);
  });

  test("pipeline: WAM stage 3 rounds + KO 3 (total 6), hand-made round 4: stage 4, total 7", () => {
    const out = simulateGenerationOverrides({
      tournament: tournament({ rounds: 6 }),
      activeStage: stage({ rounds: 3 }),
      isMultiStage: true,
      overrides: [block("SCHEDULE_ALREADY_GENERATED", { manual: true })],
      nextRoundNumber: 4,
    });
    expect(out.steps[0]).toMatchObject({ before: { rounds: 6, stageRounds: 3 }, after: { rounds: 7, stageRounds: 4 }, stageRounds: 4 });
    expect(out.tournament.rounds).toBe(7);
  });

  test("pipeline whose total was already below the next round: the total covers it", () => {
    const out = simulateGenerationOverrides({
      tournament: tournament({ rounds: 3 }),
      activeStage: stage({ rounds: 3 }),
      isMultiStage: true,
      overrides: [block("SCHEDULE_ALREADY_GENERATED", { manual: true })],
      nextRoundNumber: 6,
    });
    expect(out.tournament.rounds).toBe(6);
  });
});

describe("simulateGenerationOverrides — accepted blocks with nothing to write", () => {
  test.each(["PARTICIPANTS_NOT_SORTED", "PREVIOUS_ROUND_INCOMPLETE", "STAGE_SYSTEM_NOT_WIRED"] as const)(
    "%s: a step for the audit only",
    (code) => {
      const t = tournament();
      const out = simulateGenerationOverrides({
        tournament: t,
        activeStage: stage(),
        isMultiStage: false,
        overrides: [block(code, { manual: true })],
        nextRoundNumber: 3,
      });
      expect(out.steps).toHaveLength(1);
      expect(Object.keys(out.steps[0])).toEqual(["block"]);
      expect(out.tournament).toBe(t);
    },
  );
});

describe("writeAcceptedOverrides — inside the round's transaction", () => {
  const tx = () => ({
    tournament: { update: vi.fn(async () => ({})) },
    stage: { update: vi.fn(async () => ({})) },
  });
  const ctx = (steps?: OverrideStep[]) => ({
    id: "T1",
    session: { user: { id: "u1" } } as never,
    activeStage: { id: "S1" },
    acceptedOverrides: steps,
  });

  beforeEach(() => {
    vi.mocked(logAudit).mockClear();
    syncSingleStageRounds.mockClear();
  });

  test("nothing accepted: no write, no audit", async () => {
    const client = tx();
    await writeAcceptedOverrides(client as never, ctx(undefined));
    await writeAcceptedOverrides(client as never, ctx([]));
    expect(client.tournament.update).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("reopen: the tournament write, the status-change entry, then BLOCK_OVERRIDDEN", async () => {
    const client = tx();
    const { steps } = simulateGenerationOverrides({
      tournament: tournament({ status: "COMPLETED" }),
      activeStage: stage(),
      isMultiStage: false,
      overrides: [block("TOURNAMENT_COMPLETED")],
      nextRoundNumber: 8,
    });
    await writeAcceptedOverrides(client as never, ctx(steps));
    expect(client.tournament.update).toHaveBeenCalledWith({ where: { id: "T1" }, data: { status: "IN_PROGRESS", completedAt: null } });
    const types = vi.mocked(logAudit).mock.calls.map((c) => (c[0] as { type: string }).type);
    expect(types).toEqual(["TOURNAMENT_STATUS_CHANGED", "BLOCK_OVERRIDDEN"]);
    const override = vi.mocked(logAudit).mock.calls[1][0] as { meta: Record<string, unknown> };
    expect(override.meta).toMatchObject({ block: "TOURNAMENT_COMPLETED", action: "generateRound" });
  });

  test("pipeline round budget: tournament total and the active stage's own rounds, no implicit-stage sync", async () => {
    const client = tx();
    const { steps } = simulateGenerationOverrides({
      tournament: tournament({ rounds: 8 }),
      activeStage: stage({ rounds: 5 }),
      isMultiStage: true,
      overrides: [block("ROUNDS_LIMIT_REACHED", { params: { rounds: 8, next: 9 } })],
      nextRoundNumber: 6,
    });
    await writeAcceptedOverrides(client as never, ctx(steps));
    expect(client.tournament.update).toHaveBeenCalledWith({ where: { id: "T1" }, data: { rounds: 9 } });
    expect(client.stage.update).toHaveBeenCalledWith({ where: { id: "S1" }, data: { rounds: 6 } });
    expect(syncSingleStageRounds).not.toHaveBeenCalled();
    const entry = vi.mocked(logAudit).mock.calls[0][0] as { meta: Record<string, unknown>; before: unknown; after: unknown };
    expect(entry.meta).toEqual({ block: "ROUNDS_LIMIT_REACHED", action: "generateRound", rounds: 8, next: 9 });
    expect(entry.before).toEqual({ rounds: 8, stageRounds: 5 });
    expect(entry.after).toEqual({ rounds: 9, stageRounds: 6 });
  });

  test("single stage round budget: the implicit stage is synced to the new total", async () => {
    const client = tx();
    const { steps } = simulateGenerationOverrides({
      tournament: tournament({ rounds: 7 }),
      activeStage: stage({ rounds: 7 }),
      isMultiStage: false,
      overrides: [block("ROUNDS_LIMIT_REACHED")],
      nextRoundNumber: 8,
    });
    await writeAcceptedOverrides(client as never, ctx(steps));
    expect(syncSingleStageRounds).toHaveBeenCalledWith(client, "T1", 8);
    expect(client.stage.update).not.toHaveBeenCalled();
  });

  test("a sort acceptance writes only its BLOCK_OVERRIDDEN entry, without before / after", async () => {
    const client = tx();
    await writeAcceptedOverrides(client as never, ctx([{ block: block("PARTICIPANTS_NOT_SORTED") }]));
    expect(client.tournament.update).not.toHaveBeenCalled();
    const entry = vi.mocked(logAudit).mock.calls[0][0] as unknown as Record<string, unknown>;
    expect(entry.type).toBe("BLOCK_OVERRIDDEN");
    expect("before" in entry).toBe(false);
    expect("after" in entry).toBe(false);
  });
});
