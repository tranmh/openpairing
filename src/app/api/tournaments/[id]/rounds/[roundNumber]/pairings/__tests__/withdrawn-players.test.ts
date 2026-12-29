/// <reference types="vitest/globals" />
/**
 * PATCH …/rounds/[n]/pairings seating a withdrawn player
 * (docs/plans/arbiter-flexibility.md, Phase 4 sweep): the explained,
 * acknowledgeable PLAYER_WITHDRAWN block (class i). Accepting it
 * (`acknowledge: ["PLAYER_WITHDRAWN"]`) reinstates the players under the
 * round lock — re-read there, so a player another request reinstated
 * meanwhile is not reinstated twice — with one PLAYER_REINSTATED entry each
 * and one BLOCK_OVERRIDDEN entry; the auto-backup comes first.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: {
    round: { findUnique: vi.fn() },
    player: { findMany: vi.fn() },
    tournament: { findUniqueOrThrow: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string, params?: Record<string, unknown>) =>
    params && Object.keys(params).length > 0 ? `${key} ${JSON.stringify(params)}` : key,
  ),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));
vi.mock("@/lib/chess960", () => ({ stampChess960Positions: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/event/active-elsewhere", async (orig) => ({
  ...(await orig<typeof import("@/lib/event/active-elsewhere")>()),
  loadActiveElsewhere: vi.fn(),
}));

import { db } from "@/lib/db";
import { loadActiveElsewhere } from "@/lib/event/active-elsewhere";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { createAutoBackup } from "@/lib/backup";
import { logAudit } from "@/lib/audit";

const mockRoundFindUnique = vi.mocked(db.round.findUnique);
const mockPlayerFindMany = vi.mocked(db.player.findMany);
const mockTransaction = vi.mocked(db.$transaction);

const existingPairings = [
  { id: "pairing1", whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1, roundId: "round1", result: "NOT_PLAYED" },
];

let txPlayerFindMany: ReturnType<typeof vi.fn>;
let txPlayerUpdate: ReturnType<typeof vi.fn>;
let txPairing: Record<"findMany" | "deleteMany" | "update" | "create", ReturnType<typeof vi.fn>>;
let txQueryRaw: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1", role: "ARBITER" } },
  } as never);
  mockRoundFindUnique.mockResolvedValue({
    id: "round1",
    tournamentId: "t1",
    roundNumber: 2,
    status: "PAIRED",
    koBracketType: null,
    pairings: existingPairings,
  } as never);
  vi.mocked(db.tournament.findUniqueOrThrow).mockResolvedValue({
    id: "t1",
    type: "SWISS",
    chess960: false,
    chess960Mode: null,
    chess960Sp: null,
    fideMode: "OFF",
    koGamesPerMatch: null,
  } as never);
  // Nobody active in another tournament of the event unless a test says so.
  vi.mocked(loadActiveElsewhere).mockReset().mockResolvedValue(new Map());
  // Pre-read: Alice and Carl are withdrawn.
  mockPlayerFindMany.mockResolvedValue([
    { id: "p1", active: false, name: "Alice" },
    { id: "p2", active: true, name: "Bob" },
    { id: "p3", active: false, name: "Carl" },
  ] as never);
  txQueryRaw = vi.fn(async () => [{ status: "PAIRED" }]);
  // Under the lock: the same picture unless a test changes it.
  txPlayerFindMany = vi.fn(async () => [
    { id: "p1", active: false, name: "Alice" },
    { id: "p3", active: false, name: "Carl" },
  ]);
  txPlayerUpdate = vi.fn(async () => ({}));
  txPairing = {
    findMany: vi.fn(async () => existingPairings),
    deleteMany: vi.fn(),
    update: vi.fn(),
    create: vi.fn(),
  };
  mockTransaction.mockImplementation(async (cb: unknown) =>
    (cb as (tx: unknown) => unknown)({
      $queryRaw: txQueryRaw,
      pairing: txPairing,
      player: { findMany: txPlayerFindMany, update: txPlayerUpdate },
    }),
  );
});

const edit = {
  updates: [{ pairingId: "pairing1", whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 }],
  deletions: [],
  additions: [{ whitePlayerId: "p3", blackPlayerId: null, boardNumber: 2 }],
};

async function callPatch(body: unknown) {
  const { PATCH } = await import("../route");
  return PATCH({ json: () => Promise.resolve(body) } as Request, {
    params: Promise.resolve({ id: "t1", roundNumber: "2" }),
  }) as Promise<{ body: unknown; status: number }>;
}

describe("PATCH pairings — PLAYER_WITHDRAWN", () => {
  test("without the acknowledgement: 409 with the block naming the players, nothing written", async () => {
    const res = await callPatch(edit);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: 'cannotAddWithdrawnPlayers {"names":"Alice, Carl"}',
      code: "PLAYER_WITHDRAWN",
      block: {
        code: "PLAYER_WITHDRAWN",
        reason: 'reason.PLAYER_WITHDRAWN {"names":"Alice, Carl"}',
        consequence: 'consequence.PLAYER_WITHDRAWN {"names":"Alice, Carl"}',
        overridable: true,
        ack: "PLAYER_WITHDRAWN",
        workarounds: [
          { id: "openPlayers", kind: "link", label: "workaround.openPlayers", href: "/tournaments/t1/players" },
        ],
      },
    });
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("acknowledged: backup, round lock, the players re-read and reinstated, audited, the edit written", async () => {
    const res = await callPatch({ ...edit, acknowledge: ["PLAYER_WITHDRAWN"] });
    expect(res.status).toBe(200);
    expect(createAutoBackup).toHaveBeenCalledWith("t1", "PAIRING_EDITED", 2);
    expect(vi.mocked(createAutoBackup).mock.invocationCallOrder[0]).toBeLessThan(
      mockTransaction.mock.invocationCallOrder[0],
    );

    // Re-read under the lock (round lock first).
    expect(txPlayerFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ["p1", "p3"] }, tournamentId: "t1" } }),
    );
    expect(txQueryRaw.mock.invocationCallOrder[0]).toBeLessThan(txPlayerFindMany.mock.invocationCallOrder[0]);

    for (const playerId of ["p1", "p3"]) {
      expect(txPlayerUpdate).toHaveBeenCalledWith({
        where: { id: playerId, tournamentId: "t1" },
        data: { active: true, withdrawnAt: null, withdrawnReason: null },
      });
    }
    const audits = vi.mocked(logAudit).mock.calls.map((c) => c[0] as unknown as Record<string, unknown>);
    const reinstated = audits.filter((a) => a.type === "PLAYER_REINSTATED");
    expect(reinstated).toHaveLength(2);
    expect(reinstated[0]).toMatchObject({
      tournamentId: "t1",
      entity: { type: "player", id: "p1" },
      before: { active: false },
      after: { active: true },
      meta: { name: "Alice" },
    });
    const overridden = audits.filter((a) => a.type === "BLOCK_OVERRIDDEN");
    expect(overridden).toEqual([
      expect.objectContaining({
        tournamentId: "t1",
        entity: { type: "round", id: "2" },
        meta: { block: "PLAYER_WITHDRAWN", action: "editPairings", roundNumber: 2, playerIds: ["p1", "p3"] },
      }),
    ]);
    // The edit itself is written.
    expect(txPairing.update).toHaveBeenCalled();
    expect(txPairing.create).toHaveBeenCalled();
    expect(audits.some((a) => a.type === "PAIRING_EDITED_MANUALLY")).toBe(true);
    // The Tournament row last, after the pairing writes: a round generation
    // in flight sees the reinstatement under that lock or is waited for
    // (FINDING-13).
    expect(tournamentLockOrder(txQueryRaw)).toBeGreaterThan(txPairing.create.mock.invocationCallOrder[0]);
  });

  test("acknowledged: a player another request reinstated meanwhile is not reinstated again", async () => {
    txPlayerFindMany.mockResolvedValue([
      { id: "p1", active: true, name: "Alice" },
      { id: "p3", active: false, name: "Carl" },
    ]);
    const res = await callPatch({ ...edit, acknowledge: ["PLAYER_WITHDRAWN"] });
    expect(res.status).toBe(200);
    expect(txPlayerUpdate).toHaveBeenCalledTimes(1);
    expect(txPlayerUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "p3", tournamentId: "t1" } }));
    const overridden = vi
      .mocked(logAudit)
      .mock.calls.map((c) => c[0] as unknown as Record<string, unknown>)
      .filter((a) => a.type === "BLOCK_OVERRIDDEN");
    expect(overridden[0]).toMatchObject({ meta: { playerIds: ["p3"] } });
  });

  test("no withdrawn player: no re-read, no reinstatement, no override audit", async () => {
    mockPlayerFindMany.mockResolvedValue([
      { id: "p1", active: true, name: "Alice" },
      { id: "p2", active: true, name: "Bob" },
      { id: "p3", active: true, name: "Carl" },
    ] as never);
    const res = await callPatch(edit);
    expect(res.status).toBe(200);
    expect(txPlayerFindMany).not.toHaveBeenCalled();
    expect(txPlayerUpdate).not.toHaveBeenCalled();
    expect(tournamentLockOrder(txQueryRaw)).toBe(-1);
    const types = vi.mocked(logAudit).mock.calls.map((c) => (c[0] as unknown as { type: string }).type);
    expect(types).not.toContain("BLOCK_OVERRIDDEN");
  });
});

describe("PATCH pairings — a withdrawn player who is active in another tournament of the event", () => {
  const carlElsewhere = new Map([
    ["p3", { playerId: "p3", name: "Carl", otherPlayerId: "c-b", tournamentId: "tB", tournamentName: "Open B" }],
  ]);

  test("PLAYER_WITHDRAWN accepted: PLAYER_ACTIVE_ELSEWHERE asks next, naming the other tournament; nothing written", async () => {
    vi.mocked(loadActiveElsewhere).mockResolvedValue(carlElsewhere);
    const res = await callPatch({ ...edit, acknowledge: ["PLAYER_WITHDRAWN"] });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "PLAYER_ACTIVE_ELSEWHERE",
      block: {
        code: "PLAYER_ACTIVE_ELSEWHERE",
        overridable: true,
        workarounds: [{ id: "moveBackInstead", kind: "link", href: "/tournaments/tB/players" }],
      },
    });
    expect(vi.mocked(loadActiveElsewhere).mock.calls[0][2]).toEqual({ playerIds: ["p1", "p3"] });
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(createAutoBackup).not.toHaveBeenCalled();
  });

  test("both accepted: reinstated (re-checked under the round lock), both overrides audited", async () => {
    vi.mocked(loadActiveElsewhere).mockResolvedValue(carlElsewhere);
    const res = await callPatch({ ...edit, acknowledge: ["PLAYER_WITHDRAWN", "PLAYER_ACTIVE_ELSEWHERE"] });
    expect(res.status).toBe(200);
    expect(txPlayerUpdate).toHaveBeenCalledTimes(2);
    // The second judgement runs inside the transaction, on the rows still withdrawn.
    expect(vi.mocked(loadActiveElsewhere).mock.calls[1][2]).toEqual({ playerIds: ["p1", "p3"] });
    const overridden = vi
      .mocked(logAudit)
      .mock.calls.map((c) => c[0] as unknown as Record<string, unknown>)
      .filter((a) => a.type === "BLOCK_OVERRIDDEN");
    expect(overridden.map((a) => (a.meta as { block: string }).block)).toEqual(["PLAYER_WITHDRAWN", "PLAYER_ACTIVE_ELSEWHERE"]);
    expect(overridden[1]).toMatchObject({ meta: { playerIds: ["p3"], tournamentIds: ["tB"] } });
  });

  test("moved meanwhile (only the check under the lock sees it): refused, rolled back", async () => {
    vi.mocked(loadActiveElsewhere).mockResolvedValueOnce(new Map()).mockResolvedValueOnce(carlElsewhere);
    const res = await callPatch({ ...edit, acknowledge: ["PLAYER_WITHDRAWN"] });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "PLAYER_ACTIVE_ELSEWHERE" });
    expect(logAudit).not.toHaveBeenCalled();
  });
});

/** The order of the Tournament-row lock among the transaction's raw statements (-1: none). */
function tournamentLockOrder(queryRaw: ReturnType<typeof vi.fn>): number {
  const i = queryRaw.mock.calls.findIndex((c) =>
    (c[0] as readonly string[]).join("?").includes('FROM "Tournament"'),
  );
  return i < 0 ? -1 : queryRaw.mock.invocationCallOrder[i];
}
