/**
 * PATCH /rounds/[n]/pairings — the structural checks run again on the
 * round's pairings as they are under the round lock (G2a).
 *
 * The pre-transaction read is only a friendly early answer: a second manual
 * edit of the same round may commit while this one waits for the lock. The
 * round stays PAIRED, so the status re-check alone passes; without a second
 * look at the pairings both edits pass `duplicatePlayerInRound` and a player
 * ends up on two boards, and a row the other edit deleted makes
 * `pairing.update` throw P2025 (a 500). Under the lock the route re-reads the
 * round's pairings and answers the same 400s on what it finds.
 */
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
  requireTournamentAccess: vi.fn(async () => ({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  })),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${JSON.stringify(params)}` : key,
  ),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn() }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/chess960", () => ({
  stampChess960Positions: vi.fn(async () => undefined),
}));

type Row = { id: string; whitePlayerId: string; blackPlayerId: string | null; result: string; boardNumber: number };
const row = (id: string, board: number, w: string, b: string | null, result = "NOT_PLAYED"): Row => ({
  id,
  boardNumber: board,
  whitePlayerId: w,
  blackPlayerId: b,
  result,
  ...{ roundId: "round-1" },
});

let preRead: Row[];
let underLock: Row[];
const txCalls: string[] = [];

const tx = {
  $queryRaw: vi.fn(async () => {
    txCalls.push("$queryRaw");
    return [{ status: "PAIRED" }];
  }),
  pairing: {
    findMany: vi.fn(async (args: unknown) => {
      txCalls.push(`pairing.findMany ${JSON.stringify(args)}`);
      return underLock.map((r) => ({ ...r }));
    }),
    deleteMany: vi.fn(async () => {
      txCalls.push("pairing.deleteMany");
      return { count: 1 };
    }),
    update: vi.fn(async () => {
      txCalls.push("pairing.update");
      return {};
    }),
    create: vi.fn(async () => {
      txCalls.push("pairing.create");
      return {};
    }),
  },
};

vi.mock("@/lib/db", () => ({
  db: {
    round: {
      findUnique: vi.fn(async () => ({
        id: "round-1",
        roundNumber: 1,
        status: "PAIRED",
        pairings: preRead.map((r) => ({ ...r })),
      })),
    },
    player: {
      findMany: vi.fn(async (args: { where: { id: { in: string[] } } }) =>
        [...new Set(args.where.id.in)].map((id) => ({ id, active: true, name: id })),
      ),
    },
    tournament: {
      findUniqueOrThrow: vi.fn(async () => ({
        id: "t1",
        chess960: false,
        chess960Mode: null,
        chess960Sp: null,
        fideMode: "OFF",
      })),
    },
    $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
  },
}));

import { logAudit } from "@/lib/audit";
import { PATCH } from "../route";

const params = { params: Promise.resolve({ id: "t1", roundNumber: "1" }) };
const patch = (body: unknown) =>
  PATCH({ json: () => Promise.resolve(body) } as Request, params) as unknown as Promise<{
    status: number;
    body: unknown;
  }>;

beforeEach(() => {
  vi.clearAllMocks();
  txCalls.length = 0;
  preRead = [row("g1", 1, "P1", "P4"), row("g2", 2, "P2", "P3")];
  underLock = preRead.map((r) => ({ ...r }));
});

const writes = () => txCalls.filter((c) => /^pairing\.(deleteMany|update|create)/.test(c));

describe("PATCH /pairings — structural checks repeated under the round lock (G2a)", () => {
  test("re-reads the round's pairings right after the lock, before any write", async () => {
    const res = await patch({
      updates: [{ pairingId: "g1", whitePlayerId: "P4", blackPlayerId: "P1", boardNumber: 1 }],
      deletions: [],
      additions: [],
    });

    expect(res.status).toBe(200);
    expect(txCalls.slice(0, 2)).toEqual([
      "$queryRaw",
      'pairing.findMany {"where":{"roundId":"round-1"},"include":{"onlineGame":{"select":{"status":true}}}}',
    ]);
  });

  test("a player another edit seated meanwhile → 400 duplicatePlayerInRound, nothing written", async () => {
    // Pre-read: P5 and P6 are unseated. A concurrent edit seated P5 on a new
    // bye row and committed while this one waited for the lock.
    underLock = [...underLock, row("g3", 3, "P5", null, "BYE")];

    const res = await patch({
      updates: [],
      deletions: [],
      additions: [{ whitePlayerId: "P5", blackPlayerId: "P6", boardNumber: 3 }],
    });

    expect(res).toEqual({ status: 400, body: { error: "duplicatePlayerInRound" } });
    expect(writes()).toEqual([]);
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("a row another edit deleted meanwhile → 400 pairingNotInRound, not a P2025 500", async () => {
    underLock = [row("g1", 1, "P1", "P4")];

    const res = await patch({
      updates: [{ pairingId: "g2", whitePlayerId: "P3", blackPlayerId: "P2", boardNumber: 2 }],
      deletions: [],
      additions: [],
    });

    expect(res).toEqual({ status: 400, body: { error: 'pairingNotInRound {"pairingId":"g2"}' } });
    expect(writes()).toEqual([]);
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("the bye-result reset decides on the result as locked", async () => {
    // Pre-read: g3 is a manual bye row with its placeholder BYE result. Under
    // the lock it already is a game (another edit seated P6 and reset it).
    preRead = [...preRead, row("g3", 3, "P5", null, "BYE")];
    underLock = [...preRead.slice(0, 2), row("g3", 3, "P5", "P6", "NOT_PLAYED")];

    const res = await patch({
      updates: [{ pairingId: "g3", whitePlayerId: "P6", blackPlayerId: "P5", boardNumber: 3 }],
      deletions: [],
      additions: [],
    });

    expect(res.status).toBe(200);
    const data = (tx.pairing.update.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data;
    expect(data).not.toHaveProperty("result");
  });
});

describe("PATCH /pairings — round deleted while the edit waited (G5)", () => {
  test("deletions only: the lock finds no round → 404 roundNotFound, no write, no audit", async () => {
    tx.$queryRaw.mockImplementationOnce(async () => {
      txCalls.push("$queryRaw");
      return [];
    });

    const res = await patch({ updates: [], deletions: ["g1"], additions: [] });

    expect(res).toEqual({ status: 404, body: { error: "roundNotFound" } });
    expect(writes()).toEqual([]);
    expect(logAudit).not.toHaveBeenCalled();
  });
});
