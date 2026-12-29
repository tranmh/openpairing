import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Nothing in the app creates `Stage` rows yet — the Phase-1 migration backfilled
 * the tournaments that existed when it ran, and Phase 3 adds the CRUD API. Every
 * tournament created in between (POST /tournaments, copy, split, restore,
 * import) is stage-less, so the stage invariant has to be self-healing or round
 * generation would 500 for every new tournament.
 *
 * These tests pin that the lazy creation reproduces the migration's backfill:
 * index 0 / 'Hauptrunde' / mapped system+status / rounds copied / terminal, one
 * slot per Player (per Team for team systems) in the migration's seed order, and
 * pre-existing stage-less rounds stamped.
 */

vi.mock("@/lib/db", () => ({
  db: {
    $transaction: vi.fn(),
    stage: { count: vi.fn(), create: vi.fn(), findMany: vi.fn() },
    stageSlot: { createMany: vi.fn(), findMany: vi.fn() },
    player: { findMany: vi.fn() },
    team: { findMany: vi.fn() },
    round: { updateMany: vi.fn(), count: vi.fn() },
  },
}));

import {
  ensureImplicitStage,
  resolveOrCreateActiveStage,
  syncImplicitStageToType,
} from "@/lib/stages/ensure-stage";
import { db } from "@/lib/db";

type TxMock = {
  $queryRaw: ReturnType<typeof vi.fn>;
  stage: { count: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn> };
  stageSlot: { createMany: ReturnType<typeof vi.fn> };
  player: { findMany: ReturnType<typeof vi.fn> };
  team: { findMany: ReturnType<typeof vi.fn> };
  round: { updateMany: ReturnType<typeof vi.fn> };
};

function txMock(opts: {
  existingStages?: number;
  players?: Array<{
    id: string;
    startingRank: number;
    ratingNational: number;
    ratingInternational: number;
  }>;
  teams?: Array<{ id: string; startingRank: number; name: string }>;
}): TxMock {
  return {
    // lockTournamentRounds (src/lib/rounds/lock.ts) before the rounds are stamped.
    $queryRaw: vi.fn().mockResolvedValue([]),
    stage: {
      count: vi.fn().mockResolvedValue(opts.existingStages ?? 0),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: "new-stage",
        ...data,
      })),
    },
    stageSlot: { createMany: vi.fn().mockResolvedValue({ count: 0 }) },
    player: { findMany: vi.fn().mockResolvedValue(opts.players ?? []) },
    team: { findMany: vi.fn().mockResolvedValue(opts.teams ?? []) },
    round: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
  };
}

function wireTransaction(tx: TxMock): void {
  vi.mocked(db.$transaction).mockImplementation(
    (async (fn: (client: TxMock) => Promise<unknown>) => fn(tx)) as never,
  );
}

