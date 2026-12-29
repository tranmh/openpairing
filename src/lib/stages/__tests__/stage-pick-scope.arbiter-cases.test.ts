import { describe, it, expect, vi } from "vitest";

/**
 * Arbiter-view cases for the stage-scope definitions
 * (docs/plans/entropy-refactoring-round-2.md, Issue 5): which stage the
 * arbiter's standings show (`pickActiveStage` / `resolveActiveStage`), which
 * entrants a stage table covers (`slotEntrantId(s)` / `resolveStageScope`) and
 * which rounds it folds (`loadCompletedRounds`). Expected values come from the
 * module docs and the plan's "Issue 5 outcome" tables, worked out by hand.
 *
 * The DB-backed loaders are driven against a small in-memory client that
 * honours `where` / `orderBy`, so a wrong filter shows as a wrong row set.
 */

vi.mock("@/lib/db", () => ({ db: {} }));

import {
  loadStageContext,
  loadStageGroups,
  loadStageSlots,
  pickActiveStage,
  resolveActiveStage,
  type PickActiveStageOptions,
} from "@/lib/stages/active-stage";
import { slotEntrantId, slotEntrantIds, slotEntrantRef } from "@/lib/stages/slot-entrant";
import { resolveStageScope, type ResolveStageScopeOptions, type StageScopeSlot } from "@/lib/stages/stage-scope";
import { loadCompletedRounds } from "@/lib/stages/completed-rounds";
import { isStageError, StageError } from "@/lib/stages/types";

type Status = "PENDING" | "ACTIVE" | "COMPLETED";
type S = { id: string; index: number; status: Status };

/** Stages from a status string: "CAP" = COMPLETED, ACTIVE, PENDING at index 0, 1, 2. */
function pipeline(code: string): S[] {
  const map: Record<string, Status> = { C: "COMPLETED", A: "ACTIVE", P: "PENDING" };
  return [...code].map((c, index) => ({ id: `s${index}`, index, status: map[c] }));
}

const READ: PickActiveStageOptions = { single: "none", onAmbiguous: "first", onAllCompleted: "last" };
const WRITE: PickActiveStageOptions = { single: "it", onAmbiguous: "throw", onAllCompleted: "throw", tournamentId: "t1" };
const LATE_ENTRY: PickActiveStageOptions = { single: "it", onAmbiguous: "first", onAllCompleted: "last", sort: true };

function pickId(stages: S[], options: PickActiveStageOptions): string | null {
  return pickActiveStage(stages, options)?.id ?? null;
}

function pickError(stages: S[], options: PickActiveStageOptions): string | null {
  try {
    pickActiveStage(stages, options);
    return null;
  } catch (err) {
    return isStageError(err) ? err.code : "other";
  }
}

// ---------------------------------------------------------------------------
// pickActiveStage
// ---------------------------------------------------------------------------

