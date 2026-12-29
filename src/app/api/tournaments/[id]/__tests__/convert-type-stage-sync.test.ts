/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Regression: `PUT {action:"convertType"}` flipped `tournament.type` but left
 * the tournament's Stage row untouched. Round generation dispatches on
 * `activeStage.pairingSystem`, so a SWISS tournament converted to ROUND_ROBIN
 * before round 1 kept producing Swiss pairings
 * (docs/plans/convert-type-stage-sync.md, Part A).
 *
 * The conversion must rewrite the single implicit stage to mirror the new
 * type (system + planned rounds, config reset), and must refuse a real
 * multi-stage pipeline instead of guessing which stage to rewrite.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn().mockResolvedValue(null),
  requireOwnerPermission: vi.fn().mockResolvedValue(null),
  assertEventAttachable: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn(), update: vi.fn() },
    stage: { findMany: vi.fn(), update: vi.fn() },
    stageGroup: { deleteMany: vi.fn() },
    // Online play: no running game (the conversion's pre-write check).
    onlineGame: { count: vi.fn(async () => 0) },
    $transaction: vi.fn(),
  },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(() => (key: string) => key),
}));

vi.mock("@/lib/backup", () => ({
  createAutoBackup: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/images/service", () => ({
  deleteAllTournamentImages: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/arbiter/upsert-alias", () => ({
  upsertArbiterAlias: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { createAutoBackup } from "@/lib/backup";
import { logAudit } from "@/lib/audit";

type StageRow = {
  id: string;
  index: number;
  pairingSystem: string;
  rounds: number;
  config: unknown;
  isPlayoff: boolean;
  status: string;
};

/** Transaction client the route's convertType callback receives. */
function makeTx(stages: StageRow[]) {
  return {
    // lockTournamentRounds before the tournament row (G3); no started round under it.
    $queryRaw: vi.fn(async () => []),
    tournament: {
      update: vi.fn(
        async ({ data }: { data: Record<string, unknown> }) => ({
          ...currentTournament,
          ...data,
        }),
      ),
    },
    stage: {
      findMany: vi.fn().mockResolvedValue(stages),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        ...stages[0],
        ...data,
      })),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    stageGroup: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    tiebreakConfig: { deleteMany: vi.fn(), createMany: vi.fn() },
    round: {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      count: vi.fn().mockResolvedValue(0),
    },
    onlineGame: { count: vi.fn().mockResolvedValue(0) },
  };
}

let currentTournament: Record<string, unknown> = {};
let tx: ReturnType<typeof makeTx>;

function implicitStage(pairingSystem: string, rounds: number): StageRow {
  return {
    id: "stage-0",
    index: 0,
    pairingSystem,
    rounds,
    config: {},
    isPlayoff: false,
    status: "PENDING",
  };
}

function players(n: number) {
  return Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, active: true }));
}

/** Arrange a stage-0-only tournament of `type` with `n` active players. */
function arrange(opts: {
  type: string;
  rounds: number;
  activePlayers?: number;
  stages?: StageRow[];
  fideMode?: string;
  startedRounds?: number;
}) {
  const stages = opts.stages ?? [implicitStage(opts.type, opts.rounds)];
  currentTournament = {
    id: "t1",
    type: opts.type,
    status: "SETUP",
    rounds: opts.rounds,
    fideMode: opts.fideMode ?? "NONE",
    roundsList: Array.from({ length: opts.startedRounds ?? 0 }, (_, i) => ({
      id: `r${i + 1}`,
      roundNumber: i + 1,
      status: "PAIRED",
    })),
    players: players(opts.activePlayers ?? 6),
    _count: { stages: stages.length },
  };
  vi.mocked(db.tournament.findUnique).mockResolvedValue(currentTournament as never);
  vi.mocked(db.stage.findMany).mockResolvedValue(stages as never);
  tx = makeTx(stages);
  vi.mocked(db.$transaction).mockImplementation((async (cb: unknown) =>
    (cb as (client: unknown) => unknown)(tx)) as never);
}

