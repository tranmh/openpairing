/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * PUT /api/tournaments/[id] {action:"convertType"} after rounds were played
 * (docs/plans/arbiter-flexibility.md, Phase 3): every outcome's response
 * shape, the acknowledged paths (backup first, TOURNAMENT_TYPE_CONVERTED and
 * BLOCK_OVERRIDDEN in the transaction), the lock order and both race
 * re-checks (under the round lock before any write, and after the writes).
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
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
    // Online play: no running game (the conversion's pre-write check).
    onlineGame: { count: vi.fn(async () => 0) },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
// The WAM group sizes (players active or played, src/lib/wam/group-sizes.ts).
vi.mock("@/lib/wam/group-sizes", () => ({ loadWamGroupSizes: vi.fn(async () => [4, 4]) }));
// The cut groups (active players per group, src/lib/wam/cut-groups.ts).
vi.mock("@/lib/wam/cut-groups", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/wam/cut-groups")>()),
  loadWamCutGroups: vi.fn(async () => [4, 4]),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/images/service", () => ({ deleteAllTournamentImages: vi.fn() }));
vi.mock("@/lib/arbiter/upsert-alias", () => ({ upsertArbiterAlias: vi.fn() }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));
vi.mock("@/lib/tournament-status", () => ({ syncTournamentStatus: vi.fn(async () => null) }));
vi.mock("@/lib/api/stage-name-translator", () => ({
  getStageNameTranslator: vi.fn(async () => (key: string) => key),
}));
// The automatic stage close after an appended knockout stage.
vi.mock("@/lib/stages/transition-target", async (orig) => ({
  ...(await orig<typeof import("@/lib/stages/transition-target")>()),
  loadTransitionTarget: vi.fn(async () => ({ status: 409, code: "STAGE_NOT_COMPLETE", messageKey: "stageNotComplete" })),
}));

// The ranking of the stage the automatic close cuts from (one test drives it).
const rankStageFromContext = vi.hoisted(() => vi.fn());
vi.mock("@/lib/stages/transition", async (orig) => ({
  ...(await orig<typeof import("@/lib/stages/transition")>()),
  rankStageFromContext: (...a: unknown[]) => rankStageFromContext(...a),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { createAutoBackup } from "@/lib/backup";
import { logAudit } from "@/lib/audit";
import { loadTransitionTarget } from "@/lib/stages/transition-target";

type RoundRow = { id: string; roundNumber: number; status: string; wamPhase?: string | null };

const order: string[] = [];
let tournament: Record<string, unknown>;
/** What `tx.round.findMany` answers: 1st call = the re-read under the lock, 2nd = after the writes. */
let underLock: RoundRow[] | null;
let afterWrites: RoundRow[] | null;

function schedule(played: number, total: number, opts: { inProgress?: number } = {}): RoundRow[] {
  return Array.from({ length: total }, (_, i) => {
    const n = i + 1;
    const status = n <= played ? "COMPLETED" : n === opts.inProgress ? "IN_PROGRESS" : "PAIRED";
    return { id: `r${n}`, roundNumber: n, status };
  });
}

function arrange(opts: {
  type: string;
  rounds: number;
  roundsList: RoundRow[];
  players?: number;
  stages?: number;
  fideMode?: string;
  status?: string;
}) {
  tournament = {
    id: "t1",
    type: opts.type,
    status: opts.status ?? "IN_PROGRESS",
    rounds: opts.rounds,
    fideMode: opts.fideMode ?? "NONE",
    roundsList: opts.roundsList,
    players: Array.from({ length: opts.players ?? 8 }, (_, i) => ({ id: `p${i + 1}`, active: true, group: null })),
    teams: [],
    _count: { stages: opts.stages ?? 1 },
  };
  underLock = null;
  afterWrites = null;
  vi.mocked(db.tournament.findUnique).mockResolvedValue(tournament as never);
}

const stage0 = { id: "stage-0", index: 0, pairingSystem: "ROUND_ROBIN", rounds: 7, config: {}, isPlayoff: false, status: "ACTIVE" };

function makeTx() {
  let findManyCalls = 0;
  const rec = (name: string, answer?: (arg: Record<string, unknown>) => unknown) =>
    vi.fn(async (arg: Record<string, unknown>) => {
      order.push(`${name} ${JSON.stringify(arg?.where ?? {})}`);
      return answer ? answer(arg) : undefined;
    });
  const nonPending = () => (tournament.roundsList as RoundRow[]).filter((r) => r.status !== "PENDING");
  return {
    $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
      order.push(`$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim().slice(0, 40)}`);
      return [];
    }),
    round: {
      findMany: vi.fn(async () => {
        findManyCalls += 1;
        order.push(`round.findMany#${findManyCalls}`);
        if (findManyCalls === 1) return underLock ?? nonPending();
        return afterWrites ?? nonPending().filter((r) => r.status === "COMPLETED");
      }),
      deleteMany: rec("round.deleteMany", () => ({ count: 1 })),
      updateMany: rec("round.updateMany", () => ({ count: 1 })),
      count: rec("round.count", () => 0),
    },
    tournament: {
      update: rec("tournament.update", (arg) => ({ ...tournament, ...(arg.data as object) })),
    },
    stage: {
      findMany: rec("stage.findMany", () => [{ ...stage0, pairingSystem: tournament.type }]),
      update: rec("stage.update", (arg) => ({ ...stage0, ...(arg.data as object) })),
      create: rec("stage.create", (arg) => ({ id: "stage-1", ...(arg.data as object) })),
    },
    stageGroup: { deleteMany: rec("stageGroup.deleteMany", () => ({ count: 0 })) },
    tiebreakConfig: { deleteMany: vi.fn(), createMany: vi.fn() },
    onlineGame: { count: vi.fn(async () => 0) },
  };
}
let tx: ReturnType<typeof makeTx>;

async function convert(body: Record<string, unknown>, query = "") {
  const { PUT } = await import("../route");
  const request = {
    json: () => Promise.resolve({ action: "convertType", ...body }),
    url: `https://test/api/tournaments/t1${query}`,
  } as Request;
  return PUT(request, { params: Promise.resolve({ id: "t1" }) }) as unknown as Promise<{
    body: Record<string, unknown> & { block?: Record<string, unknown> };
    status: number;
  }>;
}

const ACK = { acknowledge: ["CONVERT_AFTER_ROUNDS"] };

function audits(type: string) {
  return vi.mocked(logAudit).mock.calls.filter(([e]) => (e as { type?: string }).type === type);
}

beforeEach(() => {
  vi.clearAllMocks();
  order.length = 0;
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    role: "ARBITER",
    session: { user: { id: "u1", role: "ARBITER" } },
  } as never);
  tx = makeTx();
  vi.mocked(db.$transaction).mockImplementation((async (cb: unknown) => (cb as (c: unknown) => unknown)(tx)) as never);
});