describe("pickActiveStage — which stage the arbiter's table is on", () => {
  it.each([
    // Typical pipelines an arbiter runs through, read-surface options.
    ["Swiss → KO before the start", "PP", "s0"],
    ["Swiss stage being played", "AP", "s0"],
    ["Swiss closed, KO not yet paired", "CP", "s1"],
    ["Swiss closed, KO being played", "CA", "s1"],
    ["three stages, middle being played", "CAP", "s1"],
    ["three stages, last being played", "CCA", "s2"],
    ["three stages, two closed, last pending", "CCP", "s2"],
    ["first pending stage after a closed one wins over a later pending one", "CPP", "s1"],
    ["a later ACTIVE stage wins over an earlier PENDING one", "PA", "s1"],
    ["an ACTIVE stage between PENDING ones", "PAP", "s1"],
  ])("%s (%s) → %s", (_label, code, expected) => {
    expect(pickId(pipeline(code), READ)).toBe(expected);
    expect(pickId(pipeline(code), WRITE)).toBe(expected);
  });

  it("an empty pipeline answers null for every option set (never throws)", () => {
    expect(pickActiveStage([], READ)).toBeNull();
    expect(pickActiveStage([], WRITE)).toBeNull();
    expect(pickActiveStage([], LATE_ENTRY)).toBeNull();
  });

  it.each(["P", "A", "C"])("one stage (%s): 'it' answers it whatever its status, 'none' answers null", (code) => {
    expect(pickId(pipeline(code), WRITE)).toBe("s0");
    expect(pickId(pipeline(code), READ)).toBeNull();
  });

  it("one COMPLETED stage with single 'it' does not throw ALL_STAGES_COMPLETED (a reset tournament can be paired again)", () => {
    expect(pickError(pipeline("C"), WRITE)).toBeNull();
  });

  it.each([
    ["AA", "s0"],
    ["AAP", "s0"],
    ["CAA", "s1"],
    ["PAA", "s1"],
    ["AAA", "s0"],
  ])("several ACTIVE (%s): read surfaces take the lowest index (%s), round generation refuses", (code, first) => {
    expect(pickId(pipeline(code), READ)).toBe(first);
    expect(pickError(pipeline(code), WRITE)).toBe("AMBIGUOUS_ACTIVE_STAGE");
  });

  it("the AMBIGUOUS_ACTIVE_STAGE error names the tournament and every ACTIVE index", () => {
    try {
      pickActiveStage(pipeline("CAPA"), WRITE);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(StageError);
      const e = err as StageError;
      expect(e.tournamentId).toBe("t1");
      expect(e.message).toContain("2 ACTIVE stages (1, 3)");
    }
  });

  it.each(["CC", "CCC", "CCCC"])("all COMPLETED (%s): read surfaces show the last stage, generation refuses", (code) => {
    const stages = pipeline(code);
    expect(pickId(stages, READ)).toBe(`s${stages.length - 1}`);
    expect(pickError(stages, WRITE)).toBe("ALL_STAGES_COMPLETED");
  });

  it("ALL_STAGES_COMPLETED carries the tournament id", () => {
    try {
      pickActiveStage(pipeline("CC"), { ...WRITE, tournamentId: "tour-42" });
      expect.unreachable();
    } catch (err) {
      expect((err as StageError).code).toBe("ALL_STAGES_COMPLETED");
      expect((err as StageError).tournamentId).toBe("tour-42");
    }
  });

  it("without sort the given order is trusted (rows come with orderBy index)", () => {
    // Given out of order on purpose: the first PENDING in array order wins.
    const stages: S[] = [
      { id: "late", index: 2, status: "PENDING" },
      { id: "early", index: 1, status: "PENDING" },
      { id: "done", index: 0, status: "COMPLETED" },
    ];
    expect(pickId(stages, READ)).toBe("late");
  });

  it("with sort, an unordered late-entry query still finds the lowest-index PENDING stage", () => {
    const stages: S[] = [
      { id: "late", index: 2, status: "PENDING" },
      { id: "early", index: 1, status: "PENDING" },
      { id: "done", index: 0, status: "COMPLETED" },
    ];
    expect(pickId(stages, LATE_ENTRY)).toBe("early");
  });

  it("with sort, several ACTIVE stages out of order: the lowest index wins", () => {
    const stages: S[] = [
      { id: "b", index: 3, status: "ACTIVE" },
      { id: "a", index: 1, status: "ACTIVE" },
      { id: "c", index: 0, status: "COMPLETED" },
    ];
    expect(pickId(stages, LATE_ENTRY)).toBe("a");
  });

  it("with sort, all COMPLETED out of order: the highest index is the last stage", () => {
    const stages: S[] = [
      { id: "final", index: 2, status: "COMPLETED" },
      { id: "first", index: 0, status: "COMPLETED" },
      { id: "second", index: 1, status: "COMPLETED" },
    ];
    expect(pickId(stages, LATE_ENTRY)).toBe("final");
  });

  it("sorting never reorders the caller's array", () => {
    const stages: S[] = [
      { id: "x", index: 1, status: "PENDING" },
      { id: "y", index: 0, status: "COMPLETED" },
    ];
    const before = stages.map((s) => s.id);
    pickActiveStage(stages, LATE_ENTRY);
    expect(stages.map((s) => s.id)).toEqual(before);
  });

  it("returns the caller's own object (extra columns survive the pick)", () => {
    const stages = [
      { id: "s0", index: 0, status: "COMPLETED" as const, name: "Vorrunde" },
      { id: "s1", index: 1, status: "ACTIVE" as const, name: "Finale" },
    ];
    const picked = pickActiveStage(stages, READ);
    expect(picked).toBe(stages[1]);
    expect(picked?.name).toBe("Finale");
  });

  it("a long pipeline (10 stages) with the 7th being played", () => {
    const stages = pipeline("CCCCCCAPPP");
    expect(pickId(stages, READ)).toBe("s6");
    expect(pickId(stages, WRITE)).toBe("s6");
  });
});

// ---------------------------------------------------------------------------
// resolveActiveStage (round generation) with an in-memory client
// ---------------------------------------------------------------------------