const SWISS_TOURNAMENT = {
  id: "t1",
  type: "SWISS" as const,
  status: "SETUP" as const,
  rounds: 7,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ensureImplicitStage — stage row", () => {
  test("creates the migration's synthetic stage", async () => {
    const tx = txMock({});
    wireTransaction(tx);

    const stage = await ensureImplicitStage(SWISS_TOURNAMENT);

    expect(tx.stage.create).toHaveBeenCalledWith({
      data: {
        tournamentId: "t1",
        index: 0,
        // The backfill's name: de is the application default locale.
        name: "Hauptrunde",
        pairingSystem: "SWISS",
        status: "PENDING",
        rounds: 7,
        config: {},
        // transitionRule stays unset → SQL NULL → terminal stage.
        isPlayoff: false,
      },
    });
    expect(tx.stage.create.mock.calls[0][0].data).not.toHaveProperty(
      "transitionRule",
    );
    expect(stage).not.toBeNull();
  });

  test("maps status IN_PROGRESS → ACTIVE and COMPLETED → COMPLETED", async () => {
    for (const [tStatus, sStatus] of [
      ["IN_PROGRESS", "ACTIVE"],
      ["COMPLETED", "COMPLETED"],
    ] as const) {
      const tx = txMock({});
      wireTransaction(tx);
      await ensureImplicitStage({ ...SWISS_TOURNAMENT, status: tStatus });
      expect(tx.stage.create.mock.calls[0][0].data.status).toBe(sStatus);
    }
  });

  test("stamps pre-existing stage-less rounds (pre-migration restore)", async () => {
    const tx = txMock({});
    wireTransaction(tx);
    await ensureImplicitStage(SWISS_TOURNAMENT);
    expect(tx.round.updateMany).toHaveBeenCalledWith({
      where: { tournamentId: "t1", stageId: null },
      data: { stageId: "new-stage" },
    });
  });

  test("no-op when the tournament already has a stage", async () => {
    const tx = txMock({ existingStages: 1 });
    wireTransaction(tx);
    expect(await ensureImplicitStage(SWISS_TOURNAMENT)).toBeNull();
    expect(tx.stage.create).not.toHaveBeenCalled();
    expect(tx.round.updateMany).not.toHaveBeenCalled();
  });

  // Global round lock order (src/lib/rounds/lock.ts): `round.updateMany`
  // stamps the rounds in scan order, while every other multi-round locker
  // takes them ascending. The rounds are locked (lockTournamentRounds) before
  // the Stage row is created and before they are stamped; the no-op path
  // (a stage exists) takes no lock.
  test("locks every round ascending before the stage is created and the rounds are stamped", async () => {
    const order: string[] = [];
    const tx = txMock({});
    tx.$queryRaw.mockImplementation(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      order.push(`$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`);
      return [];
    });
    tx.stage.count.mockImplementation(async () => {
      order.push("stage.count");
      return 0;
    });
    tx.stage.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      order.push("stage.create");
      return { id: "new-stage", ...data };
    });
    tx.round.updateMany.mockImplementation(async () => {
      order.push("round.updateMany");
      return { count: 2 };
    });
    wireTransaction(tx);

    await ensureImplicitStage(SWISS_TOURNAMENT);

    expect(order.filter((o) => o !== "stage.count")[0]).toBe(
      '$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ORDER BY "roundNumber" FOR UPDATE ["t1"]',
    );
    expect(order.indexOf("stage.create")).toBeGreaterThan(order.findIndex((o) => o.startsWith("$queryRaw")));
    expect(order.indexOf("round.updateMany")).toBeGreaterThan(order.indexOf("stage.create"));
  });

  test("the no-op path (a stage exists) takes no round lock", async () => {
    const tx = txMock({ existingStages: 1 });
    wireTransaction(tx);
    await ensureImplicitStage(SWISS_TOURNAMENT);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  test("a lost creation race (P2002) resolves to no-op, not a 500", async () => {
    vi.mocked(db.$transaction).mockRejectedValue(
      Object.assign(new Error("unique"), { code: "P2002" }) as never,
    );
    expect(await ensureImplicitStage(SWISS_TOURNAMENT)).toBeNull();
  });

  test("other database errors propagate", async () => {
    vi.mocked(db.$transaction).mockRejectedValue(new Error("connection lost") as never);
    await expect(ensureImplicitStage(SWISS_TOURNAMENT)).rejects.toThrow(
      "connection lost",
    );
  });
});