describe("convertType after rounds — Saturday: round robin → Swiss after two rounds", () => {
  test("without acknowledgement: 409 CONVERT_AFTER_ROUNDS with what is kept and deleted; nothing written, no backup", async () => {
    arrange({ type: "ROUND_ROBIN", rounds: 7, roundsList: schedule(2, 7) });
    const res = await convert({ targetType: "SWISS", totalRounds: 5 });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("CONVERT_AFTER_ROUNDS");
    expect(res.body.block).toMatchObject({ code: "CONVERT_AFTER_ROUNDS", overridable: true, ack: "CONVERT_AFTER_ROUNDS" });
    expect(res.body.conversion).toEqual({
      mode: "in-place",
      targetType: "SWISS",
      keptRounds: [1, 2],
      deletedRounds: [3, 4, 5, 6, 7],
      totalRounds: 5,
      stage: null,
    });
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("acknowledged: backup, then rounds locked, re-read, unplayed deleted, kept stamped, tournament, stage, re-check", async () => {
    arrange({ type: "ROUND_ROBIN", rounds: 7, roundsList: schedule(2, 7) });
    const res = await convert({ targetType: "SWISS", totalRounds: 5, ...ACK });
    expect(res.status).toBe(200);
    expect(createAutoBackup).toHaveBeenCalledWith("t1", "TYPE_CONVERSION");
    expect(vi.mocked(createAutoBackup).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(db.$transaction).mock.invocationCallOrder[0],
    );
    expect(order).toEqual([
      '$queryRaw SELECT "id" FROM "Round" WHERE "tourname',
      "round.findMany#1",
      'round.deleteMany {"tournamentId":"t1","roundNumber":{"in":[3,4,5,6,7]}}',
      'round.updateMany {"tournamentId":"t1","roundNumber":{"in":[1,2]},"pairingSystem":null}',
      'tournament.update {"id":"t1"}',
      'stage.findMany {"tournamentId":"t1"}',
      'stageGroup.deleteMany {"stageId":"stage-0"}',
      'stage.update {"id":"stage-0"}',
      'stage.update {"id":"stage-0"}',
      "round.findMany#2",
    ]);
    expect(tx.round.updateMany.mock.calls[0][0]).toMatchObject({ data: { pairingSystem: "ROUND_ROBIN" } });
    expect(tx.tournament.update.mock.calls[0][0]).toMatchObject({
      data: { type: "SWISS", rounds: 5, status: "IN_PROGRESS", rrMode: "standard" },
    });
    expect(tx.stage.update.mock.calls[0][0]).toMatchObject({ data: { pairingSystem: "SWISS", rounds: 5 } });
    expect(tx.stage.update.mock.calls[1][0]).toMatchObject({ data: { status: "ACTIVE" } });
    expect(res.body).toMatchObject({
      type: "SWISS",
      conversion: { mode: "in-place", keptRounds: [1, 2], deletedRounds: [3, 4, 5, 6, 7], totalRounds: 5 },
    });
  });

  test("the acknowledgement may come as ?ack=", async () => {
    arrange({ type: "ROUND_ROBIN", rounds: 7, roundsList: schedule(2, 7) });
    const res = await convert({ targetType: "SWISS", totalRounds: 5 }, "?ack=CONVERT_AFTER_ROUNDS");
    expect(res.status).toBe(200);
  });

  test("audited in the transaction: TOURNAMENT_TYPE_CONVERTED (before/after, kept, deleted) and BLOCK_OVERRIDDEN", async () => {
    arrange({ type: "ROUND_ROBIN", rounds: 7, roundsList: schedule(2, 7) });
    await convert({ targetType: "SWISS", totalRounds: 5, ...ACK });
    const [converted] = audits("TOURNAMENT_TYPE_CONVERTED");
    expect(converted[0]).toMatchObject({
      tournamentId: "t1",
      entity: { type: "tournament", id: "t1" },
      before: { type: "ROUND_ROBIN", rounds: 7 },
      after: { type: "SWISS", rounds: 5, pairingSystem: "SWISS" },
      meta: { action: "convertType", mode: "in-place", keptRounds: [1, 2], deletedRounds: [3, 4, 5, 6, 7] },
    });
    expect(converted[1]).toBe(tx);
    const [override] = audits("BLOCK_OVERRIDDEN");
    expect(override[0]).toMatchObject({ meta: { block: "CONVERT_AFTER_ROUNDS", action: "convertType" } });
    expect(override[1]).toBe(tx);
  });
});

describe("convertType after rounds — Swiss → round robin continues by hand", () => {
  test("rrMode manual, the remaining round-robin length", async () => {
    arrange({ type: "SWISS", rounds: 7, players: 6, roundsList: schedule(2, 3) });
    const res = await convert({ targetType: "ROUND_ROBIN", ...ACK });
    expect(res.status).toBe(200);
    expect(tx.tournament.update.mock.calls[0][0]).toMatchObject({
      data: { type: "ROUND_ROBIN", rrMode: "manual", rounds: 5 },
    });
  });
});

describe("convertType after rounds — Swiss → knockout appends a stage", () => {
  test("the cut size is required: 400", async () => {
    arrange({ type: "SWISS", rounds: 7, roundsList: schedule(2, 2) });
    const res = await convert({ targetType: "KNOCKOUT", ...ACK });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "convertCutSizeRequired", code: "CUT_SIZE_REQUIRED" });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("an invalid cut: 400 with the bound", async () => {
    arrange({ type: "SWISS", rounds: 7, roundsList: schedule(2, 2) });
    const res = await convert({ targetType: "KNOCKOUT", cutSize: 20, ...ACK });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "CUT_SIZE_INVALID" });
  });

  test("acknowledged: stage 0 ends after the played rounds with a TOP_K cut, a KNOCKOUT stage follows, the type stays", async () => {
    arrange({ type: "SWISS", rounds: 7, roundsList: schedule(2, 3) });
    const res = await convert({ targetType: "KNOCKOUT", cutSize: 4, ...ACK });
    expect(res.status).toBe(200);
    expect(tx.tournament.update.mock.calls[0][0]).toMatchObject({
      data: { type: "SWISS", rounds: 4, status: "IN_PROGRESS", koTotalRounds: null },
    });
    expect(tx.stage.update.mock.calls[0][0]).toMatchObject({
      where: { id: "stage-0" },
      data: {
        rounds: 2,
        status: "ACTIVE",
        transitionRule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      },
    });
    expect(tx.stage.create.mock.calls[0][0]).toMatchObject({
      data: { index: 1, pairingSystem: "KNOCKOUT", status: "PENDING", rounds: 2, isPlayoff: false },
    });
    // The close is tried at once; a cut the arbiter must resolve stays pending.
    expect(loadTransitionTarget).toHaveBeenCalledWith("t1", "stage-0", { requireActiveAndComplete: true });
    expect(res.body).toMatchObject({
      conversion: { mode: "append-stage", stage: { pairingSystem: "KNOCKOUT", cutSize: 4, rounds: 2 }, transitionPending: true },
    });
    const [converted] = audits("TOURNAMENT_TYPE_CONVERTED");
    expect(converted[0]).toMatchObject({
      before: { type: "SWISS" },
      after: { type: "SWISS", pairingSystem: "KNOCKOUT" },
      meta: { mode: "append-stage", cutSize: 4 },
    });
  });
});

