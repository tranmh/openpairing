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
  requireConfigPermission: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    round: { findUnique: vi.fn(), update: vi.fn() },
    tournament: { findUnique: vi.fn() },
    stage: { findUnique: vi.fn() },
    pairing: { findMany: vi.fn(), update: vi.fn() },
    player: { findMany: vi.fn(async () => [{ id: "alice", name: "Alice" }, { id: "bob", name: "Bob" }]) },
    broadcastGame: { updateMany: vi.fn() },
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

vi.mock("@/lib/tournament-status", () => ({
  syncTournamentStatus: vi.fn().mockResolvedValue(undefined),
}));
// The next round's push after a completing write (src/lib/push/next-round.ts).
vi.mock("@/lib/push/next-round", () => ({ fireNextRoundPaired: vi.fn() }));

// Push: snapshot before the swap, the difference sent after the commit.
const PUSH_BEFORE = { tournamentId: "t1", roundNumber: 1, view: null, messages: [] };
vi.mock("@/lib/push/change", () => ({
  snapshotRoundPush: vi.fn(async () => PUSH_BEFORE),
  fireRoundChanged: vi.fn(),
}));

vi.mock("@/lib/fide-mode", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/fide-mode")>();
  return { ...actual, revokeFideMode: vi.fn().mockResolvedValue(undefined) };
});

import { db } from "@/lib/db";
import { requireTournamentAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { revokeFideMode } from "@/lib/fide-mode";
import { fireRoundChanged, snapshotRoundPush } from "@/lib/push/change";

const mockRoundFindUnique = vi.mocked(db.round.findUnique);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockPairingFindMany = vi.mocked(db.pairing.findMany);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);
const mockConfigPermission = vi.mocked(requireConfigPermission);
const mockLogAudit = vi.mocked(logAudit);
const mockCreateAutoBackup = vi.mocked(createAutoBackup);
const mockSyncTournamentStatus = vi.mocked(syncTournamentStatus);
const mockRevokeFideMode = vi.mocked(revokeFideMode);

// Transaction-client spies, re-created per test in beforeEach.
let txPairingUpdate: ReturnType<typeof vi.fn>;
let txRoundUpdate: ReturnType<typeof vi.fn>;
let txPairingFindMany: ReturnType<typeof vi.fn>;
let txBroadcastUpdateMany: ReturnType<typeof vi.fn>;
let txQueryRaw: ReturnType<typeof vi.fn>;

function makeRequest(body: unknown): Request {
  return { json: () => Promise.resolve(body) } as Request;
}

const params = Promise.resolve({ id: "t1", roundNumber: "1" });

type PairingRow = {
  id: string;
  roundId: string;
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
  onlineGame?: { status: string } | null;
};

const P1: PairingRow = {
  id: "p1",
  roundId: "r1",
  boardNumber: 1,
  whitePlayerId: "alice",
  blackPlayerId: "bob",
  result: "NOT_PLAYED",
};
const P2: PairingRow = {
  id: "p2",
  roundId: "r1",
  boardNumber: 2,
  whitePlayerId: "carol",
  blackPlayerId: "dave",
  result: "NOT_PLAYED",
};
const BYE: PairingRow = {
  id: "p3",
  roundId: "r1",
  boardNumber: 3,
  whitePlayerId: "erin",
  blackPlayerId: null,
  result: "BYE",
};

/** Rows currently stored on round r1 — drives both findUnique and findMany. */
let roundPairings: PairingRow[] = [];

function setRound(opts: { status?: string; pairings?: PairingRow[] } = {}) {
  roundPairings = opts.pairings ?? [P1, P2, BYE];
  mockRoundFindUnique.mockResolvedValue({
    id: "r1",
    tournamentId: "t1",
    roundNumber: 1,
    status: opts.status ?? "PAIRED",
    pairings: roundPairings,
  } as never);
}

function setTournament(opts: { type?: string; fideMode?: string } = {}) {
  mockTournamentFindUnique.mockResolvedValue({
    id: "t1",
    type: opts.type ?? "SWISS",
    fideMode: opts.fideMode ?? "NONE",
  } as never);
}

