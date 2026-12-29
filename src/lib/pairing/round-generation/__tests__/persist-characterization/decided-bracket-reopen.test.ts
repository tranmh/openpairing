/**
 * Run-level: a decided double-elimination bracket reopened and decided again,
 * in both grand-final modes (decision 4 of 2026-12-13, review F9).
 *
 * The bracket is played to its end on the in-memory world (the real planner
 * and persist, variants.ts `doubleElimBefore`); the generation finds it
 * decided and completes the stage and the tournament. Then the grand final
 * is reopened as the rounds PATCH does it (`reopenRoundTx` in its own
 * transaction, then `syncTournamentStatus`): the stage goes ACTIVE and the
 * tournament IN_PROGRESS — both writes, with the audit entry, in ONE
 * transaction that takes the Tournament row first (lock order,
 * src/lib/rounds/lock.ts). Re-entering the result completes the round; the
 * status sync leaves a knockout as it is (the generation decides), and the
 * next generation finds the bracket decided again: COMPLETED.
 */
import { describe, expect, test, vi } from "vitest";

vi.mock("next/server", async () => (await import("./mocks")).nextServerMock());
vi.mock("@/lib/db", async () =>
  (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule(),
);
vi.mock("@/lib/audit", async () => ({
  ...(await import("./mocks")).auditMock(),
  systemActor: vi.fn((source: string) => ({ kind: "SYSTEM", source })),
}));
vi.mock("@/lib/notify/round-published", async () => (await import("./mocks")).roundPublishedMock());
vi.mock("@/lib/pairing/engine", async () => (await import("./mocks")).engineMock());
vi.mock("@/lib/chess960/draw", async () => (await import("./mocks")).drawMock());
vi.mock("@/lib/row-id", async (importOriginal) =>
  (await import("./mocks")).rowIdMock(await importOriginal<Record<string, unknown>>()),
);

import { db } from "@/lib/db";
import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";
import { reopenRoundTx } from "@/lib/rounds/reopen";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { generate, playOpenRounds, TOURNAMENT_ID } from "./harness";
import { doubleElimBefore, lbChampionWinsGrandFinal } from "./variants";
import { installWorld, type World } from "./world";

/** The rounds PATCH `{ action: "reopen" }`: the round's transaction, then the status sync. */
async function reopen(world: World, roundNumber: number): Promise<string[]> {
  recorder.reset();
  installWorld(world);
  const round = world.rounds.find((r) => r.roundNumber === roundNumber)!;
  await db.$transaction(async (tx) => {
    expect(await reopenRoundTx(tx, round.id)).toEqual({ ok: true });
  });
  recorder.reset();
  installWorld(world);
  await syncTournamentStatus(TOURNAMENT_ID);
  return [...recorder.log];
}

describe.each([
  ["SINGLE_FINAL", 5],
  ["BRACKET_RESET", 6],
] as const)("double elimination (%s): reopen the decided final, decide it again", (mode, steps) => {
  test("COMPLETED → reopen → IN_PROGRESS (stage ACTIVE, one transaction) → re-enter → generation → COMPLETED", async () => {
    const { world, next } = await doubleElimBefore(steps, mode);
    // The generation after the last round finds the bracket decided.
    const decided = await generate(world, { nextRoundNumber: next });
    expect(decided.body).toEqual({ message: "Tournament completed" });
    expect(world.tournament.status).toBe("COMPLETED");
    expect(world.stages[0].status).toBe("COMPLETED");

    const final = Math.max(...world.rounds.map((r) => r.roundNumber));
    const log = await reopen(world, final);
    expect(world.tournament.status).toBe("IN_PROGRESS");
    expect(world.stages[0].status).toBe("ACTIVE");
    // One transaction: the Tournament row first, then the stage, the status
    // and its audit entry.
    const begin = log.indexOf("db.$transaction:begin");
    const commit = log.indexOf("db.$transaction:commit");
    expect(begin).toBeGreaterThanOrEqual(0);
    const inTx = log.slice(begin + 1, commit);
    expect(inTx[0]).toMatch(/^tx\.\$queryRaw SELECT "type" FROM "Tournament" WHERE "id" = \? FOR NO KEY UPDATE/);
    expect(inTx.filter((l) => /^tx\.stage\.update /.test(l))).toHaveLength(1);
    expect(inTx.filter((l) => /^tx\.tournament\.update /.test(l))).toHaveLength(1);
    expect(inTx.some((l) => /^logAudit TOURNAMENT_STATUS_CHANGED \(tx\)/.test(l))).toBe(true);
    expect(log.some((l) => /^db\.(stage|tournament)\.update /.test(l))).toBe(false);

    // Re-entering the result completes the round; the sync leaves the
    // knockout to the generation.
    playOpenRounds(world, lbChampionWinsGrandFinal(world));
    recorder.reset();
    installWorld(world);
    expect(await syncTournamentStatus(TOURNAMENT_ID)).toBeNull();
    expect(world.tournament.status).toBe("IN_PROGRESS");

    const again = await generate(world, { nextRoundNumber: final + 1 });
    expect(again.body).toEqual({ message: "Tournament completed" });
    expect(world.tournament.status).toBe("COMPLETED");
    expect(world.stages[0].status).toBe("COMPLETED");
  });
});
