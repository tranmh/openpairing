/**
 * PUT /rounds/[n]/starting-position — writes under a round take the round
 * lock (G3 iv, src/lib/rounds/lock.ts).
 *
 * The per-game, per-round and redraw-all writes ran as separate statements
 * with no transaction: the COMPLETED guard came from the read before them (a
 * round completed meanwhile still got its positions rewritten), and a game
 * deleted meanwhile made `pairing.update` throw P2025 (a 500). They now run
 * in one transaction that takes the round row lock first, repeats the guard
 * on the locked status and re-reads the game under it. The TOURNAMENT-mode
 * write touches only the Tournament row and stays a single statement.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: "u1" } } })),
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => undefined),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));

const calls: string[] = [];
let lockedStatus: string | null = "PAIRED";
let gameUnderLock: boolean = true;
let mode = "GAME";

const rec = (name: string, answer: () => unknown = () => ({})) =>
  vi.fn(async (arg?: unknown) => {
    calls.push(`${name} ${JSON.stringify(arg)}`);
    return answer();
  });

const tx = {
  $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    calls.push(`tx.$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`);
    return lockedStatus ? [{ status: lockedStatus }] : [];
  }),
  pairing: {
    findFirst: rec("tx.pairing.findFirst", () => (gameUnderLock ? { id: "g1", chess960Sp: 7 } : null)),
    findMany: rec("tx.pairing.findMany", () => [{ id: "g1", blackPlayerId: "b" }]),
    update: rec("tx.pairing.update"),
  },
  boardPairing: {
    findFirst: rec("tx.boardPairing.findFirst", () => (gameUnderLock ? { id: "bp1", chess960Sp: 7 } : null)),
    findMany: rec("tx.boardPairing.findMany", () => []),
    update: rec("tx.boardPairing.update"),
  },
  round: { update: rec("tx.round.update") },
};

vi.mock("@/lib/db", () => ({
  db: {
    tournament: {
      findUnique: vi.fn(async () => ({ id: "t1", chess960: true, chess960Mode: mode, chess960Sp: null })),
      update: vi.fn(async (arg: unknown) => {
        calls.push(`db.tournament.update ${JSON.stringify(arg)}`);
        return {};
      }),
    },
    round: {
      findUnique: vi.fn(async () => ({ id: "round-1", roundNumber: 1, status: "PAIRED", chess960Sp: null })),
      update: vi.fn(async (arg: unknown) => {
        calls.push(`db.round.update ${JSON.stringify(arg)}`);
        return {};
      }),
    },
    pairing: {
      findUnique: vi.fn(async () => ({ id: "g1", roundId: "round-1", chess960Sp: 7 })),
      findMany: vi.fn(async () => [{ id: "g1", blackPlayerId: "b" }]),
      update: vi.fn(async (arg: unknown) => {
        calls.push(`db.pairing.update ${JSON.stringify(arg)}`);
        return {};
      }),
    },
    boardPairing: {
      findUnique: vi.fn(async () => ({ id: "bp1", chess960Sp: 7, teamPairing: { roundId: "round-1" } })),
      findMany: vi.fn(async () => []),
      update: vi.fn(async () => ({})),
    },
    $transaction: vi.fn(async (fn: (t: unknown) => unknown) => {
      calls.push("db.$transaction");
      return fn(tx);
    }),
  },
}));

import { PUT } from "../route";

const put = (body: unknown) =>
  PUT(
    { json: () => Promise.resolve(body) } as unknown as Request,
    { params: Promise.resolve({ id: "t1", roundNumber: "1" }) },
  ) as unknown as Promise<{ status: number; body: unknown }>;

const LOCK = 'tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]';
const writes = () => calls.filter((c) => /\.(update) /.test(c));

beforeEach(() => {
  calls.length = 0;
  lockedStatus = "PAIRED";
  gameUnderLock = true;
  mode = "GAME";
});

describe("PUT starting-position — round-scoped writes under the round lock (G3 iv)", () => {
  test("GAME, one game: transaction, round lock first, the game re-read under it, then the write", async () => {
    const res = await put({ pairingId: "g1", sp: 518 });

    expect(res.status).toBe(200);
    expect(calls[0]).toBe("db.$transaction");
    expect(calls[1]).toBe(LOCK);
    expect(calls[2]).toMatch(/^tx\.pairing\.findFirst /);
    expect(calls[3]).toBe('tx.pairing.update {"where":{"id":"g1"},"data":{"chess960Sp":518}}');
  });

  test("ROUND mode: the round row is written under its own lock", async () => {
    mode = "ROUND";
    const res = await put({ sp: 518 });

    expect(res.status).toBe(200);
    expect(calls.slice(0, 3)).toEqual([
      "db.$transaction",
      LOCK,
      'tx.round.update {"where":{"id":"round-1"},"data":{"chess960Sp":518}}',
    ]);
  });

  test("GAME redraw-all: lock first, the games are read and written in the transaction", async () => {
    const res = await put({ redraw: true });

    expect(res.status).toBe(200);
    expect(calls[1]).toBe(LOCK);
    expect(calls.some((c) => c.startsWith("tx.pairing.update"))).toBe(true);
    expect(calls.some((c) => c.startsWith("db.pairing.update"))).toBe(false);
  });

  test("a round completed while the write waited for the lock → 400 chess960RoundCompleted, nothing written", async () => {
    lockedStatus = "COMPLETED";
    const res = await put({ pairingId: "g1", sp: 518 });

    expect(res).toEqual({ status: 400, body: { error: "chess960RoundCompleted" } });
    expect(writes()).toEqual([]);
  });

  test("a game deleted while the write waited → the pre-check's 404, not a P2025 500", async () => {
    gameUnderLock = false;
    const res = await put({ pairingId: "g1", sp: 518 });

    expect(res).toEqual({ status: 404, body: { error: "notFound" } });
    expect(writes()).toEqual([]);
  });

  test("TOURNAMENT mode writes only the tournament row: no transaction, no round lock", async () => {
    mode = "TOURNAMENT";
    const res = await put({ sp: 518 });

    expect(res.status).toBe(200);
    expect(calls).toEqual(['db.tournament.update {"where":{"id":"t1"},"data":{"chess960Sp":518}}']);
  });
});