/** Pairings the tx re-reads after the swap (drives the relock decision). */
let postSwapRows: { result: string }[] = [];
function setPostSwapRoundPairings(rows: { result: string }[]) {
  postSwapRows = rows;
}

/**
 * Rows the transaction sees when it re-reads the swap targets under the round
 * lock (`{ id: { in }, roundId }`). Defaults to the pre-transaction rows; a
 * test overrides it to model a write committed while the swap waited.
 */
let inTxTargets: PairingRow[] | null = null;

beforeEach(() => {
  vi.clearAllMocks();

  txPairingUpdate = vi.fn().mockResolvedValue({});
  txRoundUpdate = vi.fn().mockResolvedValue({});
  postSwapRows = [];
  inTxTargets = null;
  txPairingFindMany = vi.fn(async (args: { where: { id?: { in: string[] }; roundId: string } }) => {
    if (args.where.id) {
      const rows = inTxTargets ?? roundPairings;
      return rows.filter(
        (p) => args.where.id!.in.includes(p.id) && p.roundId === args.where.roundId,
      );
    }
    return postSwapRows;
  });
  txBroadcastUpdateMany = vi.fn().mockResolvedValue({ count: 0 });
  // The round row lock answers the status the pre-read saw.
  txQueryRaw = vi.fn(async () => [
    { status: ((await mockRoundFindUnique.getMockImplementation()?.({} as never)) as { status?: string } | null)?.status },
  ]);

  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1", role: "ARBITER" } },
  } as never);
  mockConfigPermission.mockResolvedValue(null);

  setRound();
  setTournament();

  // The route loads its swap targets with `{ id: { in: ids }, roundId }` —
  // emulate the scoping so foreign ids simply do not come back.
  mockPairingFindMany.mockImplementation((async (args: {
    where: { id: { in: string[] }; roundId: string };
  }) =>
    roundPairings.filter(
      (p) => args.where.id.in.includes(p.id) && p.roundId === args.where.roundId,
    )) as never);
  vi.mocked(db.round.update).mockResolvedValue({} as never);

  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      $queryRaw: txQueryRaw,
      pairing: { update: txPairingUpdate, findMany: txPairingFindMany },
      round: { update: txRoundUpdate },
      player: { findMany: vi.mocked(db.player.findMany) },
      broadcastGame: { updateMany: txBroadcastUpdateMany },
      tournament: { update: vi.fn().mockResolvedValue({}) },
      tournamentAuditEvent: { create: vi.fn().mockResolvedValue({}) },
    });
  });
});

async function callPost(body: unknown) {
  const { POST } = await import("../route");
  return POST(makeRequest(body), { params }) as Promise<{
    body: unknown;
    status: number;
  }>;
}

/** Convenience: the data object of the nth pairing.update inside the tx. */
function updateDataFor(pairingId: string) {
  const call = txPairingUpdate.mock.calls.find(
    (c) => (c[0] as { where: { id: string } }).where.id === pairingId,
  );
  return (call?.[0] as { data: Record<string, unknown> } | undefined)?.data;
}

