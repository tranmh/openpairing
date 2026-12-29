/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/tournaments/[id]/players with `missedRounds`
 * (docs/plans/arbiter-flexibility.md, Phase 4): validation, the FIDE-mode
 * block and its break-glass, the bye rows written in the same transaction,
 * the explained notice of a fixed schedule, the writer's conflict under the
 * round lock.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess: vi.fn() }));
// The starting rank is read under the Tournament row (FINDING-11,
// src/lib/starting-rank.ts; the lock is pinned in its own test): here it
// answers the mocked maximum + 1.
vi.mock("@/lib/starting-rank", async () => {
  const { db } = await import("@/lib/db");
  return {
    nextStartingRank: vi.fn(async (tx: { player?: { aggregate?: unknown } }, tournamentId: string) => {
      const client = (tx?.player?.aggregate ? tx : db) as typeof db;
      const max = (await client.player.aggregate({ where: { tournamentId }, _max: { startingRank: true } } as never)) as
        | { _max?: { startingRank?: number | null } }
        | undefined;
      return (max?._max?.startingRank ?? 0) + 1;
    }),
  };
});

vi.mock("@/lib/db", () => ({
  db: {
    player: { aggregate: vi.fn(), create: vi.fn() },
    round: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns: string) => (key: string, params?: Record<string, unknown>) =>
    `${ns}.${key}${params && Object.keys(params).length ? JSON.stringify(params) : ""}`),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn().mockResolvedValue("b1") }));
