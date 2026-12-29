/// <reference types="vitest/globals" />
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
}));

vi.mock("@/lib/db", () => ({
  db: {
    round: {
      findUnique: vi.fn(),
    },
    player: {
      findMany: vi.fn(),
    },
    pairing: {
      deleteMany: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
    },
    tournament: {
      findUniqueOrThrow: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/backup", () => ({
  createAutoBackup: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

vi.mock("@/lib/chess960", () => ({
  stampChess960Positions: vi.fn().mockResolvedValue(undefined),
}));

// Push: snapshot before the edit, the difference sent after the commit.
const PUSH_BEFORE = { tournamentId: "tournamentA", roundNumber: 1, view: null, messages: [] };
vi.mock("@/lib/push/change", () => ({
  snapshotRoundPush: vi.fn(async () => PUSH_BEFORE),
  fireRoundChanged: vi.fn(),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { stampChess960Positions } from "@/lib/chess960";
import { fireRoundChanged, snapshotRoundPush } from "@/lib/push/change";

const mockRoundFindUnique = vi.mocked(db.round.findUnique);
const mockPlayerFindMany = vi.mocked(db.player.findMany);
const mockTournamentFindUniqueOrThrow = vi.mocked(db.tournament.findUniqueOrThrow);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);

function makeRequest(body: unknown): Request {
  return {
    json: () => Promise.resolve(body),
  } as Request;
}

const params = Promise.resolve({ id: "tournamentA", roundNumber: "1" });

const existingPairings = [
  { id: "pairing1", whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1, roundId: "round1" },
];

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1", role: "ARBITER" } },
  } as never);
  mockRoundFindUnique.mockResolvedValue({
    id: "round1",
    tournamentId: "tournamentA",
    roundNumber: 1,
    status: "PAIRED",
    pairings: existingPairings,
  } as never);
  mockTournamentFindUniqueOrThrow.mockResolvedValue({
    id: "tournamentA",
    chess960: false,
    chess960Mode: null,
    chess960Sp: null,
  } as never);
  txQueryRaw = vi.fn(async (..._args: unknown[]) => [{ status: "PAIRED" }] as unknown[]);
  txPairing = {
    // The round's pairings as re-read under the lock: unchanged since the pre-read.
    findMany: vi.fn(async () => existingPairings),
    deleteMany: vi.fn(),
    update: vi.fn(),
    create: vi.fn(),
  };
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      $queryRaw: txQueryRaw,
      pairing: txPairing,
      player: { findMany: mockPlayerFindMany },
    });
  });
});

let txQueryRaw: ReturnType<typeof vi.fn>;
let txPairing: Record<"findMany" | "deleteMany" | "update" | "create", ReturnType<typeof vi.fn>>;

describe("PATCH /api/tournaments/[id]/rounds/[roundNumber]/pairings — foreign player rejection", () => {
  async function callPatch(body: unknown) {
    const { PATCH } = await import("../route");
    return PATCH(makeRequest(body), { params }) as Promise<{
      body: unknown;
      status: number;
    }>;
  }

  test("rejects an update whose whitePlayerId belongs to another tournament", async () => {
    // p1 legitimately belongs to tournamentA; "foreign-player" is absent from
    // the tournament-scoped findMany result because it belongs to tournament B.
    mockPlayerFindMany.mockResolvedValue([
      { id: "p1", active: true, name: "Alice" },
    ] as never);

    const res = await callPatch({
      updates: [
        { pairingId: "pairing1", whitePlayerId: "foreign-player", blackPlayerId: "p2", boardNumber: 1 },
      ],
      deletions: [],
      additions: [],
    });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "playersNotInTournament" });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("rejects an addition whose blackPlayerId belongs to another tournament", async () => {
    mockPlayerFindMany.mockResolvedValue([
      { id: "p3", active: true, name: "Carl" },
    ] as never);

    const res = await callPatch({
      updates: [],
      deletions: [],
      additions: [
        { whitePlayerId: "p3", blackPlayerId: "foreign-player-2", boardNumber: 2 },
      ],
    });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "playersNotInTournament" });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("still refuses withdrawn (inactive) players from this tournament — the PLAYER_WITHDRAWN block", async () => {
    mockPlayerFindMany.mockResolvedValue([
      { id: "p1", active: false, name: "Alice" },
      { id: "p2", active: true, name: "Bob" },
    ] as never);

    const res = await callPatch({
      updates: [
        { pairingId: "pairing1", whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 },
      ],
      deletions: [],
      additions: [],
    });

    // Explained and acknowledgeable (withdrawn-players.test.ts): 409, not 400.
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "cannotAddWithdrawnPlayers",
      code: "PLAYER_WITHDRAWN",
      block: { code: "PLAYER_WITHDRAWN", overridable: true, ack: "PLAYER_WITHDRAWN" },
    });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("allows an update when all mutated players belong to this tournament and are active", async () => {
    mockPlayerFindMany.mockResolvedValue([
      { id: "p1", active: true, name: "Alice" },
      { id: "p2", active: true, name: "Bob" },
    ] as never);

    const res = await callPatch({
      updates: [
        { pairingId: "pairing1", whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 },
      ],
      deletions: [],
      additions: [],
    });

    expect(res.status).toBe(200);
    expect(mockTransaction).toHaveBeenCalled();
  });
});