describe("POST swap-colors — happy paths", () => {
  test("PAIRED round, NOT_PLAYED game: seats swap and the result stays NOT_PLAYED", async () => {
    setPostSwapRoundPairings([
      { result: "NOT_PLAYED" },
      { result: "NOT_PLAYED" },
      { result: "BYE" },
    ]);

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(200);
    expect(updateDataFor("p1")).toMatchObject({
      whitePlayerId: "bob",
      blackPlayerId: "alice",
      result: "NOT_PLAYED",
      isManual: true,
    });
  });

  test("IN_PROGRESS round, WHITE_WIN: seats swap AND the result mirrors to BLACK_WIN", async () => {
    setRound({
      status: "IN_PROGRESS",
      pairings: [{ ...P1, result: "WHITE_WIN" }, P2, BYE],
    });
    setPostSwapRoundPairings([
      { result: "BLACK_WIN" },
      { result: "NOT_PLAYED" },
      { result: "BYE" },
    ]);

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(200);
    expect(updateDataFor("p1")).toMatchObject({
      whitePlayerId: "bob",
      blackPlayerId: "alice",
      result: "BLACK_WIN",
      isManual: true,
    });
  });

  test("BLACK_WIN_FORFEIT mirrors to WHITE_WIN_FORFEIT", async () => {
    setRound({
      status: "IN_PROGRESS",
      pairings: [{ ...P1, result: "BLACK_WIN_FORFEIT" }, P2, BYE],
    });
    setPostSwapRoundPairings([{ result: "WHITE_WIN_FORFEIT" }, { result: "NOT_PLAYED" }]);

    await callPost({ pairingIds: ["p1"] });

    expect(updateDataFor("p1")).toMatchObject({ result: "WHITE_WIN_FORFEIT" });
  });

  test("DRAW is left untouched while the seats still swap", async () => {
    setRound({
      status: "IN_PROGRESS",
      pairings: [{ ...P1, result: "DRAW" }, P2, BYE],
    });
    setPostSwapRoundPairings([{ result: "DRAW" }, { result: "NOT_PLAYED" }]);

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(200);
    expect(updateDataFor("p1")).toMatchObject({
      whitePlayerId: "bob",
      blackPlayerId: "alice",
      result: "DRAW",
    });
  });

  test("writes an auto-backup with the PAIRING_EDITED trigger before mutating", async () => {
    setPostSwapRoundPairings([{ result: "NOT_PLAYED" }]);

    await callPost({ pairingIds: ["p1"] });

    expect(mockCreateAutoBackup).toHaveBeenCalledWith("t1", "PAIRING_EDITED", 1);
  });

  test("detaches any linked broadcast game for the swapped pairings", async () => {
    setPostSwapRoundPairings([{ result: "NOT_PLAYED" }]);
    txBroadcastUpdateMany.mockResolvedValue({ count: 1 });

    await callPost({ pairingIds: ["p1"] });

    expect(txBroadcastUpdateMany).toHaveBeenCalledTimes(1);
    const arg = txBroadcastUpdateMany.mock.calls[0][0] as {
      where: { pairingId: { in: string[] } };
      data: Record<string, unknown>;
    };
    expect(arg.where.pairingId.in).toEqual(["p1"]);
    expect(arg.data).toMatchObject({ pairingId: null });
  });

  test("logs a PAIRING_EDITED_MANUALLY audit entry inside the transaction with COLOR_SWAP meta", async () => {
    setRound({
      status: "IN_PROGRESS",
      pairings: [{ ...P1, result: "WHITE_WIN" }, P2, BYE],
    });
    setPostSwapRoundPairings([{ result: "BLACK_WIN" }, { result: "NOT_PLAYED" }]);

    await callPost({ pairingIds: ["p1"] });

    expect(mockLogAudit).toHaveBeenCalledTimes(1);
    const [payload, tx] = mockLogAudit.mock.calls[0] as unknown as [
      {
        type: string;
        tournamentId: string;
        meta: {
          action: string;
          roundNumber: number;
          roundStatusBefore: string;
          relocked: boolean;
          detachedBroadcastGames: number;
          swaps: {
            pairingId: string;
            whiteBefore: string;
            blackBefore: string | null;
            resultBefore: string;
            resultAfter: string;
          }[];
        };
      },
      unknown,
    ];
    expect(payload.type).toBe("PAIRING_EDITED_MANUALLY");
    expect(payload.tournamentId).toBe("t1");
    expect(payload.meta.action).toBe("COLOR_SWAP");
    expect(payload.meta.roundNumber).toBe(1);
    expect(payload.meta.roundStatusBefore).toBe("IN_PROGRESS");
    expect(payload.meta.swaps).toEqual([
      {
        pairingId: "p1",
        whiteBefore: "alice",
        blackBefore: "bob",
        resultBefore: "WHITE_WIN",
        resultAfter: "BLACK_WIN",
      },
    ]);
    // Written with the surrounding transaction client, not the global db.
    expect(tx).toBeDefined();
  });

  test("push: snapshot before the transaction, the changed push after the commit", async () => {
    setPostSwapRoundPairings([{ result: "NOT_PLAYED" }]);

    await callPost({ pairingIds: ["p1"] });

    expect(snapshotRoundPush).toHaveBeenCalledWith("r1");
    expect(vi.mocked(snapshotRoundPush).mock.invocationCallOrder[0]).toBeLessThan(mockTransaction.mock.invocationCallOrder[0]);
    expect(fireRoundChanged).toHaveBeenCalledWith(PUSH_BEFORE, "r1");
    expect(vi.mocked(fireRoundChanged).mock.invocationCallOrder[0]).toBeGreaterThan(mockTransaction.mock.invocationCallOrder[0]);
  });

  test("syncs tournament status after the transaction", async () => {
    setPostSwapRoundPairings([{ result: "NOT_PLAYED" }]);

    await callPost({ pairingIds: ["p1"] });

    expect(mockSyncTournamentStatus).toHaveBeenCalledWith("t1");
  });

  test("returns the refreshed round (pairings included) so the client can resync", async () => {
    setPostSwapRoundPairings([{ result: "NOT_PLAYED" }]);
    // The post-transaction refetch returns the round in GET shape.
    mockRoundFindUnique.mockResolvedValueOnce({
      id: "r1",
      tournamentId: "t1",
      roundNumber: 1,
      status: "PAIRED",
      pairings: [P1, P2, BYE],
    } as never);
    mockRoundFindUnique.mockResolvedValueOnce({
      id: "r1",
      roundNumber: 1,
      status: "PAIRED",
      pairings: [
        {
          id: "p1",
          boardNumber: 1,
          result: "NOT_PLAYED",
          whitePlayer: { id: "bob", name: "Bob" },
          blackPlayer: { id: "alice", name: "Alice" },
        },
      ],
    } as never);

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(200);
    const body = res.body as { roundNumber: number; pairings: unknown[] };
    expect(body.roundNumber).toBe(1);
    expect(Array.isArray(body.pairings)).toBe(true);
  });
});