vi.mock("@/lib/fide-mode", () => ({ revokeFideMode: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/late-entry/context", () => ({ loadLateEntryContext: vi.fn() }));
vi.mock("@/lib/late-entry/apply", async (orig) => ({
  ...(await orig<typeof import("@/lib/late-entry/apply")>()),
  insertLateEntryByes: vi.fn(),
  // The first statement of the transaction (src/lib/late-entry/apply.ts); the rounds lock is a no-op here.
  lockMissedRounds: vi.fn(async () => undefined),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { revokeFideMode } from "@/lib/fide-mode";
import { loadLateEntryContext, type LateEntryContext } from "@/lib/late-entry/context";
import { insertLateEntryByes, LateEntryConflict, lockMissedRounds } from "@/lib/late-entry/apply";
import { lateEntrySituation } from "@/lib/late-entry/missed-rounds";

const mockCreate = vi.mocked(db.player.create);
const mockInsert = vi.mocked(insertLateEntryByes);
const mockCtx = vi.mocked(loadLateEntryContext);

const ROUNDS = [
  { roundNumber: 1, status: "COMPLETED" as const },
  { roundNumber: 2, status: "COMPLETED" as const },
  { roundNumber: 3, status: "PAIRED" as const },
];

function ctx(system: LateEntryContext["system"], over: Partial<LateEntryContext> = {}): LateEntryContext {
  return {
    system,
    situation: lateEntrySituation({ entity: "player", system, rounds: ROUNDS }),
    rounds: ROUNDS,
    koFirstRoundPaired: false,
    fideMode: "NONE",
    pointsForBye: 1,
    pointsForRequestedBye: 0.5,
    boardCount: 4,
    ...over,
  };
}

async function post(body: unknown) {
  const { POST } = await import("../route");
  return POST({ json: () => Promise.resolve(body) } as Request, { params: Promise.resolve({ id: "t1" }) }) as unknown as Promise<{
    body: Record<string, unknown> & { block?: Record<string, unknown>; notice?: Record<string, unknown> };
    status: number;
  }>;
}

const tx = { player: { create: mockCreate } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  vi.mocked(db.player.aggregate).mockResolvedValue({ _max: { startingRank: 7 } } as never);
  vi.mocked(db.round.count).mockResolvedValue(3 as never);
  mockCreate.mockImplementation(((args: { data: Record<string, unknown> }) => Promise.resolve({ id: "p-new", ...args.data })) as never);
  vi.mocked(db.$transaction).mockImplementation((async (cb: (t: unknown) => unknown) => cb(tx)) as never);
  mockCtx.mockResolvedValue(ctx("SWISS"));
  mockInsert.mockImplementation(async (_tx, { missedRounds }) =>
    missedRounds.map((m) => ({ roundNumber: m.roundNumber, before: null, after: m.result })),
  );
});

const LATE = {
  name: "Late Larry",
  ratingNational: 1800,
  missedRounds: [
    { roundNumber: 1, result: "ZERO_POINT_BYE" },
    { roundNumber: 2, result: "HALF_POINT_BYE" },
  ],
};

describe("missed rounds of a late entrant", () => {
  test("Swiss: the player and the bye rows in one transaction; the answer names the rows and the open round", async () => {
    const res = await post(LATE);
    expect(res.status).toBe(201);
    expect(mockInsert).toHaveBeenCalledWith(tx, {
      tournamentId: "t1",
      playerId: "p-new",
      missedRounds: LATE.missedRounds,
    });
    // Not Player columns.
    const data = (mockCreate.mock.calls[0]![0] as { data: Record<string, unknown> }).data;
    expect(data).not.toHaveProperty("missedRounds");
    expect(data).not.toHaveProperty("acknowledge");
    expect(data).not.toHaveProperty("pointsAdd");
    expect(res.body.missedRounds).toEqual([
      { roundNumber: 1, before: null, after: "ZERO_POINT_BYE" },
      { roundNumber: 2, before: null, after: "HALF_POINT_BYE" },
    ]);
    expect(res.body.notice).toMatchObject({ code: "LATE_ENTRY_OPEN_ROUND", overridable: false });
    expect(vi.mocked(logAudit).mock.calls[0]![0]).toMatchObject({
      type: "PLAYER_ADDED",
      meta: { lateEntry: true, missedRounds: expect.any(Array) },
    });
  });

  test("global lock order: the missed rounds are locked before the new player row (whose insert holds the Tournament row's key share)", async () => {
    await post(LATE);
    expect(vi.mocked(lockMissedRounds)).toHaveBeenCalledWith(tx, "t1", [1, 2]);
    expect(vi.mocked(lockMissedRounds).mock.invocationCallOrder[0]).toBeLessThan(mockCreate.mock.invocationCallOrder[0]);
  });

  test("a round not completed: 400, nothing written", async () => {
    const res = await post({ ...LATE, missedRounds: [{ roundNumber: 3, result: "BYE" }] });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "MISSED_ROUNDS_INVALID", error: 'tournamentApi.missedRoundNotCompleted{"round":3}' });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("a round twice: 400", async () => {
    const res = await post({ ...LATE, missedRounds: [{ roundNumber: 1, result: "BYE" }, { roundNumber: 1, result: "BYE" }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain("missedRoundDuplicate");
  });

  test("an unknown result: 400 (Zod)", async () => {
    const res = await post({ ...LATE, missedRounds: [{ roundNumber: 1, result: "WHITE_WIN" }] });
    expect(res.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("before round 1: missed rounds are refused", async () => {
    vi.mocked(db.round.count).mockResolvedValue(0 as never);
    const res = await post(LATE);
    expect(res.status).toBe(400);
    expect(res.body.error).toContain("missedRoundsNotApplicable");
    expect(mockCtx).not.toHaveBeenCalled();
  });

  test("before round 1 without missed rounds: no late-entry fields in the answer", async () => {
    vi.mocked(db.round.count).mockResolvedValue(0 as never);
    const res = await post({ name: "Early" });
    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty("notice");
    expect(res.body).not.toHaveProperty("missedRounds");
  });

  test("the writer's conflict under the round lock: 409, nothing committed", async () => {
    mockInsert.mockRejectedValue(new LateEntryConflict("missedRoundNotCompleted", { round: 2 }));
    const res = await post(LATE);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "MISSED_ROUNDS_CONFLICT" });
  });
});

describe("FIDE mode", () => {
  test("zero and the requested-bye value pass", async () => {
    mockCtx.mockResolvedValue(ctx("SWISS", { fideMode: "ACTIVE" }));
    const res = await post(LATE);
    expect(res.status).toBe(201);
    expect(revokeFideMode).not.toHaveBeenCalled();
  });

  test("a full-point bye is an explained block (legacy code FIDE_MODE_LOCKED), nothing written", async () => {
    mockCtx.mockResolvedValue(ctx("SWISS", { fideMode: "ACTIVE" }));
    const res = await post({ ...LATE, missedRounds: [{ roundNumber: 1, result: "BYE" }] });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "FIDE_MODE_LOCKED",
      block: { code: "LATE_ENTRY_FIDE_BYE", overridable: true, ack: "FIDE_MODE_LOCKED" },
    });
    expect(mockCreate).not.toHaveBeenCalled();
    expect(createAutoBackup).not.toHaveBeenCalled();
  });

  test.each([{ breakGlass: true }, { acknowledge: ["FIDE_MODE_LOCKED"] }])(
    "accepted (%o): backup, BLOCK_OVERRIDDEN, FIDE mode revoked in the transaction",
    async (ack) => {
      mockCtx.mockResolvedValue(ctx("SWISS", { fideMode: "ACTIVE" }));
      const res = await post({ ...LATE, missedRounds: [{ roundNumber: 1, result: "BYE" }], ...ack });
      expect(res.status).toBe(201);
      expect(createAutoBackup).toHaveBeenCalledWith("t1", "BLOCK_OVERRIDE");
      expect(revokeFideMode).toHaveBeenCalledWith(tx, "t1", expect.anything(), "LATE_ENTRY_BYE");
      expect(vi.mocked(logAudit).mock.calls.map((c) => (c[0] as { type: string }).type)).toEqual([
        "BLOCK_OVERRIDDEN",
        "PLAYER_ADDED",
      ]);
    },
  );
});

describe("a fixed schedule or bracket", () => {
  test.each(["ROUND_ROBIN", "WAM"] as const)("%s: added, not paired; the notice offers by hand and convert to Swiss", async (system) => {
    mockCtx.mockResolvedValue(ctx(system));
    const res = await post({ name: "Late" });
    expect(res.status).toBe(201);
    expect(res.body.notice).toMatchObject({
      code: "LATE_ENTRY_NOT_PAIRED",
      overridable: false,
      workarounds: [
        { id: "createRoundByHand", kind: "link", href: "/tournaments/t1/pairings" },
        { id: "convertToSwiss", kind: "link", href: "/tournaments/t1" },
      ],
    });
  });

  test("knockout round 1 still paired: a free bye slot first", async () => {
    mockCtx.mockResolvedValue(ctx("KNOCKOUT", { koFirstRoundPaired: true }));
    const res = await post({ name: "Late" });
    expect((res.body.notice as { workarounds: { id: string }[] }).workarounds.map((w) => w.id)).toEqual([
      "placeInByeSlot",
      "createRoundByHand",
    ]);
  });

  test("missed rounds in a round robin: 400", async () => {
    mockCtx.mockResolvedValue(ctx("ROUND_ROBIN"));
    const res = await post(LATE);
    expect(res.status).toBe(400);
    expect(res.body.error).toContain("missedRoundsNotApplicable");
  });
});
