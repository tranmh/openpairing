import { describe, expect, it, vi } from "vitest";
import { decideLateEntry } from "../check";
import { loadLateEntryContext, stageInEffect, type LateEntryContext } from "../context";
import { lateEntrySituation } from "../missed-rounds";

const rounds = [
  { roundNumber: 1, status: "COMPLETED" as const },
  { roundNumber: 2, status: "PAIRED" as const },
];

function ctx(over: Partial<LateEntryContext> = {}): LateEntryContext {
  return {
    system: "SWISS",
    situation: lateEntrySituation({ entity: "player", system: "SWISS", rounds }),
    rounds,
    koFirstRoundPaired: false,
    fideMode: "NONE",
    pointsForBye: 1,
    pointsForRequestedBye: 0.5,
    boardCount: 4,
    ...over,
  };
}

describe("decideLateEntry", () => {
  it("valid Swiss entry: ok, with the open-round notice", () => {
    const d = decideLateEntry({ ctx: ctx(), missedRounds: [{ roundNumber: 1, result: "BYE" }], acks: new Set() });
    expect(d).toMatchObject({ kind: "ok", fideRevoke: false, notice: { code: "LATE_ENTRY_OPEN_ROUND", params: { round: 2 } } });
  });

  it("an invalid round answers the violation", () => {
    const d = decideLateEntry({ ctx: ctx(), missedRounds: [{ roundNumber: 2, result: "BYE" }], acks: new Set() });
    expect(d).toEqual({ kind: "invalid", violation: { key: "missedRoundNotCompleted", params: { round: 2 } } });
  });

  it("FIDE mode: zero and the requested-bye value pass", () => {
    const d = decideLateEntry({
      ctx: ctx({ fideMode: "ACTIVE" }),
      missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }],
      acks: new Set(),
    });
    expect(d).toMatchObject({ kind: "ok", fideRevoke: false });
  });

  it("FIDE mode: a full-point bye is an explained block; break-glass accepts it and revokes", () => {
    const missedRounds = [{ roundNumber: 1, result: "BYE" as const }];
    const blocked = decideLateEntry({ ctx: ctx({ fideMode: "ACTIVE" }), missedRounds, acks: new Set() });
    expect(blocked).toMatchObject({
      kind: "blocked",
      block: { code: "LATE_ENTRY_FIDE_BYE", legacyCode: "FIDE_MODE_LOCKED", params: { rounds: "1" } },
    });
    const accepted = decideLateEntry({ ctx: ctx({ fideMode: "ACTIVE" }), missedRounds, acks: new Set(["FIDE_MODE_LOCKED"]) });
    expect(accepted).toMatchObject({ kind: "ok", fideRevoke: true });
  });

  it("a revoked FIDE mode does not block", () => {
    const d = decideLateEntry({ ctx: ctx({ fideMode: "REVOKED" }), missedRounds: [{ roundNumber: 1, result: "BYE" }], acks: new Set() });
    expect(d.kind).toBe("ok");
  });

  it("round robin: missed rounds refused, the not-paired notice otherwise", () => {
    const rr = ctx({ system: "ROUND_ROBIN", situation: lateEntrySituation({ entity: "player", system: "ROUND_ROBIN", rounds }) });
    expect(decideLateEntry({ ctx: rr, missedRounds: [{ roundNumber: 1, result: "BYE" }], acks: new Set() }).kind).toBe("invalid");
    expect(decideLateEntry({ ctx: rr, missedRounds: [], acks: new Set() })).toMatchObject({
      kind: "ok",
      notice: { code: "LATE_ENTRY_NOT_PAIRED", workarounds: ["createRoundByHand", "convertToSwiss"] },
    });
  });
});

describe("stageInEffect", () => {
  const s = (index: number, status: "PENDING" | "ACTIVE" | "COMPLETED") => ({ id: `s${index}`, index, status });
  it("the only stage, the active one, the first pending one, the last one", () => {
    expect(stageInEffect([s(0, "COMPLETED")])?.id).toBe("s0");
    expect(stageInEffect([s(1, "PENDING"), s(0, "ACTIVE")])?.id).toBe("s0");
    expect(stageInEffect([s(0, "COMPLETED"), s(1, "PENDING"), s(2, "PENDING")])?.id).toBe("s1");
    expect(stageInEffect([s(0, "COMPLETED"), s(1, "COMPLETED")])?.id).toBe("s1");
    expect(stageInEffect([])).toBeNull();
  });
});

describe("loadLateEntryContext", () => {
  function client(opts: { type: string; stages: unknown[]; rounds: unknown[] }) {
    return {
      tournament: {
        findUnique: vi.fn(async () => ({
          type: opts.type,
          fideMode: "NONE",
          pointsForBye: 1,
          pointsForRequestedBye: 0.5,
          boardCount: 4,
        })),
      },
      stage: { findMany: vi.fn(async () => opts.stages) },
      round: { findMany: vi.fn(async () => opts.rounds) },
    };
  }

  it("Swiss: the stage's rounds, byes", async () => {
    const c = client({
      type: "SWISS",
      stages: [{ id: "s0", index: 0, status: "ACTIVE", pairingSystem: "SWISS" }],
      rounds: [
        { roundNumber: 1, status: "COMPLETED", stageId: "s0" },
        { roundNumber: 2, status: "PAIRED", stageId: null },
      ],
    });
    const result = await loadLateEntryContext("t1", "player", c as never);
    expect(result?.situation).toEqual({ kind: "byes", completedRounds: [1], openRound: 2 });
    expect(result?.system).toBe("SWISS");
  });

  it("a Swiss tournament converted to knockout (appended stage, no bracket round yet): not paired", async () => {
    const c = client({
      type: "SWISS",
      stages: [
        { id: "s0", index: 0, status: "COMPLETED", pairingSystem: "SWISS" },
        { id: "s1", index: 1, status: "PENDING", pairingSystem: "KNOCKOUT" },
      ],
      rounds: [{ roundNumber: 1, status: "COMPLETED", stageId: "s0" }],
    });
    const result = await loadLateEntryContext("t1", "player", c as never);
    expect(result?.system).toBe("KNOCKOUT");
    expect(result?.situation.kind).toBe("not-paired");
    expect(result?.rounds).toEqual([]);
  });

  it("knockout round 1 still paired", async () => {
    const c = client({
      type: "KNOCKOUT",
      stages: [{ id: "s0", index: 0, status: "ACTIVE", pairingSystem: "KNOCKOUT" }],
      rounds: [{ roundNumber: 1, status: "PAIRED", stageId: "s0" }],
    });
    expect((await loadLateEntryContext("t1", "player", c as never))?.koFirstRoundPaired).toBe(true);
  });

  it("no tournament: null", async () => {
    const c = client({ type: "SWISS", stages: [], rounds: [] });
    c.tournament.findUnique.mockResolvedValue(null as never);
    expect(await loadLateEntryContext("t1", "player", c as never)).toBeNull();
  });
});