describe("POST swap-colors — round lock", () => {
  // The swap may relock the round (COMPLETED) from the results it reads, and
  // it updates pairing rows of the round: it takes the round row lock first,
  // like every result writer, so it never holds a pairing row while waiting
  // for the round row (no lock-order inversion with a result PATCH).
  test("locks the round row first in the transaction", async () => {
    setRound({
      status: "IN_PROGRESS",
      pairings: [{ ...P1, result: "WHITE_WIN" }, { ...P2, result: "DRAW" }, BYE],
    });
    setPostSwapRoundPairings([{ result: "BLACK_WIN" }, { result: "DRAW" }, { result: "BYE" }]);

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(200);
    expect(txQueryRaw).toHaveBeenCalledTimes(1);
    const [strings, ...values] = txQueryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    expect(strings.join("?").replace(/\s+/g, " ").trim()).toBe(
      'SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE',
    );
    expect(values).toEqual(["r1"]);
    expect(txQueryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      txPairingUpdate.mock.invocationCallOrder[0],
    );
  });
});

describe("POST swap-colors — values read under the round lock", () => {
  // The swap waits for the round lock while a result writer may commit a
  // result on the very game being swapped. It must mirror what is stored
  // once it holds the lock, not what it read before the transaction.
  test("mirrors the result committed while it waited, not the stale pre-transaction read", async () => {
    // Read before the transaction: game p1 still NOT_PLAYED.
    setRound({ status: "IN_PROGRESS", pairings: [P1, { ...P2, result: "DRAW" }, BYE] });
    // Committed meanwhile: WHITE_WIN on p1.
    inTxTargets = [{ ...P1, result: "WHITE_WIN" }, { ...P2, result: "DRAW" }, BYE];
    setPostSwapRoundPairings([{ result: "BLACK_WIN" }, { result: "DRAW" }, { result: "BYE" }]);

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(200);
    expect(updateDataFor("p1")).toMatchObject({
      whitePlayerId: "bob",
      blackPlayerId: "alice",
      result: "BLACK_WIN",
    });
    const payload = mockLogAudit.mock.calls[0][0] as unknown as {
      meta: { swaps: { resultBefore: string; resultAfter: string }[] };
    };
    expect(payload.meta.swaps[0]).toMatchObject({ resultBefore: "WHITE_WIN", resultAfter: "BLACK_WIN" });
  });

  test("seats come from the rows read under the lock", async () => {
    setRound({ status: "PAIRED", pairings: [P1, P2, BYE] });
    inTxTargets = [{ ...P1, whitePlayerId: "zoe", blackPlayerId: "yan" }, P2, BYE];
    setPostSwapRoundPairings([{ result: "NOT_PLAYED" }]);

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(200);
    expect(updateDataFor("p1")).toMatchObject({ whitePlayerId: "yan", blackPlayerId: "zoe" });
  });

  test("400 swapColorsRoundNotEditable when the round was completed while the swap waited", async () => {
    setRound({ status: "IN_PROGRESS" });
    txQueryRaw.mockResolvedValue([{ status: "COMPLETED" }]);

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "swapColorsRoundNotEditable" });
    expect(txPairingUpdate).not.toHaveBeenCalled();
    expect(txRoundUpdate).not.toHaveBeenCalled();
    expect(mockLogAudit).not.toHaveBeenCalled();
  });

  test("400 pairingNotInRound when a target was removed while the swap waited", async () => {
    setRound({ status: "PAIRED" });
    inTxTargets = [P2, BYE];

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "pairingNotInRound" });
    expect(txPairingUpdate).not.toHaveBeenCalled();
  });
});