function stageClient(rows: (S & { tournamentId: string })[]) {
  const findMany = vi.fn(async (args: { where: { tournamentId: string }; orderBy?: { index: "asc" } }) => {
    const out = rows.filter((r) => r.tournamentId === args.where.tournamentId);
    return args.orderBy ? [...out].sort((a, b) => a.index - b.index) : out;
  });
  return { client: { stage: { findMany } } as never, findMany };
}

describe("resolveActiveStage — the stage the next round is paired into", () => {
  it("no Stage row at all: NO_STAGES naming the tournament (broken backfill invariant)", async () => {
    const { client } = stageClient([]);
    await expect(resolveActiveStage("t-empty", client)).rejects.toMatchObject({
      code: "NO_STAGES",
      tournamentId: "t-empty",
    });
  });

  it("one stage: that stage, activating only while it is PENDING", async () => {
    for (const [status, activating] of [
      ["PENDING", true],
      ["ACTIVE", false],
      ["COMPLETED", false],
    ] as const) {
      const { client } = stageClient([{ id: "only", index: 0, status, tournamentId: "t1" }]);
      const res = await resolveActiveStage("t1", client);
      expect(res.stage.id).toBe("only");
      expect(res.activating).toBe(activating);
      expect(res.stages).toHaveLength(1);
    }
  });

  it("Swiss closed, KO pending: the KO stage, activating", async () => {
    const { client } = stageClient([
      { id: "ko", index: 1, status: "PENDING", tournamentId: "t1" },
      { id: "sw", index: 0, status: "COMPLETED", tournamentId: "t1" },
    ]);
    const res = await resolveActiveStage("t1", client);
    expect(res.stage.id).toBe("ko");
    expect(res.activating).toBe(true);
    expect(res.stages.map((s) => s.id)).toEqual(["sw", "ko"]);
  });

  it("only the tournament's own stages are considered", async () => {
    const { client } = stageClient([
      { id: "other-active", index: 0, status: "ACTIVE", tournamentId: "t2" },
      { id: "mine-0", index: 0, status: "COMPLETED", tournamentId: "t1" },
      { id: "mine-1", index: 1, status: "PENDING", tournamentId: "t1" },
    ]);
    const res = await resolveActiveStage("t1", client);
    expect(res.stage.id).toBe("mine-1");
  });

  it("a half-applied transition (two ACTIVE) is refused, never guessed", async () => {
    const { client } = stageClient([
      { id: "a", index: 0, status: "ACTIVE", tournamentId: "t1" },
      { id: "b", index: 1, status: "ACTIVE", tournamentId: "t1" },
    ]);
    await expect(resolveActiveStage("t1", client)).rejects.toMatchObject({ code: "AMBIGUOUS_ACTIVE_STAGE" });
  });

  it("a finished pipeline cannot be paired further", async () => {
    const { client } = stageClient([
      { id: "a", index: 0, status: "COMPLETED", tournamentId: "t1" },
      { id: "b", index: 1, status: "COMPLETED", tournamentId: "t1" },
    ]);
    await expect(resolveActiveStage("t1", client)).rejects.toMatchObject({
      code: "ALL_STAGES_COMPLETED",
      tournamentId: "t1",
    });
  });

  it("asks for the stages ordered by index", async () => {
    const { client, findMany } = stageClient([{ id: "a", index: 0, status: "ACTIVE", tournamentId: "t1" }]);
    await resolveActiveStage("t1", client);
    expect(findMany).toHaveBeenCalledWith({ where: { tournamentId: "t1" }, orderBy: { index: "asc" } });
  });
});

// ---------------------------------------------------------------------------
// loadStageSlots / loadStageGroups / loadStageContext
// ---------------------------------------------------------------------------

function rosterClient(
  slots: { id: string; stageId: string; seed: number; playerId?: string | null; teamId?: string | null; groupId?: string | null }[],
  groups: { id: string; stageId: string; index: number; label: string }[],
) {
  const sortBy = <T,>(rows: T[], key: keyof T) => [...rows].sort((a, b) => (a[key] as number) - (b[key] as number));
  return {
    stageSlot: {
      findMany: vi.fn(async (args: { where: { stageId: string } }) =>
        sortBy(
          slots.filter((s) => s.stageId === args.where.stageId),
          "seed",
        ),
      ),
    },
    stageGroup: {
      findMany: vi.fn(async (args: { where: { stageId: string } }) =>
        sortBy(
          groups.filter((g) => g.stageId === args.where.stageId),
          "index",
        ),
      ),
    },
  };
}

