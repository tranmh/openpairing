/**
 * GET/PUT /rounds/[roundNumber]/exclusions — previously ZERO tests. PUT
 * replaces the arbiter's rows (deleteMany + createMany) and decides on the
 * players' own requests without deleting them, with tournament-scoped
 * player validation; GET uses the read-tier guard.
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
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string, params?: Record<string, unknown>) =>
    params && Object.keys(params).length > 0 ? `${key} ${JSON.stringify(params)}` : key,
  ),
}));
const previewActiveStage = vi.fn();
vi.mock("@/lib/stages/ensure-stage", () => ({
  previewActiveStage: (...a: unknown[]) => previewActiveStage(...a),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const roundFindUnique = vi.fn();
const excludedRoundFindMany = vi.fn();
const txFindMany = vi.fn(async () => [] as unknown[]);
const txUpdateMany = vi.fn(async () => ({ count: 0 }));
const playerFindMany = vi.fn();
const transaction = vi.fn();
const txDeleteMany = vi.fn();
const txCreateMany = vi.fn();
const tournamentFindUnique = vi.fn();
const stageFindUnique = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    round: { findUnique: (...a: unknown[]) => roundFindUnique(...a) },
    excludedRound: { findMany: (...a: unknown[]) => excludedRoundFindMany(...a) },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    stage: { findUnique: (...a: unknown[]) => stageFindUnique(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import {
  requireTournamentAccess,
  requireTournamentReadAccess,
} from "@/lib/auth-helpers";
import { notifyAdmin } from "@/lib/notify/notify-admin";

const mockAuth = vi.mocked(requireTournamentAccess);
const mockReadAuth = vi.mocked(requireTournamentReadAccess);

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  mockReadAuth.mockResolvedValue({
    permission: "READ_ONLY",
    session: { user: { id: "u2" } },
  } as never);
  roundFindUnique.mockResolvedValue({ id: "round-1", roundNumber: 1, status: "PENDING", pairingSystem: null, stageId: null });
  tournamentFindUnique.mockResolvedValue({ id: "t1", type: "SWISS", status: "IN_PROGRESS", rounds: 5, rrMode: "standard" });
  stageFindUnique.mockResolvedValue(null);
  previewActiveStage.mockResolvedValue({ stage: { pairingSystem: "SWISS" } });
  excludedRoundFindMany.mockResolvedValue([
    { playerId: "p1", status: "APPROVED" },
    { playerId: "p2", status: "AUTO" },
    { playerId: "p3", status: "PENDING" },
    { playerId: "p4", status: "REJECTED" },
  ]);
  txFindMany.mockResolvedValue([]);
  playerFindMany.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb({
      $queryRaw: async () => [{ status: "PENDING" }],
      excludedRound: { findMany: txFindMany, updateMany: txUpdateMany, deleteMany: txDeleteMany, createMany: txCreateMany },
    })
  );
});

function callGet() {
  return import("../route").then(({ GET }) =>
    GET(new Request("http://x/api/tournaments/t1/rounds/1/exclusions"), {
      params: Promise.resolve({ id: "t1", roundNumber: "1" }),
    }) as Promise<{ body: unknown; status: number }>
  );
}

function callPutRaw(raw: string, roundNumber = "1") {
  return import("../route").then(({ PUT }) =>
    PUT(
      new Request(`http://x/api/tournaments/t1/rounds/${roundNumber}/exclusions`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: raw,
      }),
      { params: Promise.resolve({ id: "t1", roundNumber }) }
    ) as Promise<{ body: unknown; status: number }>
  );
}

function callPut(body: unknown) {
  return callPutRaw(JSON.stringify(body));
}

describe("GET exclusions", () => {
  test("uses the READ-tier guard and returns the round's excluded player ids", async () => {
    const res = await callGet();
    expect(res.status).toBe(200);
    // Decision D7-3: what the pairing reads, and the players' requests still awaiting the arbiter.
    expect(res.body).toEqual({ playerIds: ["p1", "p2"], pendingPlayerIds: ["p3"] });
    expect(mockReadAuth).toHaveBeenCalledWith("t1");
    expect(mockAuth).not.toHaveBeenCalled();
  });

  test("404 roundNotFound for a missing round", async () => {
    roundFindUnique.mockResolvedValue(null);
    const res = await callGet();
    expect(res.status).toBe(404);
  });

  test("an unexpected failure → 500 internalServerError with an admin alert", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    roundFindUnique.mockRejectedValue(new Error("db down"));
    const res = await callGet();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: {
        route: "GET /api/tournaments/[id]/rounds/[roundNumber]/exclusions",
        status: 500,
      },
    });
  });
});

describe("PUT exclusions", () => {
  test("uses the MUTATION guard, replaces the arbiter's exclusions for the round (players' requests kept)", async () => {
    const res = await callPut({ playerIds: ["p1", "p2"] });
    expect(res.status).toBe(200);
    expect(mockAuth).toHaveBeenCalledWith("t1");
    expect(txDeleteMany).toHaveBeenCalledWith({ where: { roundId: "round-1", requestedBy: { not: "PLAYER" } } });
    expect(txCreateMany).toHaveBeenCalledWith({
      data: [
        { playerId: "p1", roundId: "round-1" },
        { playerId: "p2", roundId: "round-1" },
      ],
    });
    expect(res.body).toEqual({ playerIds: ["p1", "p2"] });
  });

  test("an empty list clears the exclusions without a createMany", async () => {
    const res = await callPut({ playerIds: [] });
    expect(res.status).toBe(200);
    expect(txDeleteMany).toHaveBeenCalled();
    expect(txCreateMany).not.toHaveBeenCalled();
  });

  test("a player id from ANOTHER tournament → 400 playerNotInTournament, nothing written", async () => {
    playerFindMany.mockResolvedValue([{ id: "p1" }]); // p2 not in tournament t1
    const res = await callPut({ playerIds: ["p1", "p2"] });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe('playerNotInTournament {"playerId":"p2"}');
    expect(transaction).not.toHaveBeenCalled();
  });

  test("Zod-invalid body → 400 validationFailed with the Zod issues array as details", async () => {
    const res = await callPut({ playerIds: "p1" });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("validationFailed");
    expect(Array.isArray((res.body as { details: unknown }).details)).toBe(true);
  });

  test("malformed JSON → 400 invalidJson, not 500, nothing written", async () => {
    const res = await callPutRaw("{");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalidJson" });
    expect(transaction).not.toHaveBeenCalled();
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  test.each(["0", "abc"])("round number %j → 400 invalidRoundNumber before any lookup", async (n) => {
    const res = await callPutRaw("{}", n);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalidRoundNumber" });
    expect(roundFindUnique).not.toHaveBeenCalled();
  });
});

// Global lock order (src/lib/rounds/lock.ts): ExcludedRound rows live under
// the round. The replacement deleted and re-inserted them without the round
// lock; its inserts then wait for the round (FOR KEY SHARE) while a reset or
// a package deletion holds every round (FOR UPDATE) and waits for the rows
// this transaction deleted — a cycle. The round lock comes first.
describe("PUT exclusions — round lock first (G3)", () => {
  test("the round is locked before the exclusions are replaced", async () => {
    const order: string[] = [];
    transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
          order.push(`$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`);
          return [{ status: "PENDING" }];
        },
        excludedRound: {
          findMany: async () => (order.push("excludedRound.findMany"), []),
          deleteMany: async () => order.push("excludedRound.deleteMany"),
          createMany: async () => order.push("excludedRound.createMany"),
        },
      }),
    );

    const res = await callPut({ playerIds: ["p1"] });

    expect(res.status).toBe(200);
    expect(order).toEqual([
      '$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]',
      "excludedRound.findMany",
      "excludedRound.deleteMany",
      "excludedRound.createMany",
    ]);
  });

  test("round deleted while the replacement waited → 404 roundNotFound, nothing written", async () => {
    transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({ $queryRaw: async () => [], excludedRound: { findMany: txFindMany, updateMany: txUpdateMany, deleteMany: txDeleteMany, createMany: txCreateMany } }),
    );

    const res = await callPut({ playerIds: ["p1"] });

    expect(res).toEqual({ status: 404, body: { error: "roundNotFound" } });
    expect(txDeleteMany).not.toHaveBeenCalled();
    expect(txCreateMany).not.toHaveBeenCalled();
  });
});

// Exclusions are read only when a Swiss round is paired (generation of a
// PENDING placeholder, a manual Swiss round, regenerate — also of a round
// robin in manual mode). Anything else stored rows without effect; now an
// explained block (docs/plans/arbiter-flexibility.md, Phase 4).
describe("PUT exclusions — EXCLUSIONS_NOT_SWISS", () => {
  function lockedAt(status: string) {
    transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        $queryRaw: async () => [{ status }],
        excludedRound: { findMany: txFindMany, updateMany: txUpdateMany, deleteMany: txDeleteMany, createMany: txCreateMany },
      }),
    );
  }

  test("a knockout round → 409 EXCLUSIONS_NOT_SWISS, nothing written", async () => {
    roundFindUnique.mockResolvedValue({ id: "round-1", roundNumber: 1, status: "PAIRED", pairingSystem: "KNOCKOUT", stageId: null });
    const res = await callPut({ playerIds: ["p1"] });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: "reason.EXCLUSIONS_NOT_SWISS",
      code: "EXCLUSIONS_NOT_SWISS",
      block: {
        code: "EXCLUSIONS_NOT_SWISS",
        reason: "reason.EXCLUSIONS_NOT_SWISS",
        consequence: null,
        overridable: false,
        ack: null,
        workarounds: [
          { id: "openPairings", kind: "link", label: "workaround.openPairings", href: "/tournaments/t1/pairings" },
        ],
      },
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  test.each(["WAM", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM", "PLACEMENT_BRACKET"])(
    "a %s round → 409 EXCLUSIONS_NOT_SWISS",
    async (system) => {
      roundFindUnique.mockResolvedValue({ id: "round-1", roundNumber: 1, status: "PAIRED", pairingSystem: system, stageId: null });
      const res = await callPut({ playerIds: [] });
      expect(res.status).toBe(409);
      expect((res.body as { code: string }).code).toBe("EXCLUSIONS_NOT_SWISS");
      expect(transaction).not.toHaveBeenCalled();
    },
  );

  test("an automatic round robin → 409; a round robin in manual mode (regenerate reads them) → 200", async () => {
    roundFindUnique.mockResolvedValue({ id: "round-1", roundNumber: 1, status: "PAIRED", pairingSystem: "ROUND_ROBIN", stageId: null });
    tournamentFindUnique.mockResolvedValue({ id: "t1", type: "ROUND_ROBIN", status: "IN_PROGRESS", rounds: 5, rrMode: "standard" });
    expect((await callPut({ playerIds: ["p1"] })).status).toBe(409);
    tournamentFindUnique.mockResolvedValue({ id: "t1", type: "ROUND_ROBIN", status: "IN_PROGRESS", rounds: 5, rrMode: "manual" });
    lockedAt("PAIRED");
    expect((await callPut({ playerIds: ["p1"] })).status).toBe(200);
  });

  test("a round without a recorded system: its stage's system decides", async () => {
    roundFindUnique.mockResolvedValue({ id: "round-1", roundNumber: 1, status: "PAIRED", pairingSystem: null, stageId: "s2" });
    stageFindUnique.mockResolvedValue({ pairingSystem: "KNOCKOUT" });
    const res = await callPut({ playerIds: ["p1"] });
    expect(res.status).toBe(409);
    expect(stageFindUnique).toHaveBeenCalledWith({ where: { id: "s2" }, select: { pairingSystem: true } });
  });

  test("a placeholder without system or stage: the active stage's system decides (a Swiss → KO pipeline)", async () => {
    previewActiveStage.mockResolvedValue({ stage: { pairingSystem: "KNOCKOUT" } });
    const res = await callPut({ playerIds: ["p1"] });
    expect(res.status).toBe(409);
    expect(previewActiveStage).toHaveBeenCalledWith(expect.objectContaining({ id: "t1" }));
  });

  test("no resolvable stage: the tournament type decides", async () => {
    previewActiveStage.mockRejectedValue(Object.assign(new Error("ambiguous"), { name: "StageError" }));
    expect((await callPut({ playerIds: ["p1"] })).status).toBe(200);
    tournamentFindUnique.mockResolvedValue({ id: "t1", type: "WAM", status: "IN_PROGRESS", rounds: 5, rrMode: "standard" });
    expect((await callPut({ playerIds: ["p1"] })).status).toBe(409);
  });
});

describe("PUT exclusions — EXCLUSIONS_ROUND_STARTED (decided under the round lock)", () => {
  test.each(["IN_PROGRESS", "COMPLETED"])("a %s round → 409, nothing written (rolled back)", async (status) => {
    roundFindUnique.mockResolvedValue({ id: "round-1", roundNumber: 3, status: "PAIRED", pairingSystem: "SWISS", stageId: null });
    transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        $queryRaw: async () => [{ status }],
        excludedRound: { findMany: txFindMany, updateMany: txUpdateMany, deleteMany: txDeleteMany, createMany: txCreateMany },
      }),
    );
    const res = await callPutRaw(JSON.stringify({ playerIds: ["p1"] }), "3");
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: 'reason.EXCLUSIONS_ROUND_STARTED {"round":3}',
      code: "EXCLUSIONS_ROUND_STARTED",
      block: {
        code: "EXCLUSIONS_ROUND_STARTED",
        reason: 'reason.EXCLUSIONS_ROUND_STARTED {"round":3}',
        consequence: null,
        overridable: false,
        ack: null,
        workarounds: [
          { id: "openPairings", kind: "link", label: "workaround.openPairings", href: "/tournaments/t1/pairings" },
        ],
      },
    });
    expect(txDeleteMany).not.toHaveBeenCalled();
    expect(txCreateMany).not.toHaveBeenCalled();
  });

  test.each(["PENDING", "PAIRED"])("a %s Swiss round keeps answering 200", async (status) => {
    roundFindUnique.mockResolvedValue({ id: "round-1", roundNumber: 1, status, pairingSystem: "SWISS", stageId: null });
    transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        $queryRaw: async () => [{ status }],
        excludedRound: { findMany: txFindMany, updateMany: txUpdateMany, deleteMany: txDeleteMany, createMany: txCreateMany },
      }),
    );
    const res = await callPut({ playerIds: ["p1"] });
    expect(res.status).toBe(200);
    expect(txCreateMany).toHaveBeenCalled();
  });

  test("the pre-read status alone does not refuse: a round reopened meanwhile is judged as locked", async () => {
    roundFindUnique.mockResolvedValue({ id: "round-1", roundNumber: 1, status: "IN_PROGRESS", pairingSystem: "SWISS", stageId: null });
    transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        $queryRaw: async () => [{ status: "PAIRED" }],
        excludedRound: { findMany: txFindMany, updateMany: txUpdateMany, deleteMany: txDeleteMany, createMany: txCreateMany },
      }),
    );
    expect((await callPut({ playerIds: ["p1"] })).status).toBe(200);
  });
});
