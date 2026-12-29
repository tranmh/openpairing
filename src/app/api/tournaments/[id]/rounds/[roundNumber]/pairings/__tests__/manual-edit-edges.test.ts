/**
 * Manual pairing-edit edges of PATCH /rounds/[roundNumber]/pairings beyond
 * the existing foreign-player suite: the PAIRED-only lock, deletion/update
 * scope validation, the duplicate-player check (including UNCHANGED rows),
 * bye additions, Zod shape, and the in-transaction audit.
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
  requireTournamentAccess: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn() }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/chess960", () => ({
  stampChess960Positions: vi.fn(async () => undefined),
}));

const roundFindUnique = vi.fn();
const tournamentFindUniqueOrThrow = vi.fn();
const playerFindMany = vi.fn();
const transaction = vi.fn();
const txPairingDeleteMany = vi.fn();
const txPairingUpdate = vi.fn();
const txPairingCreate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    round: { findUnique: (...a: unknown[]) => roundFindUnique(...a) },
    tournament: {
      findUniqueOrThrow: (...a: unknown[]) => tournamentFindUniqueOrThrow(...a),
    },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";

const mockAuth = vi.mocked(requireTournamentAccess);
const mockAudit = vi.mocked(logAudit);
const mockBackup = vi.mocked(createAutoBackup);

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  roundFindUnique.mockImplementation(async (args: unknown) => {
    const hasInclude = (args as { include?: unknown }).include;
    const base = {
      id: "round-1",
      roundNumber: 1,
      status: "PAIRED",
      pairings: [
        { id: "pr1", whitePlayerId: "p1", blackPlayerId: "p2", result: "NOT_PLAYED" },
        { id: "pr2", whitePlayerId: "p3", blackPlayerId: "p4", result: "NOT_PLAYED" },
      ],
    };
    return hasInclude ? base : base;
  });
  tournamentFindUniqueOrThrow.mockResolvedValue({
    id: "t1",
    chess960: false,
    chess960Mode: null,
    chess960Sp: null,
    pointsForBye: 1,
  });
  playerFindMany.mockImplementation(async (args: unknown) => {
    const ids = ((args as { where: { id: { in: string[] } } }).where.id.in ?? []) as string[];
    // Every referenced player exists in-tournament and is active by default.
    return [...new Set(ids)].map((id) => ({ id, active: true, name: id }));
  });
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb({
      $queryRaw: async () => [{ status: "PAIRED" }],
      pairing: {
        // The round's pairings as re-read under the lock: unchanged since the
        // pre-read in these cases.
        findMany: async () =>
          ((await roundFindUnique.getMockImplementation()?.({ include: { pairings: true } })) as
            | { pairings?: unknown[] }
            | null)?.pairings ?? [],
        deleteMany: txPairingDeleteMany,
        update: txPairingUpdate,
        create: txPairingCreate,
      },
      // deleteOnlineMirror: the mirror rows of the online games deleted with their pairings.
      broadcastGame: { deleteMany: async () => ({ count: 0 }) },
    })
  );
});

function callPatch(body: unknown) {
  return import("../route").then(({ PATCH }) =>
    PATCH(
      new Request("http://x/api/tournaments/t1/rounds/1/pairings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: "t1", roundNumber: "1" }) }
    ) as Promise<{ body: unknown; status: number }>
  );
}

describe("PATCH pairings — locks and scope", () => {
  // IN_PROGRESS: editable except the games with a result (in-progress-edit.test.ts).
  test.each(["COMPLETED", "PENDING"])(
    "round status %s → 409 ROUND_NOT_PAIRED (editPairingsOnlyWhenPaired)",
    async (status) => {
      roundFindUnique.mockResolvedValue({
        id: "round-1",
        roundNumber: 1,
        status,
        pairings: [],
      });
      const res = await callPatch({ updates: [], deletions: [], additions: [] });
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: "ROUND_NOT_PAIRED", error: "editPairingsOnlyWhenPaired" });
    }
  );

  test("deletion id from another round → 400 pairingNotInRound", async () => {
    const res = await callPatch({ deletions: ["foreign"], updates: [], additions: [] });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("pairingNotInRound");
    expect(transaction).not.toHaveBeenCalled();
  });

  test("update id from another round → 400 pairingNotInRound", async () => {
    const res = await callPatch({
      updates: [{ pairingId: "foreign", whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 }],
      deletions: [],
      additions: [],
    });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("pairingNotInRound");
  });

  test("Zod-invalid body → 400 validationFailed with details", async () => {
    const res = await callPatch({ updates: [{ pairingId: 5 }] });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "validationFailed" });
    expect((res.body as { details?: unknown }).details).toBeDefined();
  });
});

describe("PATCH pairings — duplicate-player detection", () => {
  test("a player already seated in an UNCHANGED pairing cannot be added again", async () => {
    // p3 sits in untouched pr2 — adding p3 to a new board must be rejected.
    const res = await callPatch({
      updates: [],
      deletions: [],
      additions: [{ whitePlayerId: "p3", blackPlayerId: "p9", boardNumber: 3 }],
    });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("duplicatePlayerInRound");
    expect(transaction).not.toHaveBeenCalled();
  });

  test("deleting the pairing that held the player frees them for re-seating", async () => {
    const res = await callPatch({
      updates: [],
      deletions: ["pr2"],
      additions: [{ whitePlayerId: "p3", blackPlayerId: "p9", boardNumber: 3 }],
    });
    expect(res.status).toBe(200);
    expect(txPairingDeleteMany).toHaveBeenCalledWith({ where: { id: { in: ["pr2"] } } });
    expect(txPairingCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        whitePlayerId: "p3",
        blackPlayerId: "p9",
        boardNumber: 3,
        result: "NOT_PLAYED",
        isManual: true,
        roundId: "round-1",
      }),
    });
  });

  test("the same player on both colors of one addition → 400 duplicatePlayerInRound", async () => {
    const res = await callPatch({
      updates: [],
      deletions: ["pr1", "pr2"],
      additions: [{ whitePlayerId: "p9", blackPlayerId: "p9", boardNumber: 1 }],
    });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("duplicatePlayerInRound");
  });
});

describe("PATCH pairings — writes", () => {
  test("an addition without a black player is created as a manual BYE row", async () => {
    const res = await callPatch({
      updates: [],
      deletions: [],
      additions: [{ whitePlayerId: "p9", blackPlayerId: null, boardNumber: 3 }],
    });
    expect(res.status).toBe(200);
    expect(txPairingCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        whitePlayerId: "p9",
        blackPlayerId: null,
        result: "BYE",
        isManual: true,
      }),
    });
  });

  // The editor's bye is the tournament's pairing bye, as the generators
  // write it (getByeResult(pointsForBye)), not always a full point.
  test.each([
    [0.5, "HALF_POINT_BYE"],
    [0, "ZERO_POINT_BYE"],
  ])("pairing bye worth %s: an added player alone gets %s", async (pointsForBye, expected) => {
    tournamentFindUniqueOrThrow.mockResolvedValue({
      id: "t1", chess960: false, chess960Mode: null, chess960Sp: null, pointsForBye,
    });
    const res = await callPatch({
      updates: [],
      deletions: [],
      additions: [{ whitePlayerId: "p9", blackPlayerId: null, boardNumber: 3 }],
    });
    expect(res.status).toBe(200);
    expect(txPairingCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ whitePlayerId: "p9", blackPlayerId: null, result: expected }),
    });
  });

  test("pairing bye worth 0.5: a game whose black player is taken off becomes a half-point bye", async () => {
    tournamentFindUniqueOrThrow.mockResolvedValue({
      id: "t1", chess960: false, chess960Mode: null, chess960Sp: null, pointsForBye: 0.5,
    });
    const res = await callPatch({
      updates: [{ pairingId: "pr1", whitePlayerId: "p1", blackPlayerId: null, boardNumber: 1 }],
      deletions: [],
      additions: [{ whitePlayerId: "p2", blackPlayerId: null, boardNumber: 3 }],
    });
    expect(res.status).toBe(200);
    expect(txPairingUpdate).toHaveBeenCalledWith({
      where: { id: "pr1" },
      data: expect.objectContaining({ blackPlayerId: null, result: "HALF_POINT_BYE" }),
    });
  });

  // A manual round starts as one bye row per player (result = the bye
  // result). Turning such a row into a game by seating a black player must
  // drop the placeholder bye result — otherwise the game reads as already
  // decided ("BYE" on a two-seat board) and the round could complete without
  // that game ever getting a result.
  test("seating a black player on a bye row resets its placeholder bye result to NOT_PLAYED", async () => {
    roundFindUnique.mockResolvedValue({
      id: "round-1",
      roundNumber: 1,
      status: "PAIRED",
      pairings: [
        { id: "b1", whitePlayerId: "p1", blackPlayerId: null, result: "HALF_POINT_BYE" },
        { id: "b2", whitePlayerId: "p2", blackPlayerId: null, result: "BYE" },
      ],
    });
    const res = await callPatch({
      updates: [{ pairingId: "b1", whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 }],
      deletions: ["b2"],
      additions: [],
    });
    expect(res.status).toBe(200);
    expect(txPairingUpdate).toHaveBeenCalledWith({
      where: { id: "b1" },
      data: {
        whitePlayerId: "p1",
        blackPlayerId: "p2",
        boardNumber: 1,
        isManual: true,
        result: "NOT_PLAYED",
      },
    });
  });

  test("updates mark the row isManual and audit PAIRING_EDITED_MANUALLY inside the transaction", async () => {
    const res = await callPatch({
      updates: [{ pairingId: "pr1", whitePlayerId: "p2", blackPlayerId: "p1", boardNumber: 1 }],
      deletions: [],
      additions: [],
    });
    expect(res.status).toBe(200);
    expect(mockBackup).toHaveBeenCalledWith("t1", "PAIRING_EDITED", 1);
    expect(txPairingUpdate).toHaveBeenCalledWith({
      where: { id: "pr1" },
      data: {
        whitePlayerId: "p2",
        blackPlayerId: "p1",
        boardNumber: 1,
        isManual: true,
      },
    });
    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "PAIRING_EDITED_MANUALLY",
        meta: expect.objectContaining({
          updatedCount: 1,
          deletedCount: 0,
          addedCount: 0,
        }),
      }),
      expect.anything()
    );
  });
});