describe("POST swap-colors — relock behavior", () => {
  test("relocks the round to COMPLETED when every game is resulted after the swap", async () => {
    setRound({
      status: "IN_PROGRESS",
      pairings: [{ ...P1, result: "WHITE_WIN" }, { ...P2, result: "DRAW" }, BYE],
    });
    setPostSwapRoundPairings([
      { result: "BLACK_WIN" },
      { result: "DRAW" },
      { result: "BYE" },
    ]);

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(200);
    expect(txRoundUpdate).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { status: "COMPLETED" },
    });
    expect(mockSyncTournamentStatus).toHaveBeenCalledWith("t1");
  });

  test("does NOT relock while another game is still NOT_PLAYED", async () => {
    setRound({
      status: "IN_PROGRESS",
      pairings: [{ ...P1, result: "WHITE_WIN" }, P2, BYE],
    });
    setPostSwapRoundPairings([
      { result: "BLACK_WIN" },
      { result: "NOT_PLAYED" },
      { result: "BYE" },
    ]);

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(200);
    expect(txRoundUpdate).not.toHaveBeenCalled();
  });

  test("a PAIRED round with no results at all is not relocked", async () => {
    setPostSwapRoundPairings([
      { result: "NOT_PLAYED" },
      { result: "NOT_PLAYED" },
      { result: "BYE" },
    ]);

    await callPost({ pairingIds: ["p1"] });

    expect(txRoundUpdate).not.toHaveBeenCalled();
  });

  test("records the relock outcome in the audit meta", async () => {
    setRound({
      status: "IN_PROGRESS",
      pairings: [{ ...P1, result: "WHITE_WIN" }, { ...P2, result: "DRAW" }, BYE],
    });
    setPostSwapRoundPairings([
      { result: "BLACK_WIN" },
      { result: "DRAW" },
      { result: "BYE" },
    ]);

    await callPost({ pairingIds: ["p1"] });

    const payload = mockLogAudit.mock.calls[0][0] as unknown as {
      meta: { relocked: boolean };
    };
    expect(payload.meta.relocked).toBe(true);
    // The relock completes the round: the next round of a schedule is announced.
    const { fireNextRoundPaired } = await import("@/lib/push/next-round");
    expect(fireNextRoundPaired).toHaveBeenCalledTimes(1);
    expect(fireNextRoundPaired).toHaveBeenCalledWith("t1", 1);
  });

  test("a swap without relock does not announce the next round", async () => {
    setPostSwapRoundPairings([{ result: "NOT_PLAYED" }, { result: "NOT_PLAYED" }, { result: "BYE" }]);
    await callPost({ pairingIds: ["p1"] });
    const { fireNextRoundPaired } = await import("@/lib/push/next-round");
    expect(fireNextRoundPaired).not.toHaveBeenCalled();
  });
});

