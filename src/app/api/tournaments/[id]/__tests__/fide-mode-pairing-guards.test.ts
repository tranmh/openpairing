/// <reference types="vitest/globals" />
// FIDE-mode hard lock on the pairing mutation surfaces: forbidden pairs
// (create) and manual pairing edits / manual byes
// (docs/plans/fide-endorsement.md, Workstream A).
import { describe, test, expect, vi, beforeEach } from "vitest";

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
}));

vi.mock("@/lib/db", () => ({
  db: {
    tournament: {
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      update: vi.fn(),
    },
    forbiddenPair: {
      findMany: vi.fn(),
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    round: {
      findUnique: vi.fn(),
    },
    player: {
      findMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(() => (key: string) => key),
}));

vi.mock("@/lib/backup", () => ({
  createAutoBackup: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ kind: "USER", userId: "u1" })),
}));

vi.mock("@/lib/chess960", () => ({
  stampChess960Positions: vi.fn().mockResolvedValue(undefined),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";

const mockAuth = vi.mocked(requireTournamentAccess);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockTournamentFindUniqueOrThrow = vi.mocked(db.tournament.findUniqueOrThrow);
const mockTournamentUpdate = vi.mocked(db.tournament.update);
const mockForbiddenPairFindMany = vi.mocked(db.forbiddenPair.findMany);
const mockRoundFindUnique = vi.mocked(db.round.findUnique);
const mockPlayerFindMany = vi.mocked(db.player.findMany);
const mockTransaction = vi.mocked(db.$transaction);
const mockLogAudit = vi.mocked(logAudit);
const mockBackup = vi.mocked(createAutoBackup);

const txForbiddenPair = {
  findMany: vi.fn().mockResolvedValue([]),
  deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
  createMany: vi.fn().mockResolvedValue({ count: 0 }),
};
const txPairing = {
  // The round's pairings as re-read under the lock (none in these cases).
  findMany: vi.fn().mockResolvedValue([]),
  deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
  update: vi.fn().mockResolvedValue({}),
  create: vi.fn().mockResolvedValue({}),
};

/** Round lock (status) and the forbidden-pairs player lock. */
const mockTxQueryRaw = vi.fn(async (strings: TemplateStringsArray) =>
  // The forbidden-pairs PUT checks every paired player against the
  // tournament's players it locks: p1..p4 belong to t1.
  strings.join("?").includes('FROM "Player"')
    ? ["p1", "p2", "p3", "p4"].map((id) => ({ id }))
    : [{ status: "PAIRED" }],
);

/** Global lock order: the revoke (Tournament row) after `write`, its audit before `auditType`. */
function expectRevokeAfter(write: { mock: { invocationCallOrder: number[] } }, auditType: string) {
  const revoke = mockTournamentUpdate.mock.calls.findIndex(
    ([args]) => (args as { data: Record<string, unknown> }).data.fideMode === "REVOKED",
  );
  const revokeOrder = mockTournamentUpdate.mock.invocationCallOrder[revoke];
  expect(Math.max(...write.mock.invocationCallOrder)).toBeLessThan(revokeOrder);
  const audits = mockLogAudit.mock.calls.map(([args]) => (args as { type: string }).type);
  expect(audits.indexOf("FIDE_MODE_REVOKED")).toBeLessThan(audits.indexOf(auditType));
}

function makeRequest(body: unknown): Request {
  return {
    json: () => Promise.resolve(body),
    url: "https://test/api/tournaments/t1",
  } as Request;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1", role: "ARBITER" } },
  } as never);
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      $queryRaw: mockTxQueryRaw,
      tournament: { update: mockTournamentUpdate },
      forbiddenPair: txForbiddenPair,
      pairing: txPairing,
    });
  });
  mockTournamentUpdate.mockResolvedValue({ id: "t1" } as never);
  mockForbiddenPairFindMany.mockResolvedValue([] as never);
});

function expectRevoked() {
  const revokeCall = mockTournamentUpdate.mock.calls.find(
    ([args]) =>
      (args as { data: Record<string, unknown> }).data.fideMode === "REVOKED",
  );
  expect(revokeCall).toBeDefined();
  expect(
    mockLogAudit.mock.calls.some(
      ([args]) => (args as { type: string }).type === "FIDE_MODE_REVOKED",
    ),
  ).toBe(true);
}