describe("stage roster loaders", () => {
  const client = rosterClient(
    [
      { id: "x3", stageId: "ko", seed: 3, playerId: "p3" },
      { id: "x1", stageId: "ko", seed: 1, playerId: "p1" },
      { id: "x2", stageId: "ko", seed: 2, playerId: "p2" },
      { id: "y1", stageId: "sw", seed: 1, playerId: "p9" },
    ],
    [
      { id: "gB", stageId: "rr", index: 1, label: "B" },
      { id: "gA", stageId: "rr", index: 0, label: "A" },
    ],
  );

  it("slots come in seed order (the bracket seeding), only the stage's own", async () => {
    const slots = await loadStageSlots("ko", client as never);
    expect(slots.map((s) => s.playerId)).toEqual(["p1", "p2", "p3"]);
  });

  it("a stage without slots reads an empty roster", async () => {
    expect(await loadStageSlots("nothing", client as never)).toEqual([]);
  });

  it("groups come in index order (group A before group B)", async () => {
    const groups = await loadStageGroups("rr", client as never);
    expect(groups.map((g) => g.label)).toEqual(["A", "B"]);
  });

  it("an ungrouped stage has no groups", async () => {
    expect(await loadStageGroups("ko", client as never)).toEqual([]);
  });

  it("the stage context carries the tournament, the stage, its seeded slots, its groups and the client", async () => {
    const tournament = { id: "t1" } as never;
    const stage = { id: "ko" } as never;
    const ctx = await loadStageContext(tournament, stage, client as never);
    expect(ctx.tournament).toBe(tournament);
    expect(ctx.stage).toBe(stage);
    expect(ctx.slots.map((s) => s.id)).toEqual(["x1", "x2", "x3"]);
    expect(ctx.groups).toEqual([]);
    expect(ctx.db).toBe(client);
  });
});

// ---------------------------------------------------------------------------
// slotEntrantId / slotEntrantIds / slotEntrantRef
// ---------------------------------------------------------------------------

describe("slotEntrantId — the entrant a slot names", () => {
  it.each([
    // [slot, kind, expected]
    [{ playerId: "p1", teamId: null }, "individual", "p1"],
    [{ playerId: null, teamId: "t1" }, "team", "t1"],
    [{ playerId: "p1", teamId: null }, "team", null],
    [{ playerId: null, teamId: "t1" }, "individual", null],
    [{ playerId: "p1", teamId: "t1" }, "individual", "p1"],
    [{ playerId: "p1", teamId: "t1" }, "team", "t1"],
    [{ playerId: null, teamId: null }, "individual", null],
    [{ playerId: null, teamId: null }, "team", null],
    [{}, "individual", null],
    [{}, "team", null],
    [{ playerId: undefined, teamId: "t1" }, "team", "t1"],
  ] as const)("kind-directed: %o as %s → %s", (slot, kind, expected) => {
    expect(slotEntrantId(slot, kind)).toBe(expected);
  });

  it.each([
    [{ playerId: "p1", teamId: null }, "p1"],
    [{ playerId: null, teamId: "t1" }, "t1"],
    [{ playerId: "p1", teamId: "t1" }, "p1"],
    [{ playerId: null, teamId: null }, null],
    [{}, null],
    [{ teamId: "t1" }, "t1"],
  ] as const)("coalescing: %o → %s", (slot, expected) => {
    expect(slotEntrantId(slot)).toBe(expected);
  });

  it("an empty-string player id is kept by the coalescing reading (?? only skips null/undefined)", () => {
    expect(slotEntrantId({ playerId: "", teamId: "t1" })).toBe("");
  });

  it("never answers undefined: a missing id is null", () => {
    expect(slotEntrantId({ playerId: undefined }, "individual")).toBeNull();
    expect(slotEntrantId({ teamId: undefined }, "team")).toBeNull();
  });
});