async function convert(extra: Record<string, unknown> = {}) {
  const { PUT } = await import("../route");
  const request = {
    json: () => Promise.resolve({ action: "convertType", ...extra }),
    url: "https://test/api/tournaments/t1",
  } as Request;
  return PUT(request, { params: Promise.resolve({ id: "t1" }) }) as unknown as Promise<{
    body: Record<string, unknown>;
    status: number;
  }>;
}

/** The single stage write the conversion performed (data + target id). */
function stageWrite() {
  expect(tx.stage.update).toHaveBeenCalledTimes(1);
  return tx.stage.update.mock.calls[0][0] as {
    where: { id: string };
    data: Record<string, unknown>;
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    role: "ARBITER",
    session: { user: { id: "u1", role: "ARBITER" } },
  } as never);
});

describe("PUT /api/tournaments/[id] convertType — keeps the implicit stage in sync", () => {
  test("SWISS -> ROUND_ROBIN with 6 players: stage becomes ROUND_ROBIN with 5 rounds", async () => {
    arrange({ type: "SWISS", rounds: 7, activePlayers: 6 });

    const res = await convert();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ type: "ROUND_ROBIN", rounds: 5 });
    const write = stageWrite();
    expect(write.where).toEqual({ id: "stage-0" });
    expect(write.data).toMatchObject({
      pairingSystem: "ROUND_ROBIN",
      rounds: 5,
      config: {},
    });
  });

  test("SWISS -> ROUND_ROBIN uses the ACTIVE player count (n - 1 rounds)", async () => {
    arrange({ type: "SWISS", rounds: 9, activePlayers: 9 });

    await convert();

    expect(stageWrite().data).toMatchObject({
      pairingSystem: "ROUND_ROBIN",
      rounds: 8,
      config: {},
    });
  });

  test("ROUND_ROBIN -> SWISS: stage becomes SWISS and keeps the tournament's rounds", async () => {
    arrange({ type: "ROUND_ROBIN", rounds: 5 });

    const res = await convert();

    expect(res.status).toBe(200);
    expect(stageWrite().data).toMatchObject({
      pairingSystem: "SWISS",
      rounds: 5,
      config: {},
    });
  });

  test("SWISS_TEAM -> RR_TEAM: stage becomes RR_TEAM and mirrors the tournament's rounds", async () => {
    arrange({ type: "SWISS_TEAM", rounds: 7 });

    const res = await convert();

    expect(res.status).toBe(200);
    expect(stageWrite().data).toMatchObject({
      pairingSystem: "RR_TEAM",
      rounds: 7,
      config: {},
    });
  });

  test("RR_TEAM -> SWISS_TEAM: stage becomes SWISS_TEAM and mirrors the tournament's rounds", async () => {
    arrange({ type: "RR_TEAM", rounds: 5 });

    const res = await convert();

    expect(res.status).toBe(200);
    expect(stageWrite().data).toMatchObject({
      pairingSystem: "SWISS_TEAM",
      rounds: 5,
      config: {},
    });
  });

  test("drops the stage's groups (a grouped round-robin config no longer applies)", async () => {
    arrange({ type: "SWISS", rounds: 7 });

    await convert();

    expect(tx.stageGroup.deleteMany).toHaveBeenCalledWith({
      where: { stageId: "stage-0" },
    });
  });

  // Final review, finding 10: no bare refusal. Before round 1 nothing has
  // been played in any stage, so the stage plan can be replaced by the new
  // type's single stage — the arbiter accepts it (class i).
  const pipeline = (): StageRow[] => [
    { ...implicitStage("SWISS", 5), config: { pairingSystem: "SWISS" } },
    {
      id: "stage-1",
      index: 1,
      pairingSystem: "KNOCKOUT",
      rounds: 2,
      config: { pairingSystem: "KNOCKOUT" },
      isPlayoff: false,
      status: "PENDING",
    },
  ];

  test("multi-stage pipeline: 409 CONVERT_REPLACES_STAGE_PLAN (legacy error kept), nothing written, no backup", async () => {
    arrange({ type: "SWISS", rounds: 7, stages: pipeline() });

    const res = await convert();

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "cannotConvertMultiStage",
      code: "CONVERT_REPLACES_STAGE_PLAN",
      block: { code: "CONVERT_REPLACES_STAGE_PLAN", overridable: true, ack: "CONVERT_REPLACES_STAGE_PLAN" },
    });
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(tx.tournament.update).not.toHaveBeenCalled();
    expect(tx.stage.update).not.toHaveBeenCalled();
  });

  test("multi-stage pipeline accepted: backup, later stages deleted, stage 0 becomes the new type's single stage", async () => {
    const stages = pipeline();
    arrange({ type: "SWISS", rounds: 7, stages });
    let current = stages;
    tx.stage.findMany.mockImplementation(async () => current);
    tx.stage.deleteMany.mockImplementation(async () => {
      current = [stages[0]];
      return { count: 1 };
    });

    const res = await convert({ targetType: "ROUND_ROBIN", acknowledge: ["CONVERT_REPLACES_STAGE_PLAN"] });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(createAutoBackup).toHaveBeenCalledWith("t1", "TYPE_CONVERSION");
    expect(tx.stage.deleteMany).toHaveBeenCalledWith({
      where: { tournamentId: "t1", id: { not: "stage-0" } },
    });
    const writes = tx.stage.update.mock.calls.map(([arg]) => arg as { where: { id: string }; data: Record<string, unknown> });
    expect(writes.every((w) => w.where.id === "stage-0")).toBe(true);
    expect(writes.some((w) => "transitionRule" in w.data)).toBe(true);
    expect(writes.at(-1)!.data).toMatchObject({ pairingSystem: "ROUND_ROBIN", config: {} });
    const overrides = vi.mocked(logAudit).mock.calls.filter(([e]) => (e as { type?: string }).type === "BLOCK_OVERRIDDEN");
    expect(overrides[0][0]).toMatchObject({ meta: { block: "CONVERT_REPLACES_STAGE_PLAN", action: "convertType" } });
  });

  test("a stage added between the pre-check and the write answers the explained block, not 500", async () => {
    arrange({ type: "SWISS", rounds: 7 });
    // The pre-check saw one stage; by the time the transaction reads, a
    // second one exists. The transaction aborts (rolled back in a real DB).
    tx.stage.findMany.mockResolvedValue([
      implicitStage("SWISS", 7),
      { ...implicitStage("KNOCKOUT", 2), id: "stage-1", index: 1 },
    ]);

    const res = await convert();

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: "cannotConvertMultiStage", code: "CONVERT_REPLACES_STAGE_PLAN" });
    expect(tx.stage.update).not.toHaveBeenCalled();
  });
});