describe("ensureImplicitStage — slot seed order", () => {
  test("individual: assigned startingRank first, ascending", async () => {
    const tx = txMock({
      players: [
        { id: "p3", startingRank: 3, ratingNational: 1000, ratingInternational: 0 },
        { id: "p1", startingRank: 1, ratingNational: 900, ratingInternational: 0 },
        { id: "p2", startingRank: 2, ratingNational: 2500, ratingInternational: 0 },
      ],
    });
    wireTransaction(tx);
    await ensureImplicitStage(SWISS_TOURNAMENT);
    expect(tx.stageSlot.createMany.mock.calls[0][0].data).toEqual([
      { stageId: "new-stage", seed: 1, playerId: "p1" },
      { stageId: "new-stage", seed: 2, playerId: "p2" },
      { stageId: "new-stage", seed: 3, playerId: "p3" },
    ]);
  });

  test("individual: unranked players fall back to rating DESC, then id", async () => {
    const tx = txMock({
      players: [
        { id: "pb", startingRank: 0, ratingNational: 1500, ratingInternational: 0 },
        { id: "pa", startingRank: 0, ratingNational: 1500, ratingInternational: 0 },
        { id: "pc", startingRank: 0, ratingNational: 1900, ratingInternational: 0 },
        { id: "pz", startingRank: 4, ratingNational: 100, ratingInternational: 0 },
      ],
    });
    wireTransaction(tx);
    await ensureImplicitStage(SWISS_TOURNAMENT);
    expect(
      tx.stageSlot.createMany.mock.calls[0][0].data.map(
        (d: { playerId: string }) => d.playerId,
      ),
    ).toEqual(["pz", "pc", "pa", "pb"]);
  });

  test("individual: international rating breaks a national tie", async () => {
    const tx = txMock({
      players: [
        { id: "p1", startingRank: 0, ratingNational: 1500, ratingInternational: 1400 },
        { id: "p2", startingRank: 0, ratingNational: 1500, ratingInternational: 1800 },
      ],
    });
    wireTransaction(tx);
    await ensureImplicitStage(SWISS_TOURNAMENT);
    expect(
      tx.stageSlot.createMany.mock.calls[0][0].data.map(
        (d: { playerId: string }) => d.playerId,
      ),
    ).toEqual(["p2", "p1"]);
  });

  test("team systems seed Teams, never Players", async () => {
    const tx = txMock({
      teams: [
        { id: "tB", startingRank: 0, name: "Beta" },
        { id: "tA", startingRank: 0, name: "Alpha" },
        { id: "t1", startingRank: 1, name: "Zulu" },
      ],
      players: [
        { id: "p1", startingRank: 1, ratingNational: 1, ratingInternational: 1 },
      ],
    });
    wireTransaction(tx);
    await ensureImplicitStage({
      ...SWISS_TOURNAMENT,
      type: "SWISS_TEAM",
    });
    expect(tx.player.findMany).not.toHaveBeenCalled();
    expect(tx.stageSlot.createMany.mock.calls[0][0].data).toEqual([
      { stageId: "new-stage", seed: 1, teamId: "t1" },
      { stageId: "new-stage", seed: 2, teamId: "tA" },
      { stageId: "new-stage", seed: 3, teamId: "tB" },
    ]);
  });

  test("empty roster creates no slots (a tournament may have no players yet)", async () => {
    const tx = txMock({ players: [] });
    wireTransaction(tx);
    await ensureImplicitStage(SWISS_TOURNAMENT);
    expect(tx.stageSlot.createMany).not.toHaveBeenCalled();
    expect(tx.stage.create).toHaveBeenCalled();
  });
});