describe("POST swap-colors — multiple pairings in one call", () => {
  test("swaps every requested pairing in a single transaction with a single relock", async () => {
    setRound({
      status: "IN_PROGRESS",
      pairings: [
        { ...P1, result: "WHITE_WIN" },
        { ...P2, result: "BLACK_WIN" },
        BYE,
      ],
    });
    setPostSwapRoundPairings([
      { result: "BLACK_WIN" },
      { result: "WHITE_WIN" },
      { result: "BYE" },
    ]);

    const res = await callPost({ pairingIds: ["p1", "p2"] });

    expect(res.status).toBe(200);
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(txPairingUpdate).toHaveBeenCalledTimes(2);
    expect(updateDataFor("p1")).toMatchObject({
      whitePlayerId: "bob",
      blackPlayerId: "alice",
      result: "BLACK_WIN",
    });
    expect(updateDataFor("p2")).toMatchObject({
      whitePlayerId: "dave",
      blackPlayerId: "carol",
      result: "WHITE_WIN",
    });
    // Relock happens once, not once per pairing.
    expect(txRoundUpdate).toHaveBeenCalledTimes(1);
    // Broadcast detach is a single updateMany covering both ids.
    expect(txBroadcastUpdateMany).toHaveBeenCalledTimes(1);
    const arg = txBroadcastUpdateMany.mock.calls[0][0] as {
      where: { pairingId: { in: string[] } };
    };
    expect(arg.where.pairingId.in.sort()).toEqual(["p1", "p2"]);
  });

  test("audit meta lists one swap entry per pairing", async () => {
    setPostSwapRoundPairings([{ result: "NOT_PLAYED" }, { result: "NOT_PLAYED" }]);

    await callPost({ pairingIds: ["p1", "p2"] });

    const payload = mockLogAudit.mock.calls[0][0] as unknown as {
      meta: { swaps: { pairingId: string }[] };
    };
    expect(payload.meta.swaps.map((s) => s.pairingId).sort()).toEqual(["p1", "p2"]);
  });
});