describe("convertType after rounds — the automatic close of a team stage", () => {
  test("SWISS_TEAM → KNOCKOUT_TEAM with a decided cut: STAGE_CLOSED audits the seeded TEAM ids", async () => {
    // Issue 5 fix round (docs/plans/entropy-refactoring-round-2.md): a team
    // seed carries only `teamId`, and the audit's `seeding[].entrantId` names it.
    arrange({ type: "SWISS_TEAM", rounds: 5, roundsList: schedule(2, 3) });
    tournament.teams = Array.from({ length: 6 }, (_, i) => ({ id: `t${i + 1}`, active: true }));
    const rule = { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" };
    vi.mocked(loadTransitionTarget).mockResolvedValueOnce({
      stage: { ...stage0, pairingSystem: "SWISS_TEAM", transitionRule: rule },
      nextStage: { id: "stage-1", index: 1, pairingSystem: "KNOCKOUT_TEAM" },
      rule,
      ctx: {},
    } as never);
    rankStageFromContext.mockResolvedValueOnce(
      Array.from({ length: 6 }, (_, i) => ({ teamId: `t${i + 1}`, rank: i + 1, score: 10 - i, tiebreaks: [] })),
    );
    tx = Object.assign(makeTx(), {
      stageSlot: { count: vi.fn(async () => 0), createMany: vi.fn(async () => ({ count: 4 })) },
    });

    const res = await convert({ targetType: "KNOCKOUT_TEAM", cutSize: 4, ...ACK });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ conversion: { mode: "append-stage", transitionPending: false } });
    const [closed] = audits("STAGE_CLOSED");
    expect((closed[0] as { meta: Record<string, unknown> }).meta).toMatchObject({
      via: "convertType",
      qualifierIds: ["t1", "t2", "t3", "t4"],
      seeding: [
        { seed: 1, entryRank: 1, entrantId: "t1" },
        { seed: 2, entryRank: 2, entrantId: "t2" },
        { seed: 3, entryRank: 3, entrantId: "t3" },
        { seed: 4, entryRank: 4, entrantId: "t4" },
      ],
    });
  });
});