/**
 * Part B: `targetType` converts within the family (individual: SWISS,
 * ROUND_ROBIN, WAM, KNOCKOUT; team: SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM).
 */
describe("PUT /api/tournaments/[id] convertType with targetType", () => {
  const INDIVIDUAL = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"];
  const TEAM = ["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"];
  const pairs = [INDIVIDUAL, TEAM].flatMap((family) =>
    family.flatMap((from) => family.filter((to) => to !== from).map((to) => [from, to])),
  );

  test.each(pairs)("%s -> %s: type written and stage 0 re-pointed at the target system", async (from, to) => {
    arrange({ type: from, rounds: 7, activePlayers: 6 });

    const res = await convert({ targetType: to });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ type: to });
    const tournamentWrite = tx.tournament.update.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(tournamentWrite.data.type).toBe(to);
    const write = stageWrite();
    expect(write.where).toEqual({ id: "stage-0" });
    expect(write.data).toMatchObject({ pairingSystem: to, config: {} });
  });

  test("SWISS -> KNOCKOUT writes the knockout creation defaults the settings form requires", async () => {
    arrange({ type: "SWISS", rounds: 7 });

    await convert({ targetType: "KNOCKOUT" });

    const data = (tx.tournament.update.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data).toMatchObject({
      type: "KNOCKOUT",
      koBracketFormat: "SINGLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
      koGamesPerMatch: 1,
    });
  });

  test("SWISS_TEAM -> KNOCKOUT_TEAM is single elimination", async () => {
    arrange({ type: "SWISS_TEAM", rounds: 7 });

    await convert({ targetType: "KNOCKOUT_TEAM" });

    const data = (tx.tournament.update.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data).toMatchObject({ type: "KNOCKOUT_TEAM", koBracketFormat: "SINGLE_ELIMINATION" });
  });

  test("a non-Swiss target drops PENDING placeholder rounds in the same transaction", async () => {
    arrange({ type: "SWISS", rounds: 7 });

    await convert({ targetType: "KNOCKOUT" });

    expect(tx.round.deleteMany).toHaveBeenCalledWith({
      where: { tournamentId: "t1", status: "PENDING" },
    });
  });

  test("a Swiss target keeps PENDING placeholder rounds (the Swiss generator reuses them)", async () => {
    arrange({ type: "KNOCKOUT", rounds: 7 });

    await convert({ targetType: "SWISS" });

    expect(tx.round.deleteMany).not.toHaveBeenCalled();
  });

  test("an explicit targetType equal to the legacy toggle behaves like the toggle", async () => {
    arrange({ type: "SWISS", rounds: 7, activePlayers: 6 });

    const res = await convert({ targetType: "ROUND_ROBIN" });

    expect(res.body).toMatchObject({ type: "ROUND_ROBIN", rounds: 5 });
    expect(stageWrite().data).toMatchObject({ pairingSystem: "ROUND_ROBIN", rounds: 5 });
  });

  test("applyRecommendedTiebreaks seeds the chosen target's tiebreaks", async () => {
    arrange({ type: "SWISS", rounds: 7 });

    await convert({ targetType: "KNOCKOUT", applyRecommendedTiebreaks: true });

    expect(tx.tiebreakConfig.createMany).toHaveBeenCalledWith({
      data: [{ tournamentId: "t1", tiebreakType: "POINTS", priority: 1 }],
    });
  });

  test.each([
    ["SWISS", "SWISS_TEAM"],
    ["KNOCKOUT", "KNOCKOUT_TEAM"],
    ["RR_TEAM", "ROUND_ROBIN"],
    ["KNOCKOUT_TEAM", "WAM"],
  ])("%s -> %s crosses the individual/team boundary: 400, nothing written", async (from, to) => {
    arrange({ type: from, rounds: 7 });

    const res = await convert({ targetType: to });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "cannotConvertAcrossFamilies" });
    expect(tx.tournament.update).not.toHaveBeenCalled();
    expect(tx.stage.update).not.toHaveBeenCalled();
  });

  test("converting to the current type: 400, nothing written", async () => {
    arrange({ type: "WAM", rounds: 7 });

    const res = await convert({ targetType: "WAM" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "cannotConvertSameType" });
    expect(tx.tournament.update).not.toHaveBeenCalled();
  });

  test("an unknown targetType is a Zod 400 with details, before any backup is taken", async () => {
    arrange({ type: "SWISS", rounds: 7 });

    const res = await convert({ targetType: "SCHEVENINGEN" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "validationFailed" });
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(tx.tournament.update).not.toHaveBeenCalled();
  });

  // Phase 3 (docs/plans/arbiter-flexibility.md): a started round no longer
  // refuses outright — the arbiter is told what is kept and deleted and
  // accepts it (convert-type-mid-event.test.ts covers the accepted paths).
  test("a started round asks first: 409 CONVERT_AFTER_ROUNDS, nothing written", async () => {
    arrange({ type: "SWISS", rounds: 7, startedRounds: 1 });

    const res = await convert({ targetType: "ROUND_ROBIN" });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "CONVERT_AFTER_ROUNDS" });
    expect(tx.tournament.update).not.toHaveBeenCalled();
  });

  // Final review, finding 10: the FIDE break-glass instead of a bare 400.
  test("active FIDE mode: 409 CONVERT_FIDE_MODE (break-glass, legacy error kept), nothing written", async () => {
    arrange({ type: "SWISS", rounds: 7, fideMode: "ACTIVE" });

    const res = await convert({ targetType: "KNOCKOUT" });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "cannotConvertFideMode",
      code: "CONVERT_FIDE_MODE",
      block: { code: "CONVERT_FIDE_MODE", overridable: true, ack: "FIDE_MODE_LOCKED" },
    });
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(tx.tournament.update).not.toHaveBeenCalled();
  });

  test.each([
    ["breakGlass: true", { breakGlass: true }],
    ["acknowledge FIDE_MODE_LOCKED", { acknowledge: ["FIDE_MODE_LOCKED"] }],
  ])("active FIDE mode accepted (%s): FIDE mode revoked in the conversion's transaction", async (_l, extra) => {
    arrange({ type: "SWISS", rounds: 7, fideMode: "ACTIVE" });

    const res = await convert({ targetType: "KNOCKOUT", ...extra });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const updates = tx.tournament.update.mock.calls.map(([a]) => (a as { data: Record<string, unknown> }).data);
    expect(updates.some((d) => d.fideMode === "REVOKED")).toBe(true);
    const audits = vi.mocked(logAudit).mock.calls.map(([e]) => e as { type: string; meta?: Record<string, unknown> });
    expect(audits.find((e) => e.type === "FIDE_MODE_REVOKED")?.meta).toMatchObject({ action: "TYPE_CONVERSION" });
    expect(audits.find((e) => e.type === "BLOCK_OVERRIDDEN")?.meta).toMatchObject({ block: "CONVERT_FIDE_MODE" });
  });

  test("the legacy toggle (no targetType) is refused for WAM, which has no implicit target", async () => {
    arrange({ type: "WAM", rounds: 7 });

    const res = await convert();

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "invalidTournamentType" });
    expect(tx.tournament.update).not.toHaveBeenCalled();
  });
});

