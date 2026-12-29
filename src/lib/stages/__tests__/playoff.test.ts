import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Playoff (Stichkampf) mini-stage insertion — Phase 6 of
 * docs/plans/multi-stage-pipeline.md §Cut-tie semantics.
 *
 * The hard parts are structural, not chess:
 *
 * 1. `Stage.index` is under `@@unique([tournamentId, index])`, so making room at
 *    `closing.index + 1` needs the same two-phase negative-parking write the
 *    reorder endpoint uses — a straight `index + 1` loop collides with the index
 *    the sibling still holds.
 * 2. The definite qualifiers are materialized on the REAL next stage right away,
 *    so the final roster is "definite + playoff winners" and the arbiter can see
 *    the partial bracket while the Stichkampf is played.
 * 3. The whole thing must be idempotent: a retried close must not insert a
 *    second playoff.
 */

vi.mock("@/lib/db", () => ({ db: {} }));

import { insertPlayoffStage, playoffStageDraft } from "@/lib/stages/playoff";
import { bundleTranslator } from "@/test/bundle-translator";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";

const deNames = bundleTranslator(de as Record<string, unknown>, "stages");
const enNames = bundleTranslator(en as Record<string, unknown>, "stages");
import type { PlayoffPlan } from "@/lib/stages/transition";

const RR_PLAN: PlayoffPlan = {
  tiedEntrantIds: ["p4", "p5", "p6"],
  disputedSeats: 1,
  definiteQualifierIds: ["p1", "p2", "p3"],
  expectedQualifierCount: 4,
  pairingSystem: "ROUND_ROBIN",
  cutRank: 4,
  score: 5,
};

const KO_PLAN: PlayoffPlan = {
  ...RR_PLAN,
  tiedEntrantIds: ["p4", "p5"],
  pairingSystem: "KNOCKOUT",
};

interface FakeTx {
  stage: {
    findFirst: ReturnType<typeof vi.fn>;
    findMany: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
  };
  stageSlot: {
    count: ReturnType<typeof vi.fn>;
    createMany: ReturnType<typeof vi.fn>;
  };
}

function fakeTx(
  opts: {
    existingPlayoff?: { id: string; index: number } | null;
    laterStages?: Array<{ id: string; index: number }>;
    nextStageSlots?: number;
  } = {},
): FakeTx {
  return {
    stage: {
      findFirst: vi.fn().mockResolvedValue(opts.existingPlayoff ?? null),
      findMany: vi
        .fn()
        .mockResolvedValue(
          opts.laterStages ?? [
            { id: "stage-1", index: 1 },
            { id: "stage-2", index: 2 },
          ],
        ),
      update: vi.fn().mockResolvedValue({}),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: "playoff-1",
        ...data,
      })),
    },
    stageSlot: {
      count: vi.fn().mockResolvedValue(opts.nextStageSlots ?? 0),
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  };
}

function callArgs(tx: FakeTx) {
  return {
    created: tx.stage.create.mock.calls[0]?.[0]?.data as Record<string, unknown> | undefined,
    slotBatches: tx.stageSlot.createMany.mock.calls.map(
      (c) => (c[0] as { data: Record<string, unknown>[] }).data,
    ),
    indexWrites: tx.stage.update.mock.calls
      .map((c) => c[0] as { where: { id: string }; data: { index?: number; status?: string } })
      .filter((u) => u.data.index !== undefined),
  };
}