describe("convertType after rounds — explained refusals", () => {
  test("a round in progress: 409 class ii, its ways out, an acknowledgement changes nothing", async () => {
    arrange({ type: "ROUND_ROBIN", rounds: 7, roundsList: schedule(2, 7, { inProgress: 3 }) });
    const res = await convert({ targetType: "SWISS", acknowledge: ["CONVERT_AFTER_ROUNDS", "CONVERT_ROUND_IN_PROGRESS"] });
    expect(res.status).toBe(409);
    expect(res.body.block).toMatchObject({ code: "CONVERT_ROUND_IN_PROGRESS", overridable: false, ack: null });
    const ids = (res.body.block!.workarounds as { id: string }[]).map((w) => w.id);
    expect(ids).toEqual(["enterResults", "forceCompleteRound", "deleteRound", "openPairings"]);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test.each([
    ["KNOCKOUT", "SWISS", "CONVERT_FROM_KNOCKOUT"],
    ["SWISS", "WAM", "CONVERT_TO_WAM"],
  ])("%s → %s after rounds: %s with copy / by hand as ways out", async (from, to, code) => {
    arrange({ type: from, rounds: 7, roundsList: schedule(1, 1) });
    const res = await convert({ targetType: to, cutSize: 4, ...ACK });
    expect(res.status).toBe(409);
    expect(res.body.block).toMatchObject({ code, overridable: false });
    const ids = (res.body.block!.workarounds as { id: string }[]).map((w) => w.id);
    expect(ids).toEqual(["copyTournament", "openPairings"]);
  });

  // A9 (WAM knockout on stages): WAM → KNOCKOUT after the group rounds is an
  // appended stage cut per group; a cut the groups cannot send evenly is a 400
  // naming the group count (groups [4, 4] from the mocked group sizes).
  test("WAM → KNOCKOUT after rounds, a cut that is no multiple of the groups: 400 CUT_SIZE_INVALID, the WAM wording", async () => {
    arrange({ type: "WAM", rounds: 7, roundsList: schedule(1, 1) });
    const res = await convert({ targetType: "KNOCKOUT", cutSize: 3, ...ACK });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "CUT_SIZE_INVALID", error: "convertWamToKnockout" });
  });

  test("WAM → KNOCKOUT after rounds, cut 4 of two groups: a per-group cut, crossed seeds", async () => {
    arrange({ type: "WAM", rounds: 7, roundsList: schedule(1, 1) });
    const res = await convert({ targetType: "KNOCKOUT", cutSize: 4, ...ACK });
    expect(res.status).toBe(200);
    expect(res.body.conversion).toMatchObject({ mode: "append-stage", stage: { cutSize: 4, perGroup: 2 } });
  });

  test("a multi-stage pipeline with rounds: CONVERT_MULTI_STAGE", async () => {
    arrange({ type: "SWISS", rounds: 7, stages: 2, roundsList: schedule(1, 1) });
    const res = await convert({ targetType: "ROUND_ROBIN", ...ACK });
    expect(res.body.block).toMatchObject({ code: "CONVERT_MULTI_STAGE" });
  });

  // Final review, finding 10: the FIDE break-glass — accepting revokes FIDE mode.
  test("FIDE mode with rounds: CONVERT_FIDE_MODE to accept (ack FIDE_MODE_LOCKED), the settings as way out", async () => {
    arrange({ type: "SWISS", rounds: 7, fideMode: "ACTIVE", roundsList: schedule(1, 1) });
    const res = await convert({ targetType: "ROUND_ROBIN", ...ACK });
    expect(res.status).toBe(409);
    expect(res.body.block).toMatchObject({ code: "CONVERT_FIDE_MODE", overridable: true, ack: "FIDE_MODE_LOCKED" });
    expect((res.body.block!.workarounds as { id: string }[])[0]).toMatchObject({ id: "openSettings", kind: "link" });
  });

  test("FIDE mode with rounds accepted: converted, FIDE mode revoked in the same transaction", async () => {
    arrange({ type: "SWISS", rounds: 7, fideMode: "ACTIVE", roundsList: schedule(1, 1) });
    const res = await convert({ targetType: "ROUND_ROBIN", acknowledge: ["CONVERT_AFTER_ROUNDS", "FIDE_MODE_LOCKED"] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const updates = tx.tournament.update.mock.calls.map(([a]) => (a as { data: Record<string, unknown> }).data);
    expect(updates.some((d) => d.fideMode === "REVOKED")).toBe(true);
    expect(audits("FIDE_MODE_REVOKED")[0][0]).toMatchObject({ meta: { action: "TYPE_CONVERSION" } });
    expect(audits("BLOCK_OVERRIDDEN").map(([e]) => (e as unknown as { meta: { block: string } }).meta.block)).toEqual([
      "CONVERT_AFTER_ROUNDS",
      "CONVERT_FIDE_MODE",
    ]);
  });

  test("a total that leaves no round to play: 400 with the minimum", async () => {
    arrange({ type: "ROUND_ROBIN", rounds: 7, roundsList: schedule(2, 7) });
    const res = await convert({ targetType: "SWISS", totalRounds: 2, ...ACK });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "convertTotalRoundsTooSmall", code: "TOTAL_ROUNDS_TOO_SMALL" });
  });
});