describe("slotEntrantIds — a stage roster as ids", () => {
  it("keeps the seed order", () => {
    const slots = [{ playerId: "p3" }, { playerId: "p1" }, { playerId: "p2" }];
    expect(slotEntrantIds(slots, "individual")).toEqual(["p3", "p1", "p2"]);
  });

  it("drops slots without an id of the stage's kind", () => {
    const slots = [{ playerId: "p1" }, { teamId: "t9" }, { playerId: null }, { playerId: "p2" }];
    expect(slotEntrantIds(slots, "individual")).toEqual(["p1", "p2"]);
    expect(slotEntrantIds(slots, "team")).toEqual(["t9"]);
  });

  it("drops an empty-string id as missing", () => {
    expect(slotEntrantIds([{ playerId: "" }, { playerId: "p1" }], "individual")).toEqual(["p1"]);
  });

  it("an empty roster is an empty list", () => {
    expect(slotEntrantIds([], "team")).toEqual([]);
  });

  it("keeps a duplicated entrant (a slot written twice) as two entries — no silent dedup", () => {
    expect(slotEntrantIds([{ playerId: "p1" }, { playerId: "p1" }], "individual")).toEqual(["p1", "p1"]);
  });

  it("500 entrants (the design cap) come back complete and in order", () => {
    const slots = Array.from({ length: 500 }, (_, i) => ({ playerId: `p${i + 1}` }));
    const ids = slotEntrantIds(slots, "individual");
    expect(ids).toHaveLength(500);
    expect(ids[0]).toBe("p1");
    expect(ids[499]).toBe("p500");
  });
});

describe("slotEntrantRef — the columns a slot row is written with", () => {
  it.each([
    [{ playerId: "p1", teamId: null }, { playerId: "p1" }],
    [{ playerId: null, teamId: "t1" }, { teamId: "t1" }],
    [{ playerId: "p1", teamId: "t1" }, { teamId: "t1" }],
    [{ playerId: "p1", teamId: "" }, { playerId: "p1" }],
    [{ playerId: null, teamId: null }, { playerId: null }],
  ] as const)("%o → %o", (slot, expected) => {
    expect(slotEntrantRef(slot)).toStrictEqual(expected);
  });

  it("a seed without ids writes { playerId: undefined }", () => {
    expect(slotEntrantRef({})).toStrictEqual({ playerId: undefined });
  });
});

// ---------------------------------------------------------------------------
// resolveStageScope
// ---------------------------------------------------------------------------

type G = { id: string; index: number; label: string };
const gA: G = { id: "gA", index: 0, label: "A" };
const gB: G = { id: "gB", index: 1, label: "B" };
const gC: G = { id: "gC", index: 2, label: "C" };

const sl = (playerId: string | null, groupId: string | null = null, teamId: string | null = null): StageScopeSlot => ({
  playerId,
  teamId,
  groupId,
});

const PUBLIC: ResolveStageScopeOptions = {
  kind: "individual",
  onEmptyRoster: "emptyList",
  groups: "perGroup",
  onAllGroupsEmpty: "ungrouped",
};
const ENGINE: ResolveStageScopeOptions = {
  kind: "individual",
  onEmptyRoster: "throw",
  groups: "perGroup",
  onAllGroupsEmpty: "throw",
  tournamentId: "t1",
};
const ARBITER: ResolveStageScopeOptions = {
  kind: "individual",
  onEmptyRoster: "stageOnly",
  groups: "perGroup",
  onAllGroupsEmpty: "none",
};
const EXPORT: ResolveStageScopeOptions = { kind: "individual", onEmptyRoster: "stageOnly", groups: "ignore" };

