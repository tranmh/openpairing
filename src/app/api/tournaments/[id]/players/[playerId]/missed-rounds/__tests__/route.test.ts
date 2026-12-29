/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * GET / PUT …/players/[playerId]/missed-rounds (docs/plans/arbiter-flexibility.md,
 * Phase 4): the arbiter adds, changes or removes the missed-round byes of an
 * existing player.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireTournamentReadAccess: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    player: { findUnique: vi.fn() },
    pairing: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns: string) => (key: string) => `${ns}.${key}`),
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
  applyMissedRounds: vi.fn(),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { revokeFideMode } from "@/lib/fide-mode";
import { loadLateEntryContext, type LateEntryContext } from "@/lib/late-entry/context";
import { applyMissedRounds, LateEntryConflict } from "@/lib/late-entry/apply";
import { lateEntrySituation } from "@/lib/late-entry/missed-rounds";

const ROUNDS = [
  { roundNumber: 1, status: "COMPLETED" as const },
  { roundNumber: 2, status: "COMPLETED" as const },
  { roundNumber: 3, status: "COMPLETED" as const },
];
function ctx(over: Partial<LateEntryContext> = {}): LateEntryContext {
  const system = over.system ?? "SWISS";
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

type Res = { body: Record<string, unknown>; status: number };
const params = Promise.resolve({ id: "t1", playerId: "p1" });
async function get(): Promise<Res> {
  const { GET } = await import("../route");
  return GET({} as Request, { params }) as unknown as Promise<Res>;
}
async function put(body: unknown): Promise<Res> {
  const { PUT } = await import("../route");
  return PUT({ json: () => Promise.resolve(body) } as Request, { params }) as unknown as Promise<Res>;
}

const tx = { marker: "tx" };
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  vi.mocked(requireTournamentReadAccess).mockResolvedValue({ access: "READ_ONLY" } as never);
  vi.mocked(db.player.findUnique).mockResolvedValue({ id: "p1", name: "Late" } as never);
  // Round 1: a half-point bye; round 2: a game; round 3: absent.
  vi.mocked(db.pairing.findMany).mockResolvedValue([
    { blackPlayerId: null, result: "HALF_POINT_BYE", round: { roundNumber: 1 } },
    { blackPlayerId: "opp", result: "DRAW", round: { roundNumber: 2 } },
  ] as never);
  vi.mocked(loadLateEntryContext).mockResolvedValue(ctx());
  vi.mocked(db.$transaction).mockImplementation((async (cb: (t: unknown) => unknown) => cb(tx)) as never);
  vi.mocked(applyMissedRounds).mockImplementation(async (_tx, { changes }) =>
    changes.map((c) => ({ roundNumber: c.roundNumber, before: null, after: c.result })),
  );
});

describe("GET", () => {
  test("every completed round with the player's bye, or none, and whether a game was played (read access)", async () => {
    const res = await get();
    expect(requireTournamentReadAccess).toHaveBeenCalledWith("t1");
    expect(res.body).toEqual({
      kind: "byes",
      editable: true,
      allowedResults: ["ZERO_POINT_BYE", "HALF_POINT_BYE", "BYE"],
      fideMode: "NONE",
      rounds: [
        { roundNumber: 1, result: "HALF_POINT_BYE", hasGame: false },
        { roundNumber: 2, result: null, hasGame: true },
        { roundNumber: 3, result: null, hasGame: false },
      ],
    });
  });

  test("FIDE mode narrows the choices; a round robin is not editable", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue(ctx({ fideMode: "ACTIVE" }));
    expect((await get()).body.allowedResults).toEqual(["ZERO_POINT_BYE", "HALF_POINT_BYE"]);
    vi.mocked(loadLateEntryContext).mockResolvedValue(ctx({ system: "ROUND_ROBIN" }));
    expect((await get()).body).toMatchObject({ kind: "not-paired", editable: false });
  });

  test("unknown player: 404", async () => {
    vi.mocked(db.player.findUnique).mockResolvedValue(null as never);
    expect((await get()).status).toBe(404);
  });
});

describe("PUT", () => {
  test("changes, removes, adds — backup first, one audit entry", async () => {
    const res = await put({
      missedRounds: [
        { roundNumber: 1, result: null },
        { roundNumber: 3, result: "ZERO_POINT_BYE" },
      ],
    });
    expect(res.status).toBe(200);
    expect(createAutoBackup).toHaveBeenCalledWith("t1", "MISSED_ROUNDS_EDITED");
    expect(applyMissedRounds).toHaveBeenCalledWith(tx, {
      tournamentId: "t1",
      playerId: "p1",
      changes: [
        { roundNumber: 1, result: null },
        { roundNumber: 3, result: "ZERO_POINT_BYE" },
      ],
    });
    expect(vi.mocked(logAudit).mock.calls[0]![0]).toMatchObject({
      type: "PLAYER_UPDATED",
      meta: { missedRounds: expect.any(Array) },
    });
  });

  test("a round where the player has a game: 400, nothing written", async () => {
    const res = await put({ missedRounds: [{ roundNumber: 2, result: "BYE" }] });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "MISSED_ROUNDS_INVALID", error: "tournamentApi.missedRoundHasGame" });
    expect(applyMissedRounds).not.toHaveBeenCalled();
    expect(createAutoBackup).not.toHaveBeenCalled();
  });

  test("an empty list: 400 (Zod)", async () => {
    expect((await put({ missedRounds: [] })).status).toBe(400);
  });

  test("FIDE mode: a full-point bye is the explained block; accepted it revokes", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue(ctx({ fideMode: "ACTIVE" }));
    const refused = await put({ missedRounds: [{ roundNumber: 3, result: "BYE" }] });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ block: { code: "LATE_ENTRY_FIDE_BYE" } });
    const accepted = await put({ missedRounds: [{ roundNumber: 3, result: "BYE" }], breakGlass: true });
    expect(accepted.status).toBe(200);
    expect(createAutoBackup).toHaveBeenCalledWith("t1", "BLOCK_OVERRIDE");
    expect(revokeFideMode).toHaveBeenCalledWith(tx, "t1", expect.anything(), "LATE_ENTRY_BYE");
  });

  test("the round was reopened meanwhile (writer conflict under the lock): 409", async () => {
    vi.mocked(applyMissedRounds).mockRejectedValue(new LateEntryConflict("missedRoundNotCompleted", { round: 3 }));
    const res = await put({ missedRounds: [{ roundNumber: 3, result: "BYE" }] });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("MISSED_ROUNDS_CONFLICT");
  });

  test("not started / no tournament: 400 not applicable", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue(null);
    const res = await put({ missedRounds: [{ roundNumber: 1, result: "BYE" }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("tournamentApi.missedRoundsNotApplicable");
  });
});