// Final review, finding 1: the "Saturday state" — type SWISS while the single
// implicit stage paired a round robin. The conversion plans from the system
// that paired the rounds (the stage's), so "convert to SWISS" re-syncs the
// stage through the normal mid-event path instead of answering SAME_TYPE, and
// "convert to ROUND_ROBIN" only corrects the type.
describe("convertType after rounds — type and stage system disagree", () => {
  function arrangeMismatch(stageSystem = "ROUND_ROBIN") {
    arrange({ type: "SWISS", rounds: 7, roundsList: schedule(2, 7) });
    tournament.stages = [{ pairingSystem: stageSystem, isPlayoff: false, config: {} }];
    tx.stage.findMany.mockImplementation(async (arg: Record<string, unknown>) => {
      order.push(`stage.findMany ${JSON.stringify(arg?.where ?? {})}`);
      return [{ ...stage0, pairingSystem: stageSystem }];
    });
  }

  test("convert to SWISS without acknowledgement: 409 CONVERT_AFTER_ROUNDS planned from the round robin (not SAME_TYPE)", async () => {
    arrangeMismatch();
    const res = await convert({ targetType: "SWISS", totalRounds: 5 });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("CONVERT_AFTER_ROUNDS");
    expect(res.body.conversion).toEqual({
      mode: "in-place",
      targetType: "SWISS",
      keptRounds: [1, 2],
      deletedRounds: [3, 4, 5, 6, 7],
      totalRounds: 5,
      stage: null,
    });
  });

  test("convert to SWISS acknowledged: the unplayed schedule deleted, rounds 1–2 stamped ROUND_ROBIN, the stage becomes SWISS", async () => {
    arrangeMismatch();
    const res = await convert({ targetType: "SWISS", totalRounds: 5, ...ACK });
    expect(res.status).toBe(200);
    expect(tx.round.deleteMany.mock.calls[0][0]).toMatchObject({
      where: { tournamentId: "t1", roundNumber: { in: [3, 4, 5, 6, 7] } },
    });
    expect(tx.round.updateMany.mock.calls[0][0]).toMatchObject({ data: { pairingSystem: "ROUND_ROBIN" } });
    expect(tx.tournament.update.mock.calls[0][0]).toMatchObject({
      data: { type: "SWISS", rounds: 5, status: "IN_PROGRESS", rrMode: "standard" },
    });
    expect(tx.stage.update.mock.calls[0][0]).toMatchObject({ data: { pairingSystem: "SWISS", rounds: 5 } });
    const [converted] = audits("TOURNAMENT_TYPE_CONVERTED");
    expect(converted[0]).toMatchObject({
      before: { type: "SWISS", pairingSystem: "ROUND_ROBIN" },
      after: { type: "SWISS", pairingSystem: "SWISS" },
      meta: { mode: "in-place", pairedAs: "ROUND_ROBIN", keptRounds: [1, 2] },
    });
  });

  test("convert to ROUND_ROBIN (the stage's system): CONVERT_KEEP_PAIRING_SYSTEM, then only the type changes", async () => {
    arrangeMismatch();
    const asked = await convert({ targetType: "ROUND_ROBIN" });
    expect(asked.status).toBe(409);
    expect(asked.body.block).toMatchObject({ code: "CONVERT_KEEP_PAIRING_SYSTEM", overridable: true });
    expect(asked.body.conversion).toMatchObject({ mode: "adopt-stage", keptRounds: [1, 2, 3, 4, 5, 6, 7], deletedRounds: [] });

    afterWrites = schedule(2, 7);
    const res = await convert({ targetType: "ROUND_ROBIN", acknowledge: ["CONVERT_KEEP_PAIRING_SYSTEM"] });
    expect(res.status).toBe(200);
    expect(tx.round.deleteMany).not.toHaveBeenCalled();
    expect(tx.tournament.update.mock.calls[0][0]).toMatchObject({ data: { type: "ROUND_ROBIN", rounds: 7 } });
    // The stage keeps its system (it paired every round already).
    const stageWrites = tx.stage.update.mock.calls.map(([arg]) => (arg as { data: Record<string, unknown> }).data);
    expect(stageWrites.some((d) => "pairingSystem" in d)).toBe(false);
    expect(res.body).toMatchObject({ type: "ROUND_ROBIN", conversion: { mode: "adopt-stage" } });
    const [override] = audits("BLOCK_OVERRIDDEN");
    expect(override[0]).toMatchObject({ meta: { block: "CONVERT_KEEP_PAIRING_SYSTEM" } });
  });

  test("a bracket under type SWISS: converting is explained (CONVERT_FROM_KNOCKOUT), never SAME_TYPE", async () => {
    arrangeMismatch("KNOCKOUT");
    const res = await convert({ targetType: "SWISS", ...ACK });
    expect(res.status).toBe(409);
    expect(res.body.block).toMatchObject({ code: "CONVERT_FROM_KNOCKOUT" });
  });
});