describe("POST swap-colors — guards", () => {
  test("404 when the round does not exist", async () => {
    mockRoundFindUnique.mockResolvedValue(null as never);

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(404);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("404 tournamentNotFound (not a 500) when the tournament was deleted after the round read", async () => {
    mockTournamentFindUnique.mockResolvedValue(null as never);

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(404);
    expect((res.body as { error: string }).error).toBe("tournamentNotFound");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("400 on an invalid round number", async () => {
    const { POST } = await import("../route");
    const res = (await POST(makeRequest({ pairingIds: ["p1"] }), {
      params: Promise.resolve({ id: "t1", roundNumber: "abc" }),
    })) as { body: unknown; status: number };

    expect(res.status).toBe(400);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("400 swapColorsRoundNotEditable on a COMPLETED round", async () => {
    setRound({ status: "COMPLETED" });

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("swapColorsRoundNotEditable");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("400 cannotSwapColorsOnBye when a bye pairing is targeted", async () => {
    const res = await callPost({ pairingIds: ["p3"] });

    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("cannotSwapColorsOnBye");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("400 when one of several ids is a bye — nothing is swapped", async () => {
    const res = await callPost({ pairingIds: ["p1", "p3"] });

    expect(res.status).toBe(400);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("400 when a pairing id does not belong to this round", async () => {
    const res = await callPost({ pairingIds: ["foreign-pairing"] });

    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("pairingNotInRound");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("400 validationFailed when pairingIds is empty", async () => {
    const res = await callPost({ pairingIds: [] });

    expect(res.status).toBe(400);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("400 validationFailed when the body is malformed", async () => {
    const res = await callPost({ pairingIds: "p1" });

    expect(res.status).toBe(400);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test.each(["KNOCKOUT", "KNOCKOUT_TEAM", "SWISS_TEAM", "RR_TEAM"])(
    "400 swapColorsNotSupportedForType for %s",
    async (type) => {
      setTournament({ type });

      const res = await callPost({ pairingIds: ["p1"] });

      expect(res.status).toBe(400);
      expect((res.body as { error: string }).error).toBe(
        "swapColorsNotSupportedForType",
      );
      expect(mockTransaction).not.toHaveBeenCalled();
    },
  );

  // D4 Q5: the round's own system decides (isBracketRound), like the other
  // round actions — a knockout stage appended to a Swiss / WAM / round-robin
  // tournament keeps the tournament's type but is a bracket.
  test.each<[string, string, Record<string, unknown>]>([
    ["SWISS", "an appended knockout stage's winner round", { koBracketType: "WINNER", koRoundIndex: 0 }],
    ["SWISS", "its third-place round", { koBracketType: "THIRD_PLACE", koRoundIndex: 0 }],
    ["SWISS", "a rapid tiebreak sub-round (only an Armageddon's White is the arbiter's choice)", { koTiebreakStage: "RAPID", koRoundIndex: 1 }],
    ["WAM", "the knockout phase of a WAM", { wamPhase: "KNOCKOUT" }],
    ["ROUND_ROBIN", "a round stamped KNOCKOUT", { pairingSystem: "KNOCKOUT" }],
    ["SWISS", "a placement-bracket round", { pairingSystem: "PLACEMENT_BRACKET" }],
  ])("%s tournament, %s: 400 swapColorsNotSupportedForType", async (type, _label, extra) => {
    setTournament({ type });
    mockRoundFindUnique.mockResolvedValue({
      id: "r1", tournamentId: "t1", roundNumber: 1, status: "PAIRED", pairings: [P1, P2, BYE], ...extra,
    } as never);
    const res = await callPost({ pairingIds: ["p1"] });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("swapColorsNotSupportedForType");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("a round of a knockout stage without its own system stamp: the stage's system decides (400)", async () => {
    setTournament({ type: "SWISS" });
    mockRoundFindUnique.mockResolvedValue({
      id: "r1", tournamentId: "t1", roundNumber: 4, status: "PAIRED", pairings: [P1, P2, BYE], stageId: "s1",
    } as never);
    vi.mocked(db.stage.findUnique).mockResolvedValue({ pairingSystem: "KNOCKOUT" } as never);
    const res = await callPost({ pairingIds: ["p1"] });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("swapColorsNotSupportedForType");
  });

  test("a Swiss round of a Swiss → knockout pipeline (stage system SWISS) stays swappable", async () => {
    setTournament({ type: "SWISS" });
    mockRoundFindUnique.mockResolvedValue({
      id: "r1", tournamentId: "t1", roundNumber: 1, status: "PAIRED", pairings: [P1, P2, BYE], stageId: "s0",
    } as never);
    vi.mocked(db.stage.findUnique).mockResolvedValue({ pairingSystem: "SWISS" } as never);
    setPostSwapRoundPairings([{ result: "NOT_PLAYED" }]);
    const res = await callPost({ pairingIds: ["p1"] });
    expect(res.status).toBe(200);
  });

  test.each(["SWISS", "ROUND_ROBIN", "WAM"])(
    "%s is supported",
    async (type) => {
      setTournament({ type });
      setPostSwapRoundPairings([{ result: "NOT_PLAYED" }]);

      const res = await callPost({ pairingIds: ["p1"] });

      expect(res.status).toBe(200);
    },
  );
});

describe("POST swap-colors — permissions", () => {
  test("propagates the tournament-access error (403/401)", async () => {
    mockAuth.mockResolvedValue({
      error: { body: { error: "forbidden" }, status: 403 },
    } as never);

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(403);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("403 for an OPERATIONS-only collaborator (config-permission tier, same as reopen)", async () => {
    mockConfigPermission.mockResolvedValue({
      body: { error: "requiresFullAccess" },
      status: 403,
    } as never);

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(403);
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

describe("POST swap-colors — online play", () => {
  test.each(["ACTIVE", "PAUSED", "FINISHED"])(
    "409 PAIRING_HAS_RESULT for a game played in the browser (%s): nothing is written",
    async (status) => {
      setRound({ pairings: [{ ...P1, onlineGame: { status } }, P2, BYE] });
      const res = await callPost({ pairingIds: ["p1", "p2"] });
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: "PAIRING_HAS_RESULT", error: "pairingHasResult" });
      expect(vi.mocked(db.player.findMany)).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ["alice", "bob"] }, tournamentId: "t1" } }));
      expect(mockTransaction).not.toHaveBeenCalled();
      expect(mockCreateAutoBackup).not.toHaveBeenCalled();
    },
  );

  test("an aborted game does not lock: the seats swap", async () => {
    setRound({ pairings: [{ ...P1, onlineGame: { status: "ABORTED" } }, P2, BYE] });
    const res = await callPost({ pairingIds: ["p1"] });
    expect(res.status).toBe(200);
    expect(updateDataFor("p1")).toMatchObject({ whitePlayerId: "bob", blackPlayerId: "alice" });
  });

  test("a game started while the swap waited for the lock: the block, rolled back", async () => {
    inTxTargets = [{ ...P1, onlineGame: { status: "ACTIVE" } }];
    const res = await callPost({ pairingIds: ["p1"] });
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("PAIRING_HAS_RESULT");
    expect(txPairingUpdate).not.toHaveBeenCalled();
  });

  test("reads the targets with their online game, before and under the lock", async () => {
    await callPost({ pairingIds: ["p1"] });
    expect(mockPairingFindMany).toHaveBeenCalledWith(expect.objectContaining({ include: { onlineGame: { select: { status: true } } } }));
    expect(txPairingFindMany).toHaveBeenCalledWith(expect.objectContaining({ include: { onlineGame: { select: { status: true } } } }));
  });
});

describe("POST swap-colors — FIDE mode hard lock", () => {
  test("409 FIDE_MODE_LOCKED while ACTIVE without break-glass, and nothing is written", async () => {
    setTournament({ fideMode: "ACTIVE" });

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("FIDE_MODE_LOCKED");
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(txPairingUpdate).not.toHaveBeenCalled();
    expect(mockRevokeFideMode).not.toHaveBeenCalled();
  });

  test("breakGlass: true proceeds and revokes FIDE mode inside the same transaction", async () => {
    setTournament({ fideMode: "ACTIVE" });
    setPostSwapRoundPairings([{ result: "NOT_PLAYED" }]);

    const res = await callPost({ pairingIds: ["p1"], breakGlass: true });

    expect(res.status).toBe(200);
    expect(mockRevokeFideMode).toHaveBeenCalledTimes(1);
    expect(mockRevokeFideMode.mock.calls[0][1]).toBe("t1");
    expect(mockRevokeFideMode.mock.calls[0][3]).toBe("MANUAL_PAIRING");
    expect(txPairingUpdate).toHaveBeenCalled();
    // L3 (global lock order): the swapped pairings take the key share of
    // their players, so they are written before the revoke writes the
    // Tournament row; the swap's own audit entry comes after the revoke.
    expect(Math.max(...txPairingUpdate.mock.invocationCallOrder)).toBeLessThan(
      mockRevokeFideMode.mock.invocationCallOrder[0],
    );
    const swapAudit = mockLogAudit.mock.calls.findIndex(
      ([args]) => (args as { type: string }).type === "PAIRING_EDITED_MANUALLY",
    );
    expect(mockRevokeFideMode.mock.invocationCallOrder[0]).toBeLessThan(
      mockLogAudit.mock.invocationCallOrder[swapAudit],
    );
  });

  test("REVOKED / NONE tournaments never revoke again", async () => {
    setTournament({ fideMode: "REVOKED" });
    setPostSwapRoundPairings([{ result: "NOT_PLAYED" }]);

    const res = await callPost({ pairingIds: ["p1"], breakGlass: true });

    expect(res.status).toBe(200);
    expect(mockRevokeFideMode).not.toHaveBeenCalled();
  });
});

describe("POST swap-colors — error handling", () => {
  test("500 on an unexpected failure", async () => {
    mockRoundFindUnique.mockRejectedValue(new Error("db down") as never);

    const res = await callPost({ pairingIds: ["p1"] });

    expect(res.status).toBe(500);
  });
});

describe("POST swap-colors — round deleted while the swap waited (G5)", () => {
  test("the lock finds no round → 404 roundNotFound, nothing written", async () => {
    txQueryRaw.mockResolvedValue([]);

    const res = (await callPost({ pairingIds: ["p1"] })) as { status: number; body: unknown };

    expect(res).toEqual({ status: 404, body: { error: "roundNotFound" } });
    expect(txPairingUpdate).not.toHaveBeenCalled();
  });
});