function run(tx: FakeTx, plan: PlayoffPlan = RR_PLAN) {
  return insertPlayoffStage(tx as never, {
    tournamentId: "t1",
    stage: { id: "stage-0", index: 0, status: "ACTIVE", rounds: 3 },
    nextStage: { id: "stage-1", index: 1 },
    kind: "individual",
    plan,
    definiteSeeding: plan.definiteQualifierIds.map((entrantId, i) => ({
      seed: i + 1,
      entryRank: i + 1,
      playerId: entrantId,
    })),
    stageNames: deNames,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("playoffStageDraft (pure)", () => {
  test("3+ tied entrants play a single-cycle round-robin with its real length", () => {
    const draft = playoffStageDraft(RR_PLAN, 1, deNames);
    expect(draft.pairingSystem).toBe("ROUND_ROBIN");
    expect(draft.config).toEqual({ pairingSystem: "ROUND_ROBIN", doubleRound: false });
    // 3 entrants → 3 Berger rounds (odd field, one bye per round).
    expect(draft.rounds).toBe(3);
  });

  test("4 tied entrants need 3 rounds", () => {
    expect(
      playoffStageDraft({ ...RR_PLAN, tiedEntrantIds: ["a", "b", "c", "d"] }, 1, deNames).rounds,
    ).toBe(3);
  });

  test("exactly 2 tied entrants play a single-elimination knockout with derived length", () => {
    const draft = playoffStageDraft(KO_PLAN, 1, deNames);
    expect(draft.pairingSystem).toBe("KNOCKOUT");
    expect(draft.config).toEqual({
      pairingSystem: "KNOCKOUT",
      bracketFormat: "SINGLE_ELIMINATION",
    });
    // KO stages derive their round count from the bracket.
    expect(draft.rounds).toBe(0);
  });

  test("the playoff's own transition promotes exactly the disputed seats", () => {
    expect(playoffStageDraft({ ...RR_PLAN, disputedSeats: 2 }, 1, deNames).transitionRule).toEqual({
      kind: "TOP_K",
      k: 2,
      seeding: "PRESERVE_RANK",
      tieAtCut: "TIEBREAK",
    });
  });

  test("a per-group playoff is named after its group", () => {
    expect(playoffStageDraft(RR_PLAN, 1, deNames).name).toBe("Stichkampf");
    expect(
      playoffStageDraft({ ...RR_PLAN, groupIndex: 1, groupLabel: "Gruppe B" }, 1, deNames).name,
    ).toBe("Stichkampf Gruppe B");
  });

  test("the index is the slot immediately after the closing stage", () => {
    expect(playoffStageDraft(RR_PLAN, 5, deNames).index).toBe(5);
  });
});

describe("insertPlayoffStage", () => {
  test("makes room via two-phase negative parking, never a colliding +1 loop", async () => {
    const tx = fakeTx();
    await run(tx);
    const { indexWrites } = callArgs(tx);

    // Phase 1: park at a negative index. Phase 2: the final shifted index.
    expect(indexWrites.map((u) => [u.where.id, u.data.index])).toEqual([
      ["stage-1", -2],
      ["stage-2", -3],
      ["stage-1", 2],
      ["stage-2", 3],
    ]);
  });

  test("inserts the playoff at closing.index + 1 with parent + isPlayoff set", async () => {
    const tx = fakeTx();
    const result = await run(tx);
    const { created } = callArgs(tx);

    expect(created).toMatchObject({
      tournamentId: "t1",
      index: 1,
      isPlayoff: true,
      parentStageId: "stage-0",
      pairingSystem: "ROUND_ROBIN",
      status: "PENDING",
      rounds: 3,
    });
    expect(result).toMatchObject({
      playoffStageId: "playoff-1",
      playoffIndex: 1,
      alreadyApplied: false,
    });
  });

  test("seeds the tied entrants onto the playoff in ranking order, entryRank = the shared cut rank", async () => {
    const tx = fakeTx();
    const result = await run(tx);
    const { slotBatches } = callArgs(tx);

    expect(slotBatches[0]).toEqual([
      { stageId: "playoff-1", seed: 1, entryRank: 4, playerId: "p4" },
      { stageId: "playoff-1", seed: 2, entryRank: 4, playerId: "p5" },
      { stageId: "playoff-1", seed: 3, entryRank: 4, playerId: "p6" },
    ]);
    expect(result.playoffSlotsCreated).toBe(3);
  });

  test("materializes the DEFINITE qualifiers on the real next stage right away", async () => {
    const tx = fakeTx();
    const result = await run(tx);
    const { slotBatches } = callArgs(tx);

    expect(slotBatches[1]).toEqual([
      { stageId: "stage-1", seed: 1, entryRank: 1, playerId: "p1" },
      { stageId: "stage-1", seed: 2, entryRank: 2, playerId: "p2" },
      { stageId: "stage-1", seed: 3, entryRank: 3, playerId: "p3" },
    ]);
    expect(result.definiteSlotsCreated).toBe(3);
  });

  test("no definite qualifiers → the next stage stays empty (no zero-row createMany)", async () => {
    const tx = fakeTx();
    await insertPlayoffStage(tx as never, {
      tournamentId: "t1",
      stage: { id: "stage-0", index: 0, status: "ACTIVE", rounds: 3 },
      nextStage: { id: "stage-1", index: 1 },
      kind: "individual",
      plan: { ...RR_PLAN, definiteQualifierIds: [], disputedSeats: 3 },
      definiteSeeding: [],
      stageNames: deNames,
    });
    const { slotBatches } = callArgs(tx);
    expect(slotBatches).toHaveLength(1);
    expect(slotBatches[0][0]).toMatchObject({ stageId: "playoff-1" });
  });

  test("the closing stage is flipped to COMPLETED", async () => {
    const tx = fakeTx();
    await run(tx);
    expect(tx.stage.update).toHaveBeenCalledWith({
      where: { id: "stage-0" },
      data: { status: "COMPLETED" },
    });
  });

  test("team stages seed teamId", async () => {
    const tx = fakeTx();
    await insertPlayoffStage(tx as never, {
      tournamentId: "t1",
      stage: { id: "stage-0", index: 0, status: "ACTIVE", rounds: 3 },
      nextStage: { id: "stage-1", index: 1 },
      kind: "team",
      plan: KO_PLAN,
      definiteSeeding: [{ seed: 1, entryRank: 1, teamId: "t-a" }],
      stageNames: deNames,
    });
    const { slotBatches } = callArgs(tx);
    expect(slotBatches[0]).toEqual([
      { stageId: "playoff-1", seed: 1, entryRank: 4, teamId: "p4" },
      { stageId: "playoff-1", seed: 2, entryRank: 4, teamId: "p5" },
    ]);
  });

  test("idempotent: an existing playoff for this parent is reused, nothing is shifted", async () => {
    const tx = fakeTx({ existingPlayoff: { id: "playoff-old", index: 1 } });
    const result = await run(tx);

    expect(result).toMatchObject({
      playoffStageId: "playoff-old",
      playoffIndex: 1,
      alreadyApplied: true,
      playoffSlotsCreated: 0,
      definiteSlotsCreated: 0,
    });
    expect(tx.stage.create).not.toHaveBeenCalled();
    expect(callArgs(tx).indexWrites).toEqual([]);
    // Still heals the closing stage's status.
    expect(tx.stage.update).toHaveBeenCalledWith({
      where: { id: "stage-0" },
      data: { status: "COMPLETED" },
    });
  });

  test("a next stage that already holds slots is not re-seeded", async () => {
    const tx = fakeTx({ nextStageSlots: 3 });
    const result = await run(tx);
    expect(result.definiteSlotsCreated).toBe(0);
    expect(callArgs(tx).slotBatches).toHaveLength(1);
  });
});

describe("localized playoff stage name", () => {
  test("German: exactly today's names", () => {
    expect(playoffStageDraft(RR_PLAN, 1, deNames).name).toBe("Stichkampf");
    expect(
      playoffStageDraft({ ...RR_PLAN, groupIndex: 1, groupLabel: "Gruppe B" }, 1, deNames).name,
    ).toBe("Stichkampf Gruppe B");
  });

  test("English: the playoff is not called \"Stichkampf\"", () => {
    expect(playoffStageDraft(RR_PLAN, 1, enNames).name).toBe("Playoff");
    expect(
      playoffStageDraft({ ...RR_PLAN, groupIndex: 0, groupLabel: "Group A" }, 1, enNames).name,
    ).toBe("Playoff Group A");
  });

  test("insertPlayoffStage writes the name in the caller's locale", async () => {
    const tx = fakeTx();
    await insertPlayoffStage(tx as never, {
      tournamentId: "t1",
      stage: { id: "stage-0", index: 0, status: "ACTIVE", rounds: 3 },
      nextStage: { id: "stage-1", index: 1 },
      kind: "individual",
      plan: RR_PLAN,
      definiteSeeding: [],
      stageNames: enNames,
    });
    expect(callArgs(tx).created?.name).toBe("Playoff");
  });
});

/**
 * The definite qualifiers' slot rows (docs/plans/entropy-refactoring-round-2.md,
 * Issue 5 fix round): team-first by truthiness, as `executeTransition` writes
 * them (transition.test.ts, "the entrant of each written slot"). The tied
 * entrants' rows are built from bare ids by the stage's kind instead.
 */
describe("insertPlayoffStage — the entrant of each definite slot", () => {
  test.each([
    ["individual", { playerId: "p1" }, { playerId: "p1" }],
    ["team", { teamId: "t1" }, { teamId: "t1" }],
    ["both ids: the team wins", { playerId: "p2", teamId: "t2" }, { teamId: "t2" }],
    ["neither: playerId undefined", {}, { playerId: undefined }],
    ["an empty team id is falsy: the player", { playerId: "p3", teamId: "" }, { playerId: "p3" }],
  ] as [string, { playerId?: string; teamId?: string }, Record<string, unknown>][])(
    "%s",
    async (_label, ids, ref) => {
      const tx = fakeTx();
      await insertPlayoffStage(tx as never, {
        tournamentId: "t1",
        stage: { id: "stage-0", index: 0, status: "ACTIVE", rounds: 3 },
        nextStage: { id: "stage-1", index: 1 },
        kind: "individual",
        plan: RR_PLAN,
        definiteSeeding: [{ seed: 1, entryRank: 1, ...ids }],
        stageNames: deNames,
      });
      expect(callArgs(tx).slotBatches[1]).toStrictEqual([{ stageId: "stage-1", seed: 1, entryRank: 1, ...ref }]);
    },
  );
});
