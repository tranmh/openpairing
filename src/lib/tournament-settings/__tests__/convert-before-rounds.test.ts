import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";

vi.mock("@/lib/tournament-conversion-apply", async (orig) => ({
  ...(await orig<typeof import("@/lib/tournament-conversion-apply")>()),
  collapseToFirstStage: vi.fn(async (_tx: unknown, tournamentId: string) => {
    recorder.record("collapseToFirstStage", [tournamentId]);
    return 2;
  }),
}));
vi.mock("@/lib/stages/ensure-stage", async (orig) => ({
  ...(await orig<typeof import("@/lib/stages/ensure-stage")>()),
  syncImplicitStageToType: vi.fn(async (_tx: unknown, t: { id: string; type: string; rounds: number }) => {
    recorder.record("syncImplicitStageToType", [{ id: t.id, type: t.type, rounds: t.rounds }]);
    return null;
  }),
}));

import { convertBeforeRoundsTx } from "../convert-before-rounds";

const LOCK = 'tx.$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ORDER BY "roundNumber" FOR UPDATE ["t1"]';
const COUNT_STARTED = 'tx.round.count {"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}';
const UPDATE = 'tx.tournament.update {"data":{"rounds":7,"type":"ROUND_ROBIN"},"where":{"id":"t1"}}';

/** Started-round counts the two `tx.round.count` calls answer, in order; stage rows. */
function world(opts: { started?: [number, number]; stages?: number } = {}) {
  const started = [...(opts.started ?? [0, 0])];
  recorder.on("tx.round.count", () => started.shift() ?? 0);
  recorder.on("tx.tournament.update", (args) => ({
    id: "t1",
    ...((args as { data: Record<string, unknown> }).data),
  }));
  recorder.on("tx.stage.findMany", () => Array.from({ length: opts.stages ?? 1 }, (_, i) => ({ id: `s${i}` })));
}

function run(over: Partial<Parameters<typeof convertBeforeRoundsTx>[1]> = {}) {
  const db = recorder.db as unknown as {
    $transaction: <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) => Promise<T>;
  };
  return db.$transaction((tx) =>
    convertBeforeRoundsTx(tx, {
      tournamentId: "t1",
      data: { type: "ROUND_ROBIN", rounds: 7 },
      discardPendingRounds: false,
      replacesStagePlan: false,
      ...over,
    }),
  );
}

beforeEach(() => {
  recorder.reset();
});

describe("convertBeforeRoundsTx", () => {
  it("lock, re-check, update, stage count, stage sync, re-check — in that order", async () => {
    world();
    const outcome = await run();
    expect(outcome).toEqual({
      ok: true,
      tournament: { id: "t1", type: "ROUND_ROBIN", rounds: 7 },
      stagesRemoved: 0,
    });
    expect(recorder.log).toEqual([
      "db.$transaction:begin",
      LOCK,
      COUNT_STARTED,
      UPDATE,
      'tx.stage.findMany {"select":["id"],"where":{"tournamentId":"t1"}}',
      'syncImplicitStageToType [{"id":"t1","rounds":7,"type":"ROUND_ROBIN"}]',
      COUNT_STARTED,
      "db.$transaction:commit",
    ]);
  });

  it("discards the PENDING rounds after the update; an accepted stage plan is collapsed instead of counted", async () => {
    world({ stages: 3 });
    const outcome = await run({ discardPendingRounds: true, replacesStagePlan: true });
    expect(outcome).toMatchObject({ ok: true, stagesRemoved: 2 });
    expect(recorder.log).toEqual([
      "db.$transaction:begin",
      LOCK,
      COUNT_STARTED,
      UPDATE,
      'tx.round.deleteMany {"where":{"status":"PENDING","tournamentId":"t1"}}',
      'collapseToFirstStage ["t1"]',
      'syncImplicitStageToType [{"id":"t1","rounds":7,"type":"ROUND_ROBIN"}]',
      COUNT_STARTED,
      "db.$transaction:commit",
    ]);
  });

  it("a round started while it waited for the lock: ROUND_STARTED before any write", async () => {
    world({ started: [1, 0] });
    expect(await run({ discardPendingRounds: true })).toEqual({ ok: false, reason: "ROUND_STARTED" });
    expect(recorder.log).toEqual(["db.$transaction:begin", LOCK, COUNT_STARTED, "db.$transaction:commit"]);
  });

  it("a stage added meanwhile (plan not accepted): MULTI_STAGE with the count, before the stage sync", async () => {
    world({ stages: 2 });
    expect(await run()).toEqual({ ok: false, reason: "MULTI_STAGE", stageCount: 2 });
    expect(recorder.log).toEqual([
      "db.$transaction:begin",
      LOCK,
      COUNT_STARTED,
      UPDATE,
      'tx.stage.findMany {"select":["id"],"where":{"tournamentId":"t1"}}',
      "db.$transaction:commit",
    ]);
  });

  it("a round started after the writes: ROUND_STARTED as the last statement", async () => {
    world({ started: [0, 1] });
    expect(await run()).toEqual({ ok: false, reason: "ROUND_STARTED" });
    expect(recorder.log.at(-2)).toBe(COUNT_STARTED);
    expect(recorder.log.at(-3)).toBe('syncImplicitStageToType [{"id":"t1","rounds":7,"type":"ROUND_ROBIN"}]');
  });
});
