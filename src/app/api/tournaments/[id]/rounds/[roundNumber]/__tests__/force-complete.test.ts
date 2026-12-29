/**
 * PATCH /api/tournaments/[id]/rounds/[roundNumber] `{ action: "forceComplete" }`
 * — stuck-round recovery (docs/plans/arbiter-flexibility.md, Phase 1).
 *
 * A small in-memory store stands in for Prisma, so the assertions read what
 * the round looks like afterwards: which games were forced, which result
 * they got, and the status the normal round-status rule wrote.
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
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns: string) => (key: string) => `${ns}.${key}`),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn(async () => null) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => undefined),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/tournament-status", () => ({ syncTournamentStatus: vi.fn(async () => null) }));
// The next round's push after a completing write (src/lib/push/next-round.ts).
vi.mock("@/lib/push/next-round", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/push/next-round")>()),
  fireNextRoundPaired: vi.fn(),
}));
vi.mock("@/lib/pairing/team-score", () => ({
  calculateTeamMatchScore: vi.fn(() => ({ homeScore: 0, awayScore: 0 })),
}));

type Game = {
  id: string;
  roundId: string;
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
};
type Board = { id: string; teamPairingId: string; result: string; blackPlayerId: string | null; whitePlayerId: string };

const store = {
  tournament: { type: "SWISS", koGamesPerMatch: 1 } as { type: string; koGamesPerMatch: number },
  round: { id: "r1", tournamentId: "t1", roundNumber: 3, status: "IN_PROGRESS", koTiebreakStage: null, stageId: null } as Record<string, unknown>,
  games: [] as Game[],
  boards: [] as Board[],
};

const pairingUpdate = vi.fn(async ({ where, data }: { where: { id: string }; data: { result: string } }) => {
  const g = store.games.find((x) => x.id === where.id)!;
  g.result = data.result;
  return g;
});
const boardUpdate = vi.fn(async ({ where, data }: { where: { id: string }; data: { result: string } }) => {
  const b = store.boards.find((x) => x.id === where.id)!;
  b.result = data.result;
  return b;
});
const roundUpdate = vi.fn(async ({ data }: { data: { status: string } }) => {
  store.round.status = data.status;
  return store.round;
});
const teamPairingsFindMany = vi.fn(async () =>
  store.boards.length
    ? [
        {
          id: "tp1",
          boardPairings: store.boards.map((b) => ({ ...b })),
          homeTeam: { members: [] },
        },
      ]
    : [],
);
/** Lets a test run code when the round lock is taken (a concurrent writer that committed first). */
let onLock: (() => void) | null = null;

function tx() {
  return {
    $queryRaw: vi.fn(async () => {
      onLock?.();
      return [{ status: store.round.status }];
    }),
    pairing: {
      findMany: vi.fn(async () => store.games.map((g) => ({ ...g }))),
      update: pairingUpdate,
    },
    boardPairing: {
      findMany: vi.fn(async () => store.boards.map((b) => ({ ...b }))),
      update: boardUpdate,
    },
    teamPairing: { findMany: teamPairingsFindMany, update: vi.fn() },
    round: { update: roundUpdate, findUnique: vi.fn(async () => ({ status: store.round.status })) },
    // Team leagues: no open postponement request to close.
    postponementRequest: { findMany: vi.fn(async () => []), updateMany: vi.fn() },
  };
}

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn(async () => ({ ...store.tournament })) },
    round: { findUnique: vi.fn(async () => ({ ...store.round, pairings: store.games.map((g) => ({ ...g })) })) },
    boardPairing: { findMany: vi.fn(async () => store.boards.map((b) => ({ ...b }))) },
    stage: { findUnique: vi.fn(async () => null) },
    $transaction: vi.fn(async (cb: (t: unknown) => unknown) => cb(tx())),
  },
}));

import { requireTournamentAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { createAutoBackup } from "@/lib/backup";
import { logAudit } from "@/lib/audit";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { fireNextRoundPaired } from "@/lib/push/next-round";

const game = (id: string, board: number, result: string, extra: Partial<Game> = {}): Game => ({
  id,
  roundId: "r1",
  boardNumber: board,
  whitePlayerId: `w${board}`,
  blackPlayerId: `b${board}`,
  result,
  koBracketSlot: null,
  koMatchNumber: null,
  ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  onLock = null;
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  vi.mocked(requireConfigPermission).mockResolvedValue(null);
  store.tournament = { type: "SWISS", koGamesPerMatch: 1 };
  store.round = { id: "r1", tournamentId: "t1", roundNumber: 3, status: "IN_PROGRESS", koTiebreakStage: null, stageId: null };
  store.games = [
    game("g1", 1, "WHITE_WIN"),
    game("g2", 2, "NOT_PLAYED"),
    game("g3", 3, "NOT_PLAYED"),
    game("bye", 4, "BYE", { blackPlayerId: null }),
  ];
  store.boards = [];
});

function request(body: unknown, query = "") {
  return {
    json: async () => body,
    url: `http://x/api/tournaments/t1/rounds/3${query}`,
  } as unknown as Request;
}

async function patch(body: unknown, query = "") {
  const { PATCH } = await import("../route");
  return (await PATCH(request(body, query), {
    params: Promise.resolve({ id: "t1", roundNumber: "3" }),
  })) as unknown as { status: number; body: Record<string, unknown> };
}

const audits = (type: string) =>
  vi.mocked(logAudit).mock.calls.map(([e]) => e as { type: string; meta?: Record<string, unknown>; before?: unknown; after?: unknown }).filter((e) => e.type === type);

describe("forceComplete — individual rounds", () => {
  test("open games without acknowledgement: 409 FORCE_COMPLETE_ROUND, nothing written", async () => {
    const res = await patch({ action: "forceComplete" });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "tournamentApi.roundForceCompleteNeedsAck",
      code: "FORCE_COMPLETE_ROUND",
      block: {
        code: "FORCE_COMPLETE_ROUND",
        reason: "blocks.reason.FORCE_COMPLETE_ROUND",
        consequence: "blocks.consequence.FORCE_COMPLETE_ROUND",
        overridable: true,
        ack: "FORCE_COMPLETE_ROUND",
      },
    });
    expect(pairingUpdate).not.toHaveBeenCalled();
    expect(vi.mocked(createAutoBackup)).not.toHaveBeenCalled();
    expect(vi.mocked(logAudit)).not.toHaveBeenCalled();
  });

  test.each([
    ["body", { action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] }, ""],
    ["query", { action: "forceComplete" }, "?ack=FORCE_COMPLETE_ROUND"],
  ])("acknowledged (%s): open games become DOUBLE_FORFEIT, the round completes, backup + audit", async (_l, body, query) => {
    const res = await patch(body, query);
    expect(res.status).toBe(200);
    expect(store.games.map((g) => [g.id, g.result])).toEqual([
      ["g1", "WHITE_WIN"],
      ["g2", "DOUBLE_FORFEIT"],
      ["g3", "DOUBLE_FORFEIT"],
      ["bye", "BYE"],
    ]);
    expect(store.round.status).toBe("COMPLETED");
    expect(vi.mocked(createAutoBackup)).toHaveBeenCalledWith("t1", "ROUND_FORCE_COMPLETED", 3);
    expect(vi.mocked(createAutoBackup).mock.invocationCallOrder[0]).toBeLessThan(
      pairingUpdate.mock.invocationCallOrder[0],
    );
    expect(audits("ROUND_STATUS_FORCED")).toEqual([
      expect.objectContaining({
        before: { status: "IN_PROGRESS" },
        after: { status: "COMPLETED" },
        meta: expect.objectContaining({ result: "DOUBLE_FORFEIT", forcedCount: 2, pairingIds: ["g2", "g3"] }),
      }),
    ]);
    expect(audits("BLOCK_OVERRIDDEN")).toEqual([
      expect.objectContaining({ meta: expect.objectContaining({ block: "FORCE_COMPLETE_ROUND" }) }),
    ]);
    expect(vi.mocked(syncTournamentStatus)).toHaveBeenCalledWith("t1");
    // The round completed: the next round of a schedule is announced.
    expect(vi.mocked(fireNextRoundPaired)).toHaveBeenCalledWith("t1", 3);
  });

  test("a chosen result is written instead of the default", async () => {
    await patch({ action: "forceComplete", result: "DRAW_FORFEIT", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(store.games.filter((g) => g.id !== "g1" && g.id !== "bye").every((g) => g.result === "DRAW_FORFEIT")).toBe(true);
  });

  test("a result outside the forced set is refused (400)", async () => {
    const res = await patch({ action: "forceComplete", result: "WHITE_WIN", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res.status).toBe(400);
    expect(pairingUpdate).not.toHaveBeenCalled();
  });

  test("an unrelated acknowledgement does not count", async () => {
    const res = await patch({ action: "forceComplete", acknowledge: ["ROUNDS_LIMIT_REACHED"] }, "?ack=NOPE");
    expect(res.status).toBe(409);
    expect(pairingUpdate).not.toHaveBeenCalled();
  });

  test("every game already has a result, round stuck IN_PROGRESS: status recomputed, nothing to accept", async () => {
    store.games = [game("g1", 1, "WHITE_WIN"), game("g2", 2, "DRAW")];
    const res = await patch({ action: "forceComplete" });
    expect(res.status).toBe(200);
    expect(pairingUpdate).not.toHaveBeenCalled();
    expect(store.round.status).toBe("COMPLETED");
    expect(vi.mocked(createAutoBackup)).not.toHaveBeenCalled();
    expect(audits("ROUND_STATUS_FORCED")).toEqual([
      expect.objectContaining({ meta: expect.objectContaining({ forcedCount: 0 }) }),
    ]);
    expect(audits("BLOCK_OVERRIDDEN")).toEqual([]);
  });

  test("a COMPLETED round is refused (400 roundAlreadyCompleted)", async () => {
    store.round.status = "COMPLETED";
    const res = await patch({ action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "tournamentApi.roundAlreadyCompleted" });
  });

  test("a PENDING placeholder is refused (400 roundNotPaired)", async () => {
    store.round.status = "PENDING";
    const res = await patch({ action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "tournamentApi.roundNotPaired" });
  });

  test("config permission is required (OPERATIONS collaborators get the guard's 403)", async () => {
    const denied = { body: { error: "requiresFullAccess" }, status: 403 };
    vi.mocked(requireConfigPermission).mockResolvedValue(denied as never);
    const res = await patch({ action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res).toBe(denied);
    expect(pairingUpdate).not.toHaveBeenCalled();
  });

  test("a result entered while waiting for the lock is kept, not overwritten", async () => {
    onLock = () => {
      store.games.find((g) => g.id === "g2")!.result = "BLACK_WIN";
    };
    const res = await patch({ action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res.status).toBe(200);
    expect(store.games.find((g) => g.id === "g2")!.result).toBe("BLACK_WIN");
    expect(store.games.find((g) => g.id === "g3")!.result).toBe("DOUBLE_FORFEIT");
    expect(audits("ROUND_STATUS_FORCED")[0].meta).toMatchObject({ forcedCount: 1, pairingIds: ["g3"] });
  });

  test("a round completed by someone else while waiting: 400, nothing written", async () => {
    onLock = () => {
      store.round.status = "COMPLETED";
    };
    const res = await patch({ action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res.status).toBe(400);
    expect(pairingUpdate).not.toHaveBeenCalled();
  });

  test("a result cleared while waiting makes an unaccepted open game: 409, rolled back", async () => {
    store.games = [game("g1", 1, "WHITE_WIN")];
    store.round.status = "IN_PROGRESS";
    onLock = () => {
      store.games[0].result = "NOT_PLAYED";
    };
    const res = await patch({ action: "forceComplete" });
    expect(res.status).toBe(409);
    expect(pairingUpdate).not.toHaveBeenCalled();
    expect(vi.mocked(logAudit)).not.toHaveBeenCalled();
  });
});

describe("forceComplete — knockout", () => {
  test("only the open games of undecided matches are forced", async () => {
    store.tournament = { type: "KNOCKOUT", koGamesPerMatch: 2 };
    store.games = [
      // Slot 1: decided early? No — 1-0 after game 1 of 2 is still open.
      game("s1g1", 1, "WHITE_WIN", { koBracketSlot: 1, koMatchNumber: 1, whitePlayerId: "A", blackPlayerId: "B" }),
      game("s1g2", 2, "NOT_PLAYED", { koBracketSlot: 1, koMatchNumber: 2, whitePlayerId: "B", blackPlayerId: "A" }),
      // Slot 2: nothing played.
      game("s2g1", 3, "NOT_PLAYED", { koBracketSlot: 2, koMatchNumber: 1, whitePlayerId: "C", blackPlayerId: "D" }),
      game("s2g2", 4, "NOT_PLAYED", { koBracketSlot: 2, koMatchNumber: 2, whitePlayerId: "D", blackPlayerId: "C" }),
    ];
    const res = await patch({ action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res.status).toBe(200);
    expect(store.games.map((g) => g.result)).toEqual(["WHITE_WIN", "DOUBLE_FORFEIT", "DOUBLE_FORFEIT", "DOUBLE_FORFEIT"]);
    // Slot 2 is now a 0–0 tie: the round completes (tied counts as settled),
    // and the next generation asks for the tie to be resolved.
    expect(store.round.status).toBe("COMPLETED");
  });

  test("the unplayed rest of a match decided early stays unplayed", async () => {
    // Best of three, 2–0 after two games: game 3 is never played and never forced.
    store.tournament = { type: "KNOCKOUT", koGamesPerMatch: 3 };
    store.games = [
      game("s1g1", 1, "WHITE_WIN", { koBracketSlot: 1, koMatchNumber: 1, whitePlayerId: "A", blackPlayerId: "B" }),
      game("s1g2", 2, "BLACK_WIN", { koBracketSlot: 1, koMatchNumber: 2, whitePlayerId: "B", blackPlayerId: "A" }),
      game("s1g3", 3, "NOT_PLAYED", { koBracketSlot: 1, koMatchNumber: 3, whitePlayerId: "A", blackPlayerId: "B" }),
      game("s2g1", 4, "NOT_PLAYED", { koBracketSlot: 2, koMatchNumber: 1, whitePlayerId: "C", blackPlayerId: "D" }),
      game("s2g2", 5, "NOT_PLAYED", { koBracketSlot: 2, koMatchNumber: 2, whitePlayerId: "D", blackPlayerId: "C" }),
      game("s2g3", 6, "NOT_PLAYED", { koBracketSlot: 2, koMatchNumber: 3, whitePlayerId: "C", blackPlayerId: "D" }),
    ];
    const blockedRes = await patch({ action: "forceComplete" });
    expect(blockedRes.status).toBe(409);
    const res = await patch({ action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res.status).toBe(200);
    expect(store.games.map((g) => [g.id, g.result])).toEqual([
      ["s1g1", "WHITE_WIN"],
      ["s1g2", "BLACK_WIN"],
      ["s1g3", "NOT_PLAYED"],
      ["s2g1", "DOUBLE_FORFEIT"],
      ["s2g2", "DOUBLE_FORFEIT"],
      ["s2g3", "DOUBLE_FORFEIT"],
    ]);
    expect(store.round.status).toBe("COMPLETED");
  });
});

describe("forceComplete — team rounds", () => {
  beforeEach(() => {
    store.tournament = { type: "SWISS_TEAM", koGamesPerMatch: 1 };
    store.games = [];
    store.boards = [
      { id: "bd1", teamPairingId: "tp1", result: "DRAW", whitePlayerId: "h1", blackPlayerId: "a1" },
      { id: "bd2", teamPairingId: "tp1", result: "NOT_PLAYED", whitePlayerId: "h2", blackPlayerId: "a2" },
      { id: "bye", teamPairingId: "tp1", result: "NOT_PLAYED", whitePlayerId: "h3", blackPlayerId: null },
    ];
  });

  test("409 without acknowledgement, counting open boards only", async () => {
    const res = await patch({ action: "forceComplete" });
    expect(res.status).toBe(409);
    expect(boardUpdate).not.toHaveBeenCalled();
  });

  test.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"])("%s: every open board is forced, match scores recomputed, round completed", async (type) => {
    store.tournament = { type, koGamesPerMatch: 1 };
    const res = await patch({ action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res.status).toBe(200);
    expect(store.boards.map((b) => b.result)).toEqual(["DRAW", "DOUBLE_FORFEIT", "NOT_PLAYED"]);
    expect(store.round.status).toBe("COMPLETED");
    expect(audits("ROUND_STATUS_FORCED")[0].meta).toMatchObject({ forcedCount: 1, boardPairingIds: ["bd2"], teamPlay: true });
  });
});

/**
 * Final review, finding 9: a knockout stage appended to a Swiss tournament
 * keeps `tournament.type` SWISS — the round's own system decides.
 */
describe("forceComplete — a knockout stage of a Swiss pipeline", () => {
  const bestOfThree = () => [
    game("s1g1", 1, "WHITE_WIN", { koBracketSlot: 1, koMatchNumber: 1, whitePlayerId: "A", blackPlayerId: "B" }),
    game("s1g2", 2, "BLACK_WIN", { koBracketSlot: 1, koMatchNumber: 2, whitePlayerId: "B", blackPlayerId: "A" }),
    game("s1g3", 3, "NOT_PLAYED", { koBracketSlot: 1, koMatchNumber: 3, whitePlayerId: "A", blackPlayerId: "B" }),
    game("s2g1", 4, "NOT_PLAYED", { koBracketSlot: 2, koMatchNumber: 1, whitePlayerId: "C", blackPlayerId: "D" }),
    game("s2g2", 5, "NOT_PLAYED", { koBracketSlot: 2, koMatchNumber: 2, whitePlayerId: "D", blackPlayerId: "C" }),
    game("s2g3", 6, "NOT_PLAYED", { koBracketSlot: 2, koMatchNumber: 3, whitePlayerId: "C", blackPlayerId: "D" }),
  ];

  test("the decided match's unplayed game is not forfeited; the round completes", async () => {
    store.tournament = { type: "SWISS", koGamesPerMatch: 3 };
    store.round = { ...store.round, pairingSystem: "KNOCKOUT", koRoundIndex: 1, stageId: "s-ko" };
    store.games = bestOfThree();
    const res = await patch({ action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res.status).toBe(200);
    expect(store.games.map((g) => [g.id, g.result])).toEqual([
      ["s1g1", "WHITE_WIN"],
      ["s1g2", "BLACK_WIN"],
      ["s1g3", "NOT_PLAYED"],
      ["s2g1", "DOUBLE_FORFEIT"],
      ["s2g2", "DOUBLE_FORFEIT"],
      ["s2g3", "DOUBLE_FORFEIT"],
    ]);
    expect(store.round.status).toBe("COMPLETED");
  });

  test("an unstamped round of the knockout stage: the stage's system decides", async () => {
    const { db } = await import("@/lib/db");
    vi.mocked(db.stage.findUnique).mockResolvedValue({ pairingSystem: "KNOCKOUT" } as never);
    store.tournament = { type: "SWISS", koGamesPerMatch: 3 };
    store.round = { ...store.round, pairingSystem: null, stageId: "s-ko" };
    store.games = bestOfThree();
    const res = await patch({ action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(res.status).toBe(200);
    expect(store.games.find((g) => g.id === "s1g3")?.result).toBe("NOT_PLAYED");
    expect(store.round.status).toBe("COMPLETED");
    vi.mocked(db.stage.findUnique).mockResolvedValue(null as never);
  });
});

describe("forceComplete — the next round's push", () => {
  test("a refused request (no acknowledgement) does not fire it", async () => {
    await patch({ action: "forceComplete" });
    expect(vi.mocked(fireNextRoundPaired)).not.toHaveBeenCalled();
  });
});
