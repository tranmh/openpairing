/**
 * Final review, finding 5: a round made by hand stays extendable once a
 * result is in. PATCH /rounds/[n]/pairings accepts an edit of an IN_PROGRESS
 * round that leaves every game with an entered result as it is; deleting or
 * re-pairing such a game is the explained class-ii PAIRING_HAS_RESULT block.
 * Decided again on the rows as they are under the round lock.
 *
 * A small in-memory store stands in for Prisma, so the assertions read what
 * the round looks like afterwards.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => (key: string) => `${ns ?? ""}.${key}`),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn(async () => null) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => undefined),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/chess960", () => ({ stampChess960Positions: vi.fn(async () => undefined) }));
vi.mock("@/lib/tournament-status", () => ({ syncTournamentStatus: vi.fn(async () => null) }));
// The next round's push after a completing write (src/lib/push/next-round.ts).
vi.mock("@/lib/push/next-round", () => ({ fireNextRoundPaired: vi.fn() }));

type Row = {
  id: string;
  roundId: string;
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
  isManual: boolean;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
};

const store = {
  round: {} as Record<string, unknown>,
  rows: [] as Row[],
  /** The rows a concurrent writer committed before the edit's round lock was granted (null: unchanged). */
  lockedRows: null as Row[] | null,
  lockedStatus: "IN_PROGRESS" as string | null,
  tournament: {} as Record<string, unknown>,
};
let created = 0;

const pairingUpdate = vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
  const r = store.rows.find((x) => x.id === where.id)!;
  Object.assign(r, data);
  return r;
});
const pairingCreate = vi.fn(async ({ data }: { data: Omit<Row, "id"> }) => {
  const r = { id: `c${++created}`, ...data } as Row;
  r.koBracketSlot ??= null;
  r.koMatchNumber ??= null;
  store.rows.push(r);
  return r;
});
const pairingDeleteMany = vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => {
  store.rows = store.rows.filter((r) => !where.id.in.includes(r.id));
});
const roundUpdate = vi.fn(async ({ data }: { data: { status: string } }) => {
  store.round.status = data.status;
  return store.round;
});

function tx() {
  return {
    $queryRaw: vi.fn(async () => {
      if (store.lockedRows) {
        store.rows = store.lockedRows;
        store.lockedRows = null;
      }
      return store.lockedStatus === null ? [] : [{ status: store.lockedStatus }];
    }),
    pairing: {
      findMany: vi.fn(async () => store.rows.map((r) => ({ ...r }))),
      update: pairingUpdate,
      create: pairingCreate,
      deleteMany: pairingDeleteMany,
    },
    broadcastGame: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    player: { findMany: vi.fn(async () => []), update: vi.fn() },
    round: { update: roundUpdate },
    stage: { findUnique: vi.fn(async () => null) },
  };
}