// G3 (i): the conversion updated the Tournament row and then deleted the
// PENDING rounds; Swiss generation reusing a PENDING placeholder writes the
// round and then the Tournament row — a lock-order cycle (Postgres aborts
// one side: a 500). The conversion now locks every round (ascending, the
// order of every multi-round locker) before the Tournament row, and repeats
// its "no started round" guard under that lock.
describe("PUT convertType — rounds locked before the tournament row", () => {
  function recordOrder() {
    const order: string[] = [];
    const queryRaw = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      order.push(`$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`);
      return [];
    });
    let roundCounts = 0;
    const roundCount = vi.fn(async () => {
      order.push("round.count");
      roundCounts += 1;
      return roundCounts === 1 ? startedUnderLock : startedAfterWrites;
    });
    Object.assign(tx, { $queryRaw: queryRaw, round: { ...tx.round, count: roundCount } });
    tx.tournament.update.mockImplementation((async ({ data }: { data: Record<string, unknown> }) => {
      order.push("tournament.update");
      return { ...currentTournament, ...data };
    }) as never);
    tx.round.deleteMany.mockImplementation((async () => {
      order.push("round.deleteMany");
      return { count: 1 };
    }) as never);
    tx.stage.update.mockImplementation((async ({ data }: { data: Record<string, unknown> }) => {
      order.push("stage.update");
      return { ...implicitStage("SWISS", 7), ...data };
    }) as never);
    return order;
  }
  let startedUnderLock = 0;
  let startedAfterWrites = 0;
  beforeEach(() => {
    startedUnderLock = 0;
    startedAfterWrites = 0;
  });

  test("lockTournamentRounds first, then the guard, then the tournament row, then the PENDING rounds", async () => {
    arrange({ type: "SWISS", rounds: 7, activePlayers: 6 });
    const order = recordOrder();

    const res = await convert({ targetType: "ROUND_ROBIN" });

    expect(res.status).toBe(200);
    expect(order).toEqual([
      '$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ORDER BY "roundNumber" FOR UPDATE ["t1"]',
      "round.count",
      "tournament.update",
      "round.deleteMany",
      "stage.update",
      // The guard again, after the Tournament and Stage writes (X6).
      "round.count",
    ]);
  });

  // X6: a generation creating a brand-new round 1 (no placeholder) has no
  // round to lock. It takes the Tournament row as its Tournament step
  // (markStageActive) and checks the type there; if it got the Tournament
  // row first, this conversion's Tournament write waited until the
  // generation committed — so the "no started round" guard is repeated
  // after the conversion's own Tournament and Stage writes, where the
  // generation's round is visible. The exit rolls everything back.
  test("a round committed by a generation the Tournament write waited on → 400 cannotConvertWithRounds (rolled back)", async () => {
    arrange({ type: "SWISS", rounds: 7, activePlayers: 6 });
    const order = recordOrder();
    startedAfterWrites = 1;

    const res = await convert({ targetType: "ROUND_ROBIN" });

    expect(res).toEqual({ status: 400, body: { error: "cannotConvertWithRounds" } });
    expect(order.at(-1)).toBe("round.count");
    expect(order.indexOf("tournament.update")).toBeLessThan(order.lastIndexOf("round.count"));
  });

  test("a round generated while the conversion waited for the lock → 400 cannotConvertWithRounds, nothing written", async () => {
    arrange({ type: "SWISS", rounds: 7, activePlayers: 6 });
    const order = recordOrder();
    startedUnderLock = 1;

    const res = await convert({ targetType: "ROUND_ROBIN" });

    expect(res).toEqual({ status: 400, body: { error: "cannotConvertWithRounds" } });
    expect(order).not.toContain("tournament.update");
    expect(order).not.toContain("round.deleteMany");
    expect(tx.stage.update).not.toHaveBeenCalled();
  });
});