describe("PUT /api/tournaments/[id]/forbidden-pairs — FIDE mode lock", () => {
  const params = Promise.resolve({ id: "t1" });

  async function callPut(body: unknown) {
    const { PUT } = await import("../forbidden-pairs/route");
    return PUT(makeRequest(body), { params }) as Promise<{
      body: { error?: string; code?: string };
      status: number;
    }>;
  }

  test("blocks adding a pair while ACTIVE with 409 + FIDE_MODE_LOCKED", async () => {
    mockTournamentFindUnique.mockResolvedValue({ fideMode: "ACTIVE" } as never);

    const res = await callPut({ pairs: [{ player1Id: "p1", player2Id: "p2" }] });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "fideModeActionBlocked",
      code: "FIDE_MODE_LOCKED",
    });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("breakGlass: true revokes FIDE mode inside the transaction and saves the pair", async () => {
    mockTournamentFindUnique.mockResolvedValue({ fideMode: "ACTIVE" } as never);

    const res = await callPut({
      pairs: [{ player1Id: "p1", player2Id: "p2" }],
      breakGlass: true,
    });

    expect(res.status).toBe(200);
    expect(txForbiddenPair.createMany).toHaveBeenCalled();
    expectRevoked();
    // Lock order: every player in one statement first (the new pairs take
    // their key share), the pair rows, the Tournament row (revoke) last.
    expect(mockTxQueryRaw.mock.invocationCallOrder[0]).toBeLessThan(txForbiddenPair.deleteMany.mock.invocationCallOrder[0]);
    expect(String(mockTxQueryRaw.mock.calls[0][0].join("?"))).toContain('FROM "Player" WHERE "tournamentId" = ? FOR NO KEY UPDATE');
    expectRevokeAfter(txForbiddenPair.createMany, "FORBIDDEN_PAIR_ADDED");
  });

  test("pure deletion while ACTIVE passes without break-glass (more FIDE-conformant)", async () => {
    mockTournamentFindUnique.mockResolvedValue({ fideMode: "ACTIVE" } as never);
    // Two pairs exist; the request keeps only one of them (order-insensitive).
    mockForbiddenPairFindMany.mockResolvedValue([
      { player1Id: "p1", player2Id: "p2" },
      { player1Id: "p3", player2Id: "p4" },
    ] as never);

    const res = await callPut({ pairs: [{ player1Id: "p2", player2Id: "p1" }] });

    expect(res.status).toBe(200);
    expect(mockTournamentUpdate).not.toHaveBeenCalled();
    expect(
      mockLogAudit.mock.calls.some(
        ([args]) => (args as { type: string }).type === "FIDE_MODE_REVOKED",
      ),
    ).toBe(false);
  });

  test("does not gate when fideMode is NONE", async () => {
    mockTournamentFindUnique.mockResolvedValue({ fideMode: "NONE" } as never);

    const res = await callPut({ pairs: [{ player1Id: "p1", player2Id: "p2" }] });

    expect(res.status).toBe(200);
    expect(mockTournamentUpdate).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/tournaments/[id]/rounds/[n]/pairings — FIDE mode lock", () => {
  const params = Promise.resolve({ id: "t1", roundNumber: "1" });

  const manualByeBody = {
    updates: [],
    deletions: [],
    additions: [{ whitePlayerId: "p1", blackPlayerId: null, boardNumber: 1 }],
  };

  function mockRound() {
    mockRoundFindUnique.mockResolvedValue({
      id: "r1",
      status: "PAIRED",
      roundNumber: 1,
      pairings: [],
    } as never);
    mockPlayerFindMany.mockResolvedValue([
      { id: "p1", active: true, name: "Player One" },
    ] as never);
  }

  async function callPatch(body: unknown) {
    const { PATCH } = await import("../rounds/[roundNumber]/pairings/route");
    return PATCH(makeRequest(body), { params }) as Promise<{
      body: { error?: string; code?: string };
      status: number;
    }>;
  }

  test("blocks a manual bye while ACTIVE with 409 + FIDE_MODE_LOCKED, before any backup/write", async () => {
    mockRound();
    mockTournamentFindUniqueOrThrow.mockResolvedValue({
      id: "t1",
      chess960: false,
      chess960Mode: "ROUND",
      chess960Sp: null,
      fideMode: "ACTIVE",
    } as never);

    const res = await callPatch(manualByeBody);

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "fideModeActionBlocked",
      code: "FIDE_MODE_LOCKED",
    });
    expect(mockBackup).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("breakGlass: true revokes FIDE mode inside the transaction and applies the edit", async () => {
    mockRound();
    mockTournamentFindUniqueOrThrow.mockResolvedValue({
      id: "t1",
      chess960: false,
      chess960Mode: "ROUND",
      chess960Sp: null,
      fideMode: "ACTIVE",
    } as never);

    const res = await callPatch({ ...manualByeBody, breakGlass: true });

    expect(res.status).toBe(200);
    expect(txPairing.create).toHaveBeenCalled();
    expectRevoked();
    // L3: the pairing writes (key share on their players) before the revoke
    // (Tournament row); the revoke's audit entry still precedes the edit's.
    expectRevokeAfter(txPairing.create, "PAIRING_EDITED_MANUALLY");
    expect(
      mockLogAudit.mock.calls.some(
        ([args]) =>
          (args as { type: string }).type === "PAIRING_EDITED_MANUALLY",
      ),
    ).toBe(true);
  });

  test("does not gate manual edits when fideMode is NONE", async () => {
    mockRound();
    mockTournamentFindUniqueOrThrow.mockResolvedValue({
      id: "t1",
      chess960: false,
      chess960Mode: "ROUND",
      chess960Sp: null,
      fideMode: "NONE",
    } as never);

    const res = await callPatch(manualByeBody);

    expect(res.status).toBe(200);
    expect(mockTournamentUpdate).not.toHaveBeenCalled();
  });
});