vi.mock("@/lib/db", () => ({
  db: {
    round: {
      findUnique: vi.fn(async () => ({ ...store.round, pairings: store.rows.map((r) => ({ ...r })) })),
    },
    tournament: { findUniqueOrThrow: vi.fn(async () => ({ ...store.tournament })) },
    player: {
      findMany: vi.fn(async (args: { where: { id: { in: string[] } } }) =>
        [...new Set(args.where.id.in)].map((id) => ({ id, active: true, name: id })),
      ),
    },
    stage: { findUnique: vi.fn(async () => null) },
    $transaction: vi.fn(async (cb: (t: unknown) => unknown) => cb(tx())),
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { createAutoBackup } from "@/lib/backup";
import { stampChess960Positions } from "@/lib/chess960";
import { syncTournamentStatus } from "@/lib/tournament-status";

const row = (id: string, board: number, white: string, black: string | null, result: string, extra: Partial<Row> = {}): Row => ({
  id,
  roundId: "r2",
  boardNumber: board,
  whitePlayerId: white,
  blackPlayerId: black,
  result,
  isManual: true,
  koBracketSlot: null,
  koMatchNumber: null,
  ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  created = 0;
  vi.mocked(requireTournamentAccess).mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  store.round = {
    id: "r2",
    roundNumber: 2,
    status: "IN_PROGRESS",
    pairingSystem: "SWISS",
    koBracketType: null,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    koRoundIndex: null,
    stageId: null,
  };
  // A round made by hand: one game played, one not yet, two players still on their bye rows.
  store.rows = [
    row("g1", 1, "p1", "p2", "WHITE_WIN"),
    row("g2", 2, "p3", "p4", "NOT_PLAYED"),
    row("b5", 3, "p5", null, "BYE"),
    row("b6", 4, "p6", null, "BYE"),
  ];
  store.lockedRows = null;
  store.lockedStatus = "IN_PROGRESS";
  store.tournament = {
    id: "t1",
    type: "SWISS",
    chess960: false,
    chess960Mode: null,
    chess960Sp: null,
    fideMode: "OFF",
    koGamesPerMatch: 1,
  };
});

type Res = { status: number; body: Record<string, unknown> };
async function patch(body: unknown): Promise<Res> {
  const { PATCH } = await import("../route");
  return (await PATCH({ json: async () => body, url: "http://x/api/tournaments/t1/rounds/2/pairings" } as unknown as Request, {
    params: Promise.resolve({ id: "t1", roundNumber: "2" }),
  })) as unknown as Res;
}

const players = () => store.rows.map((r) => [r.whitePlayerId, r.blackPlayerId, r.result]);

describe("PATCH pairings — an IN_PROGRESS round", () => {
  test("two players on bye rows are paired against each other; the game with a result stays", async () => {
    const res = await patch({
      updates: [{ pairingId: "b5", whitePlayerId: "p5", blackPlayerId: "p6", boardNumber: 3 }],
      deletions: ["b6"],
      additions: [],
    });
    expect(res.status).toBe(200);
    expect(players()).toEqual([
      ["p1", "p2", "WHITE_WIN"],
      ["p3", "p4", "NOT_PLAYED"],
      ["p5", "p6", "NOT_PLAYED"],
    ]);
    expect(createAutoBackup).toHaveBeenCalledWith("t1", "PAIRING_EDITED", 2);
    expect(stampChess960Positions).toHaveBeenCalled();
    expect(store.round.status).toBe("IN_PROGRESS");
  });

  test("a late player gets a new game; the game without a result may be re-paired", async () => {
    const res = await patch({
      updates: [{ pairingId: "g2", whitePlayerId: "p4", blackPlayerId: "p3", boardNumber: 2 }],
      deletions: [],
      additions: [{ whitePlayerId: "p7", blackPlayerId: "p8", boardNumber: 5 }],
    });
    expect(res.status).toBe(200);
    expect(players()).toContainEqual(["p4", "p3", "NOT_PLAYED"]);
    expect(players()).toContainEqual(["p7", "p8", "NOT_PLAYED"]);
    expect(players()).toContainEqual(["p1", "p2", "WHITE_WIN"]);
  });

  test("a board-only move of the game with a result is no change of the game", async () => {
    const res = await patch({
      updates: [
        { pairingId: "g2", whitePlayerId: "p3", blackPlayerId: "p4", boardNumber: 1 },
        { pairingId: "g1", whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 2 },
      ],
      deletions: [],
      additions: [],
    });
    expect(res.status).toBe(200);
    expect(store.rows.find((r) => r.id === "g1")).toMatchObject({ boardNumber: 2, result: "WHITE_WIN" });
  });

  test("deleting the game with a result: the explained PAIRING_HAS_RESULT block, nothing written", async () => {
    const res = await patch({ updates: [], deletions: ["g1"], additions: [] });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("PAIRING_HAS_RESULT");
    const block = res.body.block as { overridable: boolean; workarounds: { id: string; params?: unknown }[] };
    expect(block.overridable).toBe(false);
    expect(block.workarounds).toEqual([expect.objectContaining({ id: "enterResults", params: { roundNumber: 2 } })]);
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(pairingDeleteMany).not.toHaveBeenCalled();
  });

  test("re-pairing or swapping the colours of the game with a result: the same block", async () => {
    for (const upd of [
      { pairingId: "g1", whitePlayerId: "p2", blackPlayerId: "p1", boardNumber: 1 },
      { pairingId: "g1", whitePlayerId: "p1", blackPlayerId: "p5", boardNumber: 1 },
    ]) {
      const res = await patch({ updates: [upd], deletions: upd.blackPlayerId === "p5" ? ["b5"] : [], additions: [] });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("PAIRING_HAS_RESULT");
    }
    expect(pairingUpdate).not.toHaveBeenCalled();
  });

  test("a result entered on the edited game while the edit waited for the lock: the block, rolled back", async () => {
    store.lockedRows = store.rows.map((r) => (r.id === "g2" ? { ...r, result: "DRAW" } : { ...r }));
    const res = await patch({
      updates: [{ pairingId: "g2", whitePlayerId: "p3", blackPlayerId: "p5", boardNumber: 2 }],
      deletions: ["b5"],
      additions: [],
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("PAIRING_HAS_RESULT");
    expect(pairingUpdate).not.toHaveBeenCalled();
    expect(pairingDeleteMany).not.toHaveBeenCalled();
  });

  test("the edit leaves every game decided: the round completes and the tournament status follows", async () => {
    const res = await patch({
      updates: [],
      deletions: ["g2"],
      additions: [
        { whitePlayerId: "p3", blackPlayerId: null, boardNumber: 5 },
        { whitePlayerId: "p4", blackPlayerId: null, boardNumber: 6 },
      ],
    });
    expect(res.status).toBe(200);
    expect(store.round.status).toBe("COMPLETED");
    expect(syncTournamentStatus).toHaveBeenCalledWith("t1");
    // The next round of a schedule is announced.
    const { fireNextRoundPaired } = await import("@/lib/push/next-round");
    expect(fireNextRoundPaired).toHaveBeenCalledTimes(1);
    expect(fireNextRoundPaired).toHaveBeenCalledWith("t1", 2);
  });

  test("an edit that leaves a game open does not announce the next round", async () => {
    const res = await patch({ updates: [], deletions: [], additions: [{ whitePlayerId: "p7", blackPlayerId: null, boardNumber: 5 }] });
    expect(res.status).toBe(200);
    expect(store.round.status).not.toBe("COMPLETED");
    const { fireNextRoundPaired } = await import("@/lib/push/next-round");
    expect(fireNextRoundPaired).not.toHaveBeenCalled();
  });

  test("a COMPLETED round stays refused (reopen first)", async () => {
    store.round.status = "COMPLETED";
    const res = await patch({ updates: [], deletions: [], additions: [{ whitePlayerId: "p7", blackPlayerId: null, boardNumber: 5 }] });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("tournamentApi.editPairingsOnlyWhenPaired");
    expect((res.body as { code?: string }).code).toBe("ROUND_NOT_PAIRED");
  });

  test("a round completed while the edit waited for the lock: refused, nothing written", async () => {
    store.lockedStatus = "COMPLETED";
    const res = await patch({ updates: [], deletions: [], additions: [{ whitePlayerId: "p7", blackPlayerId: null, boardNumber: 5 }] });
    expect(res.status).toBe(409);
    expect((res.body as { code?: string }).code).toBe("ROUND_NOT_PAIRED");
    expect(pairingCreate).not.toHaveBeenCalled();
  });
});

describe("PATCH pairings — an IN_PROGRESS knockout round", () => {
  beforeEach(() => {
    store.round = { ...store.round, pairingSystem: "KNOCKOUT", koBracketType: "WINNER", koRoundIndex: 1 };
    store.rows = [
      row("k1", 1, "p1", "p2", "WHITE_WIN", { koBracketSlot: 1, koMatchNumber: 1 }),
      row("k2", 2, "p3", "p4", "NOT_PLAYED", { koBracketSlot: 2, koMatchNumber: 1 }),
    ];
    store.tournament = { ...store.tournament, type: "KNOCKOUT" };
  });

  test("a new match takes a bracket slot; the decided match keeps its own", async () => {
    const res = await patch({ updates: [], deletions: [], additions: [{ whitePlayerId: "p5", blackPlayerId: "p6", boardNumber: 3 }] });
    expect(res.status).toBe(200);
    expect(store.rows.find((r) => r.id === "k1")).toMatchObject({ koBracketSlot: 1, result: "WHITE_WIN" });
    expect(store.rows.find((r) => r.whitePlayerId === "p5")).toMatchObject({ koBracketSlot: 3, koMatchNumber: 1 });
  });

  test("the slot validation still applies (a player in two matches)", async () => {
    const res = await patch({ updates: [], deletions: [], additions: [{ whitePlayerId: "p1", blackPlayerId: "p5", boardNumber: 3 }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("tournamentApi.koPlayerInTwoMatches");
  });
});