describe("convertType after rounds — races", () => {
  test("a result entered while the conversion waited for the lock: 409, nothing written", async () => {
    arrange({ type: "ROUND_ROBIN", rounds: 7, roundsList: schedule(2, 7) });
    underLock = schedule(2, 7, { inProgress: 3 }).filter((r) => r.status !== "PENDING");
    const res = await convert({ targetType: "SWISS", totalRounds: 5, ...ACK });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: "convertStateChanged", code: "CONVERSION_STATE_CHANGED" });
    expect(tx.tournament.update).not.toHaveBeenCalled();
    expect(tx.round.deleteMany).not.toHaveBeenCalled();
    expect(audits("TOURNAMENT_TYPE_CONVERTED")).toHaveLength(0);
  });

  test("a round a generation committed before the conversion's Tournament write: 409 after the writes (rolled back)", async () => {
    arrange({ type: "ROUND_ROBIN", rounds: 7, roundsList: schedule(2, 7) });
    afterWrites = [...schedule(2, 2), { id: "r3", roundNumber: 3, status: "PAIRED" }];
    const res = await convert({ targetType: "SWISS", totalRounds: 5, ...ACK });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "CONVERSION_STATE_CHANGED" });
    expect(order.at(-1)).toBe("round.findMany#2");
    expect(audits("TOURNAMENT_TYPE_CONVERTED")).toHaveLength(0);
  });
});