describe("resolveOrCreateActiveStage", () => {
  test("resolves without creating anything when a stage exists", async () => {
    vi.mocked(db.stage.findMany).mockResolvedValue([
      { id: "s1", index: 0, status: "ACTIVE", pairingSystem: "SWISS" },
    ] as never);
    const res = await resolveOrCreateActiveStage(SWISS_TOURNAMENT);
    expect(res.stage.id).toBe("s1");
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("creates the implicit stage on NO_STAGES, then resolves it", async () => {
    const tx = txMock({});
    wireTransaction(tx);
    vi.mocked(db.stage.findMany)
      .mockResolvedValueOnce([] as never)
      .mockResolvedValueOnce([
        { id: "new-stage", index: 0, status: "PENDING", pairingSystem: "SWISS" },
      ] as never);

    const res = await resolveOrCreateActiveStage(SWISS_TOURNAMENT);

    expect(tx.stage.create).toHaveBeenCalled();
    expect(res.stage.id).toBe("new-stage");
    expect(res.activating).toBe(true);
  });

  test("still NO_STAGES after creation → propagates (guard rail territory)", async () => {
    const tx = txMock({ existingStages: 1 });
    wireTransaction(tx);
    vi.mocked(db.stage.findMany).mockResolvedValue([] as never);
    await expect(resolveOrCreateActiveStage(SWISS_TOURNAMENT)).rejects.toMatchObject({
      code: "NO_STAGES",
    });
  });

  test("a broken pipeline is never papered over with a new stage", async () => {
    vi.mocked(db.stage.findMany).mockResolvedValue([
      { id: "s0", index: 0, status: "ACTIVE", pairingSystem: "SWISS" },
      { id: "s1", index: 1, status: "ACTIVE", pairingSystem: "KNOCKOUT" },
    ] as never);
    await expect(resolveOrCreateActiveStage(SWISS_TOURNAMENT)).rejects.toMatchObject({
      code: "AMBIGUOUS_ACTIVE_STAGE",
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

/**
 * `convertType` used to rewrite only `tournament.type`, leaving the eagerly
 * created implicit stage on the old system — and round generation dispatches
 * on the stage (docs/plans/convert-type-stage-sync.md).
 */
type SyncTx = {
  stage: { findMany: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  stageGroup: { deleteMany: ReturnType<typeof vi.fn> };
};

function syncTx(stages: Array<Record<string, unknown>>): SyncTx {
  return {
    stage: {
      findMany: vi.fn().mockResolvedValue(stages),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        ...stages[0],
        ...data,
      })),
    },
    stageGroup: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
  };
}

const SWISS_STAGE = {
  id: "s0",
  index: 0,
  status: "PENDING",
  pairingSystem: "SWISS",
  rounds: 7,
  config: { pairingSystem: "SWISS", acceleration: "BAKU" },
  isPlayoff: false,
};

const RR_TOURNAMENT = {
  id: "t1",
  type: "ROUND_ROBIN" as const,
  status: "SETUP" as const,
  rounds: 5,
};

describe("syncImplicitStageToType", () => {
  test("single stage: system + rounds follow the tournament, config reset, groups dropped", async () => {
    const tx = syncTx([SWISS_STAGE]);

    const stage = await syncImplicitStageToType(tx as never, RR_TOURNAMENT);

    expect(tx.stage.update).toHaveBeenCalledWith({
      where: { id: "s0" },
      data: { pairingSystem: "ROUND_ROBIN", rounds: 5, config: {} },
    });
    expect(tx.stageGroup.deleteMany).toHaveBeenCalledWith({ where: { stageId: "s0" } });
    expect(stage).toMatchObject({ id: "s0", pairingSystem: "ROUND_ROBIN" });
  });

  test("team types map to their team stage systems", async () => {
    const tx = syncTx([{ ...SWISS_STAGE, pairingSystem: "SWISS_TEAM" }]);
    await syncImplicitStageToType(tx as never, { id: "t1", type: "RR_TEAM", rounds: 7 });
    expect(tx.stage.update.mock.calls[0][0].data.pairingSystem).toBe("RR_TEAM");
  });

  test("no stage yet: no-op (the lazy self-heal creates it from the new type)", async () => {
    const tx = syncTx([]);
    expect(await syncImplicitStageToType(tx as never, RR_TOURNAMENT)).toBeNull();
    expect(tx.stage.update).not.toHaveBeenCalled();
    expect(tx.stageGroup.deleteMany).not.toHaveBeenCalled();
  });

  test("multi-stage pipeline: refused, nothing written", async () => {
    const tx = syncTx([
      SWISS_STAGE,
      { ...SWISS_STAGE, id: "s1", index: 1, pairingSystem: "KNOCKOUT" },
    ]);
    await expect(syncImplicitStageToType(tx as never, RR_TOURNAMENT)).rejects.toMatchObject({
      code: "CONVERSION_REQUIRES_SINGLE_STAGE",
    });
    expect(tx.stage.update).not.toHaveBeenCalled();
    expect(tx.stageGroup.deleteMany).not.toHaveBeenCalled();
  });

  test("a lone playoff stage is not an implicit stage: refused", async () => {
    const tx = syncTx([{ ...SWISS_STAGE, isPlayoff: true }]);
    await expect(syncImplicitStageToType(tx as never, RR_TOURNAMENT)).rejects.toMatchObject({
      code: "CONVERSION_REQUIRES_SINGLE_STAGE",
    });
    expect(tx.stage.update).not.toHaveBeenCalled();
  });
});

describe("resolveOrCreateActiveStage — heals a stage left behind by an old convertType", () => {
  function wireSyncTransaction(tx: SyncTx): void {
    vi.mocked(db.$transaction).mockImplementation(
      (async (fn: (client: SyncTx) => Promise<unknown>) => fn(tx)) as never,
    );
  }

  /** What `ensureImplicitStage` / POST /tournaments wrote: `config: {}`. */
  const IMPLICIT_SWISS_STAGE = { ...SWISS_STAGE, config: {} };

  test("converted but not started: the stage is re-synced and the fresh row returned", async () => {
    const tx = syncTx([IMPLICIT_SWISS_STAGE]);
    wireSyncTransaction(tx);
    vi.mocked(db.round.count).mockResolvedValue(0 as never);
    vi.mocked(db.stage.findMany)
      .mockResolvedValueOnce([IMPLICIT_SWISS_STAGE] as never)
      .mockResolvedValueOnce([
        { ...IMPLICIT_SWISS_STAGE, pairingSystem: "ROUND_ROBIN", rounds: 5 },
      ] as never);

    const res = await resolveOrCreateActiveStage(RR_TOURNAMENT);

    expect(db.round.count).toHaveBeenCalledWith({
      where: { tournamentId: "t1", status: { not: "PENDING" } },
    });
    expect(tx.stage.update).toHaveBeenCalledWith({
      where: { id: "s0" },
      data: { pairingSystem: "ROUND_ROBIN", rounds: 5, config: {} },
    });
    expect(res.stage.pairingSystem).toBe("ROUND_ROBIN");
  });

  test("a started round freezes the stage: never re-synced", async () => {
    vi.mocked(db.round.count).mockResolvedValue(1 as never);
    vi.mocked(db.stage.findMany).mockResolvedValue([
      { ...IMPLICIT_SWISS_STAGE, status: "ACTIVE" },
    ] as never);

    const res = await resolveOrCreateActiveStage({ ...RR_TOURNAMENT, status: "IN_PROGRESS" });

    expect(db.round.count).toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(res.stage.pairingSystem).toBe("SWISS");
  });

  test("a lone AUTHORED stage (config carries its system) is the arbiter's format: untouched, no round query", async () => {
    // e.g. stage 0 of a SWISS → KNOCKOUT pipeline deleted before round 1.
    const authoredKo = {
      ...SWISS_STAGE,
      pairingSystem: "KNOCKOUT",
      rounds: 0,
      config: { pairingSystem: "KNOCKOUT" },
    };
    vi.mocked(db.stage.findMany).mockResolvedValue([authoredKo] as never);

    const res = await resolveOrCreateActiveStage({ ...SWISS_TOURNAMENT });

    expect(db.round.count).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(res.stage.pairingSystem).toBe("KNOCKOUT");
  });

  test("a stage that already mirrors the type costs no round query", async () => {
    vi.mocked(db.stage.findMany).mockResolvedValue([
      { ...SWISS_STAGE, pairingSystem: "ROUND_ROBIN" },
    ] as never);

    await resolveOrCreateActiveStage(RR_TOURNAMENT);

    expect(db.round.count).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("multi-stage pipelines are never re-synced, whatever stage 0's system", async () => {
    vi.mocked(db.stage.findMany).mockResolvedValue([
      { ...SWISS_STAGE, status: "PENDING" },
      { ...SWISS_STAGE, id: "s1", index: 1, pairingSystem: "KNOCKOUT" },
    ] as never);

    const res = await resolveOrCreateActiveStage(RR_TOURNAMENT);

    expect(db.$transaction).not.toHaveBeenCalled();
    expect(res.stage.id).toBe("s0");
  });
});

describe("ensureImplicitStage — stage name locale", () => {
  test("a caller with an acting user passes the name in that user's locale", async () => {
    const tx = txMock({});
    wireTransaction(tx);
    await ensureImplicitStage(SWISS_TOURNAMENT, db as never, "Main stage");
    expect(tx.stage.create.mock.calls[0][0].data.name).toBe("Main stage");
  });

  test("no acting user (self-heal, restore): the application default locale, byte-identical to the backfill", async () => {
    const tx = txMock({});
    wireTransaction(tx);
    await ensureImplicitStage(SWISS_TOURNAMENT);
    // de is the application default (src/i18n/config.ts); the global
    // next-intl test mock would echo a key, so this also proves the name does
    // not depend on a request context.
    expect(tx.stage.create.mock.calls[0][0].data.name).toBe("Hauptrunde");
  });
});

describe("defaultLocaleStageName — the bundle it imports", () => {
  test("is the default locale's, through a static path (no template path packing every bundle)", async () => {
    const { readFileSync } = await import("node:fs");
    const { defaultLocale } = await import("@/i18n/config");
    const source = readFileSync("src/lib/stages/ensure-stage.ts", "utf8");
    const paths = [...source.matchAll(/import\((["'`])([^"'`]*messages\/[^"'`]*)\1\)/g)].map((m) => m[2]);
    expect(paths).toEqual([`../../../messages/${defaultLocale}.json`]);
  });
});