describe("PUT /api/tournaments/[id] convertType — always audited", () => {
  /** The audit entries the conversion wrote, by type. */
  function auditCalls() {
    return vi.mocked(logAudit).mock.calls.map(
      ([entry, client]) => ({ entry: entry as unknown as Record<string, unknown>, client }),
    );
  }

  test("a conversion WITHOUT the tiebreak reset still writes a before/after type entry in the transaction", async () => {
    arrange({ type: "SWISS", rounds: 7, activePlayers: 6 });

    const res = await convert();

    expect(res.status).toBe(200);
    const conversion = auditCalls().find(
      ({ entry }) => (entry.meta as { action?: string } | undefined)?.action === "convertType",
    );
    expect(conversion).toBeDefined();
    expect(conversion!.entry).toMatchObject({
      tournamentId: "t1",
      type: "TOURNAMENT_TYPE_CONVERTED",
      entity: { type: "tournament", id: "t1" },
      before: { type: "SWISS", rounds: 7 },
      after: { type: "ROUND_ROBIN", rounds: 5 },
      meta: { action: "convertType", applyRecommendedTiebreaks: false },
    });
    // Same transaction as the type write: a rolled-back conversion leaves no entry.
    expect(conversion!.client).toBe(tx);
  });

  test("with the tiebreak reset: the conversion entry plus the tiebreak entry", async () => {
    arrange({ type: "SWISS", rounds: 7, activePlayers: 6 });

    await convert({ applyRecommendedTiebreaks: true });

    const conversion = auditCalls().find(
      ({ entry }) => (entry.meta as { action?: string } | undefined)?.action === "convertType",
    );
    expect(conversion!.entry).toMatchObject({
      meta: { action: "convertType", applyRecommendedTiebreaks: true },
    });
    expect(
      auditCalls().some(
        ({ entry }) =>
          (entry.payload as { action?: string } | undefined)?.action === "convertTypeTiebreakReset",
      ),
    ).toBe(true);
  });

  test("a conversion not yet accepted (a round exists) writes no entry", async () => {
    arrange({ type: "SWISS", rounds: 7, activePlayers: 6, startedRounds: 1 });

    const res = await convert();

    expect(res.status).toBe(409);
    expect(logAudit).not.toHaveBeenCalled();
  });
});