describe("resolveStageScope — which entrants and rounds a stage table covers", () => {
  it.each([
    ["public", PUBLIC],
    ["engine", ENGINE],
    ["arbiter", ARBITER],
    ["export", EXPORT],
  ] as const)("stage 0 ungrouped (%s): no scope — the whole field, late entrants included", (_n, options) => {
    const out = resolveStageScope({ id: "s0", index: 0 }, [sl("p1"), sl("p2")], [], options);
    expect(out).toEqual({ variant: "single", scope: undefined });
  });

  it("stage 0 without any slot (classic tournament) is unscoped even for the throwing engine", () => {
    expect(resolveStageScope({ id: "s0", index: 0 }, [], [], ENGINE)).toEqual({ variant: "single", scope: undefined });
  });

  it("a later ungrouped stage is scoped to its rounds and its qualifiers, in seed order", () => {
    const out = resolveStageScope({ id: "ko", index: 1 }, [sl("p4"), sl("p1"), sl("p7")], [], PUBLIC);
    expect(out).toEqual({ variant: "single", scope: { stageId: "ko", entrantIds: ["p4", "p1", "p7"] } });
  });

  it("a later stage of 2 qualifiers (a final) is a 2-entrant scope", () => {
    const out = resolveStageScope({ id: "fin", index: 2 }, [sl("p1"), sl("p2")], [], ARBITER);
    expect(out).toEqual({ variant: "single", scope: { stageId: "fin", entrantIds: ["p1", "p2"] } });
  });

  it("a later stage of a single qualifier is still scoped (never 'everyone')", () => {
    const out = resolveStageScope({ id: "fin", index: 1 }, [sl("p1")], [], PUBLIC);
    expect(out).toEqual({ variant: "single", scope: { stageId: "fin", entrantIds: ["p1"] } });
  });

  it("a team stage reads the team ids, not the player ids", () => {
    const options = { ...PUBLIC, kind: "team" as const };
    const out = resolveStageScope({ id: "st", index: 1 }, [sl(null, null, "t2"), sl(null, null, "t1")], [], options);
    expect(out).toEqual({ variant: "single", scope: { stageId: "st", entrantIds: ["t2", "t1"] } });
  });

  it("a team stage whose slots carry only player ids is an empty roster", () => {
    const options = { ...ARBITER, kind: "team" as const };
    const out = resolveStageScope({ id: "st", index: 1 }, [sl("p1"), sl("p2")], [], options);
    expect(out).toEqual({ variant: "single", scope: { stageId: "st" } });
  });

  describe("an empty roster on a later stage", () => {
    it("engine: EMPTY_ROSTER naming tournament, stage and index", () => {
      try {
        resolveStageScope({ id: "ko", index: 1 }, [], [], ENGINE);
        expect.unreachable();
      } catch (err) {
        expect(isStageError(err)).toBe(true);
        const e = err as StageError;
        expect(e.code).toBe("EMPTY_ROSTER");
        expect(e.tournamentId).toBe("t1");
        expect(e.stageId).toBe("ko");
        expect(e.message).toContain("index 1");
      }
    });

    it("arbiter (stageOnly): the stage's rounds, every entrant", () => {
      expect(resolveStageScope({ id: "ko", index: 1 }, [], [], ARBITER)).toEqual({
        variant: "single",
        scope: { stageId: "ko" },
      });
    });

    it("public (emptyList): stage id with an empty list", () => {
      expect(resolveStageScope({ id: "ko", index: 1 }, [], [], PUBLIC)).toEqual({
        variant: "single",
        scope: { stageId: "ko", entrantIds: [] },
      });
    });

    it("slots that name no entrant of the kind count as an empty roster", () => {
      expect(() => resolveStageScope({ id: "ko", index: 1 }, [sl(null), sl(null)], [], ENGINE)).toThrow(StageError);
    });
  });

  describe("a grouped stage", () => {
    const slots = [sl("p1", "gA"), sl("p2", "gB"), sl("p3", "gA"), sl("p4", "gB")];

    it("one table per group, in the order the groups are given, members in seed order", () => {
      const out = resolveStageScope({ id: "rr", index: 0 }, slots, [gA, gB], PUBLIC);
      expect(out).toEqual({
        variant: "grouped",
        groups: [
          { group: gA, scope: { stageId: "rr", entrantIds: ["p1", "p3"] } },
          { group: gB, scope: { stageId: "rr", entrantIds: ["p2", "p4"] } },
        ],
      });
    });

    it("the groups' order is the caller's (B given first → B first)", () => {
      const out = resolveStageScope({ id: "rr", index: 0 }, slots, [gB, gA], PUBLIC);
      expect(out.variant === "grouped" && out.groups.map((g) => g.group.label)).toEqual(["B", "A"]);
    });

    it("grouped at index 0 is still scoped per group (rank 1 of group A ≠ rank 1 of B)", () => {
      const out = resolveStageScope({ id: "rr", index: 0 }, slots, [gA, gB], ARBITER);
      expect(out.variant).toBe("grouped");
    });

    it("grouped at a later index likewise", () => {
      const out = resolveStageScope({ id: "rr2", index: 3 }, slots, [gA, gB], ENGINE);
      expect(out.variant === "grouped" && out.groups.map((g) => g.scope.stageId)).toEqual(["rr2", "rr2"]);
    });

    it("an empty group (odd split, nobody drawn into C) is skipped, the others stay", () => {
      const out = resolveStageScope({ id: "rr", index: 0 }, slots, [gA, gB, gC], ENGINE);
      expect(out.variant === "grouped" && out.groups.map((g) => g.group.label)).toEqual(["A", "B"]);
    });

    it("a one-player group is still its own table", () => {
      const out = resolveStageScope({ id: "rr", index: 1 }, [sl("p1", "gA"), sl("p2", "gB"), sl("p3", "gB")], [gA, gB], PUBLIC);
      expect(out.variant === "grouped" && out.groups[0].scope.entrantIds).toEqual(["p1"]);
    });

    it("slots without a group (not yet drawn) never appear in a group table", () => {
      const out = resolveStageScope({ id: "rr", index: 0 }, [sl("p1", "gA"), sl("p9", null)], [gA], PUBLIC);
      expect(out).toEqual({ variant: "grouped", groups: [{ group: gA, scope: { stageId: "rr", entrantIds: ["p1"] } }] });
    });

    it("a slot of a group that is not passed (stale group id) is not folded into another group", () => {
      const out = resolveStageScope({ id: "rr", index: 0 }, [sl("p1", "gA"), sl("p2", "gGone")], [gA], PUBLIC);
      expect(out.variant === "grouped" && out.groups.flatMap((g) => g.scope.entrantIds)).toEqual(["p1"]);
    });

    describe("no group has a member (the group draw never ran)", () => {
      const empty = [sl("p1"), sl("p2")];

      it("engine: EMPTY_ROSTER mentioning the group count", () => {
        try {
          resolveStageScope({ id: "rr", index: 1 }, empty, [gA, gB], ENGINE);
          expect.unreachable();
        } catch (err) {
          expect((err as StageError).code).toBe("EMPTY_ROSTER");
          expect((err as StageError).message).toContain("2 group(s)");
          expect((err as StageError).stageId).toBe("rr");
        }
      });

      it("arbiter (none): grouped with no table", () => {
        expect(resolveStageScope({ id: "rr", index: 1 }, empty, [gA, gB], ARBITER)).toEqual({ variant: "grouped", groups: [] });
      });

      it("public (ungrouped) at a later index: one table of the stage's roster", () => {
        expect(resolveStageScope({ id: "rr", index: 1 }, empty, [gA, gB], PUBLIC)).toEqual({
          variant: "single",
          scope: { stageId: "rr", entrantIds: ["p1", "p2"] },
        });
      });

      it("public (ungrouped) at index 0: one unscoped table", () => {
        expect(resolveStageScope({ id: "rr", index: 0 }, empty, [gA, gB], PUBLIC)).toEqual({ variant: "single", scope: undefined });
      });

      it("public (ungrouped), later index and no slot at all: the empty-roster rule applies next (emptyList)", () => {
        expect(resolveStageScope({ id: "rr", index: 2 }, [], [gA], PUBLIC)).toEqual({
          variant: "single",
          scope: { stageId: "rr", entrantIds: [] },
        });
      });

      it("ungrouped fallback + throwing empty-roster rule: EMPTY_ROSTER from the ungrouped path", () => {
        const options: ResolveStageScopeOptions = { ...ENGINE, onAllGroupsEmpty: "ungrouped" };
        expect(() => resolveStageScope({ id: "rr", index: 2 }, [], [gA], options)).toThrow(/no StageSlot roster/);
      });
    });

    it("groups: 'ignore' (an export) folds every group into one stage table", () => {
      const out = resolveStageScope({ id: "rr", index: 1 }, slots, [gA, gB], EXPORT);
      expect(out).toEqual({ variant: "single", scope: { stageId: "rr", entrantIds: ["p1", "p2", "p3", "p4"] } });
    });

    it("groups: 'ignore' at stage 0 stays unscoped even with groups", () => {
      expect(resolveStageScope({ id: "rr", index: 0 }, slots, [gA, gB], EXPORT)).toEqual({ variant: "single", scope: undefined });
    });

    it("perGroup with no StageGroup rows at all is the ungrouped rule (no 'grouped' with zero groups)", () => {
      expect(resolveStageScope({ id: "x", index: 1 }, [sl("p1")], [], ARBITER)).toEqual({
        variant: "single",
        scope: { stageId: "x", entrantIds: ["p1"] },
      });
    });

    it("team groups read the team ids of each group", () => {
      const options = { ...PUBLIC, kind: "team" as const };
      const out = resolveStageScope(
        { id: "rrt", index: 0 },
        [sl(null, "gA", "t1"), sl(null, "gB", "t2"), sl(null, "gA", "t3")],
        [gA, gB],
        options,
      );
      expect(out.variant === "grouped" && out.groups.map((g) => g.scope.entrantIds)).toEqual([["t1", "t3"], ["t2"]]);
    });

    it("every entrant appears in exactly one group table (8 players, 2 groups, snake draw)", () => {
      const groupOf = ["gA", "gB", "gB", "gA", "gA", "gB", "gB", "gA"];
      const all = groupOf.map((g, i) => sl(`p${i + 1}`, g));
      const out = resolveStageScope({ id: "rr", index: 0 }, all, [gA, gB], PUBLIC);
      if (out.variant !== "grouped") throw new Error("expected grouped");
      const ids = out.groups.flatMap((g) => g.scope.entrantIds ?? []);
      expect([...ids].sort()).toEqual(all.map((s) => s.playerId).sort());
      expect(new Set(ids).size).toBe(8);
      expect(out.groups[0].scope.entrantIds).toEqual(["p1", "p4", "p5", "p8"]);
    });
  });

  it("is pure: the slot and group arrays are not modified", () => {
    const slots = [sl("p1", "gA"), sl("p2", "gB")];
    const groups = [gA, gB];
    const snapshot = JSON.stringify([slots, groups]);
    resolveStageScope({ id: "rr", index: 0 }, slots, groups, PUBLIC);
    expect(JSON.stringify([slots, groups])).toBe(snapshot);
  });
});