describe("PATCH pairings — round lock first (global lock order)", () => {
  // The edit writes pairing rows and then stamps Chess960 positions, whose
  // ROUND mode updates the round row. A result PATCH locks the round row
  // first and then writes a pairing row: pairing-then-round here against
  // round-then-pairing there is a deadlock (Postgres aborts one: a 500). The
  // edit now takes the round lock before any pairing row
  // (src/lib/rounds/lock.ts).
  async function callPatch(body: unknown) {
    const { PATCH } = await import("../route");
    return PATCH(makeRequest(body), { params }) as Promise<{ body: unknown; status: number }>;
  }
  const body = {
    updates: [{ pairingId: "pairing1", whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 }],
    deletions: [],
    additions: [{ whitePlayerId: "p3", blackPlayerId: null, boardNumber: 2 }],
  };
  beforeEach(() => {
    mockPlayerFindMany.mockResolvedValue([
      { id: "p1", active: true, name: "Alice" },
      { id: "p2", active: true, name: "Bob" },
      { id: "p3", active: true, name: "Carl" },
    ] as never);
  });

  test("locks the round row before any pairing write and before the Chess960 stamp", async () => {
    const res = await callPatch(body);

    expect(res.status).toBe(200);
    expect(txQueryRaw).toHaveBeenCalledTimes(1);
    const [strings, ...values] = txQueryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    expect(strings.join("?").replace(/\s+/g, " ").trim()).toBe(
      'SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE',
    );
    expect(values).toEqual(["round1"]);
    const lock = txQueryRaw.mock.invocationCallOrder[0];
    expect(lock).toBeLessThan(txPairing.update.mock.invocationCallOrder[0]);
    expect(lock).toBeLessThan(txPairing.create.mock.invocationCallOrder[0]);
    expect(lock).toBeLessThan(vi.mocked(stampChess960Positions).mock.invocationCallOrder[0]);
  });

  test("409 PAIRING_HAS_RESULT when a result was entered on the edited game while the edit waited", async () => {
    txQueryRaw.mockResolvedValue([{ status: "IN_PROGRESS" }]);
    txPairing.findMany.mockResolvedValue([{ ...existingPairings[0], result: "WHITE_WIN" }]);

    const res = await callPatch({
      ...body,
      updates: [{ pairingId: "pairing1", whitePlayerId: "p2", blackPlayerId: "p1", boardNumber: 1 }],
    });

    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("PAIRING_HAS_RESULT");
    expect(txPairing.update).not.toHaveBeenCalled();
    expect(txPairing.create).not.toHaveBeenCalled();
    expect(stampChess960Positions).not.toHaveBeenCalled();
    // Rolled back: no push.
    expect(fireRoundChanged).not.toHaveBeenCalled();
  });

  test("push: snapshot before the transaction, the changed push after the commit", async () => {
    const res = await callPatch(body);
    expect(res.status).toBe(200);
    expect(snapshotRoundPush).toHaveBeenCalledWith("round1");
    expect(vi.mocked(snapshotRoundPush).mock.invocationCallOrder[0]).toBeLessThan(mockTransaction.mock.invocationCallOrder[0]);
    expect(fireRoundChanged).toHaveBeenCalledWith(PUSH_BEFORE, "round1");
    expect(vi.mocked(fireRoundChanged).mock.invocationCallOrder[0]).toBeGreaterThan(mockTransaction.mock.invocationCallOrder[0]);
  });
});