// ---------------------------------------------------------------------------
// loadCompletedRounds with an in-memory client
// ---------------------------------------------------------------------------

type R = { tournamentId: string; stageId: string | null; roundNumber: number; status: string };

function roundClient(rounds: R[]) {
  return {
    // Not a division of a league season: the table reads completed rounds only.
    tournament: { findUnique: vi.fn(async () => ({ type: "SWISS_TEAM", event: null })) },
    round: {
      findMany: vi.fn(
        async (args: {
          where: { tournamentId: string; status: string; stageId?: string };
          orderBy: { roundNumber: "asc" };
          select: { roundNumber: true };
        }) =>
          rounds
            .filter(
              (r) =>
                r.tournamentId === args.where.tournamentId &&
                r.status === args.where.status &&
                (args.where.stageId === undefined || r.stageId === args.where.stageId),
            )
            .sort((a, b) => a.roundNumber - b.roundNumber)
            .map((r) => ({ roundNumber: r.roundNumber })),
      ),
    },
  };
}

describe("loadCompletedRounds — the rounds a table counts", () => {
  const rounds: R[] = [
    { tournamentId: "t1", stageId: "sw", roundNumber: 3, status: "COMPLETED" },
    { tournamentId: "t1", stageId: "sw", roundNumber: 1, status: "COMPLETED" },
    { tournamentId: "t1", stageId: "sw", roundNumber: 2, status: "COMPLETED" },
    { tournamentId: "t1", stageId: "ko", roundNumber: 4, status: "COMPLETED" },
    { tournamentId: "t1", stageId: "ko", roundNumber: 5, status: "IN_PROGRESS" },
    { tournamentId: "t1", stageId: "ko", roundNumber: 6, status: "PAIRED" },
    { tournamentId: "t2", stageId: "sw", roundNumber: 1, status: "COMPLETED" },
  ];

  it("a classic tournament: every completed round, ascending", async () => {
    const out = await loadCompletedRounds("t1", undefined, roundClient(rounds) as never);
    expect(out).toEqual([{ roundNumber: 1 }, { roundNumber: 2 }, { roundNumber: 3 }, { roundNumber: 4 }]);
  });

  it("the qualifier stage: its three rounds only", async () => {
    const out = await loadCompletedRounds("t1", "sw", roundClient(rounds) as never);
    expect(out.map((r) => r.roundNumber)).toEqual([1, 2, 3]);
  });

  it("the KO stage with a round in progress: only the finished round counts (continuous numbering kept)", async () => {
    const out = await loadCompletedRounds("t1", "ko", roundClient(rounds) as never);
    expect(out.map((r) => r.roundNumber)).toEqual([4]);
  });

  it("a stage nobody has played yet: no round (the surfaces show their empty state)", async () => {
    expect(await loadCompletedRounds("t1", "final", roundClient(rounds) as never)).toEqual([]);
  });

  it("a tournament before round 1 completed: no round", async () => {
    const pending: R[] = [{ tournamentId: "t3", stageId: null, roundNumber: 1, status: "IN_PROGRESS" }];
    expect(await loadCompletedRounds("t3", undefined, roundClient(pending) as never)).toEqual([]);
  });

  it("an empty stage id is no stage filter (the whole tournament)", async () => {
    const out = await loadCompletedRounds("t1", "", roundClient(rounds) as never);
    expect(out).toHaveLength(4);
  });
});
