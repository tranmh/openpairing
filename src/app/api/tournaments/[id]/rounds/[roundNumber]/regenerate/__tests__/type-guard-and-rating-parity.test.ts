/**
 * RISK-027 / RISK-028 exposing suite for POST /rounds/[roundNumber]/regenerate.
 *
 * RISK-027: the handler had NO tournament-type guard. It always ran the
 * SWISS pairing engine and rewrote the round's Pairing rows WITHOUT
 * koBracketSlot/koMatchNumber. For a KNOCKOUT round this DESTROYED the
 * bracket (the next "generate round" found no slotted results to advance),
 * and a Berger round-robin round was replaced by a Swiss pairing. The guard
 * decides on the pairing system of the round's stage (falling back to the
 * tournament type, like generation dispatch): individual SWISS, plus a
 * manual-mode ROUND_ROBIN round (hand-paired rounds the UI offers to
 * re-pair), are allowed; everything else answers 400 regenerateSwissOnly.
 *
 * RISK-028 (FIXED with the keepPaired work — both pins below are now plain
 * tests): the regenerate engine input used to diverge from the original
 * generation input in rounds/route.ts — the player query omits the frozen
 * ratingNationalAtStart/ratingInternationalAtStart columns and no
 * UnratedPolicy is passed to playersToPairingInput. Regenerating a round
 * after a mid-tournament rating update (or with BLANKET_DEFAULT unrated
 * players) therefore pairs on DIFFERENT ratings than "generate" would.
 */
import { describe, test, it, expect, vi, beforeEach } from "vitest";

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
vi.mock("@/lib/pairing/pairing-controls", () => ({
  buildPairingControls: vi.fn(() => ({})),
}));

const generatePairings = vi.fn();
vi.mock("@/lib/pairing/engine", () => ({
  getPairingEngine: vi.fn(() => ({ generatePairings })),
}));

const tournamentFindUnique = vi.fn();
const roundFindUnique = vi.fn();
const roundFindMany = vi.fn();
const stageFindUnique = vi.fn();
const excludedRoundFindMany = vi.fn();
/**
 * Player rows the tournament "contains" — the mock below projects them
 * through the route's Prisma `select`, exactly like the real client: a
 * column the route does not select NEVER reaches the converter. This is
 * what makes the RISK-028 atStart test red — the route's select omits the
 * frozen-rating columns.
 */
let playerRows: Array<Record<string, unknown>> = [];
const playerFindMany = vi.fn(async (args: unknown) => {
  const select = (args as { select?: Record<string, true> }).select;
  if (!select) return playerRows;
  return playerRows.map((row) =>
    Object.fromEntries(Object.keys(select).map((k) => [k, row[k]])),
  );
});
const forbiddenPairFindMany = vi.fn();
const transaction = vi.fn();
const txPairingDeleteMany = vi.fn();
const txPairingCreate = vi.fn();
const txPairingFindMany = vi.fn();
const txPairingFindFirst = vi.fn();
const txExcludedRoundUpdateMany = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    round: {
      findUnique: (...a: unknown[]) => roundFindUnique(...a),
      findMany: (...a: unknown[]) => roundFindMany(...a),
    },
    stage: { findUnique: (...a: unknown[]) => stageFindUnique(...a) },
    excludedRound: { findMany: (...a: unknown[]) => excludedRoundFindMany(...a) },
    player: { findMany: (a: unknown) => playerFindMany(a) },
    forbiddenPair: { findMany: (...a: unknown[]) => forbiddenPairFindMany(...a) },
    // The full regenerate's started-online-game check (none here).
    onlineGame: { findFirst: async () => null },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { withCreateMany } from "@/test/create-many-adapter";

const mockAuth = vi.mocked(requireTournamentAccess);

const swissTournament = {
  id: "t1",
  type: "SWISS",
  status: "IN_PROGRESS",
  rounds: 7,
  pointsForBye: 1,
  pointsForRequestedBye: 0.5,
  pairingEngine: "BBP_PAIRINGS",
  pairingAlgorithm: "DUTCH",
  accelerationType: "NONE",
  initialColor: "AUTO",
  clubProtection: false,
  clubProtectionUntilRound: null,
  clubProtectionMinScore: null,
  sortingDisplay: "NATIONAL_RATING",
  unratedHandling: "KEEP",
  unratedDefaultRating: null as number | null,
  chess960: false,
  chess960Mode: null,
  fideRatingType: "STANDARD",
};

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  tournamentFindUnique.mockResolvedValue({ ...swissTournament });
  roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "PAIRED" });
  roundFindMany.mockResolvedValue([]);
  stageFindUnique.mockResolvedValue(null);
  excludedRoundFindMany.mockResolvedValue([]);
  playerRows = [
    {
      id: "pA",
      active: true,
      ratingNational: 1900,
      ratingNationalAtStart: null,
      ratingInternational: 0,
      ratingInternationalAtStart: null,
      clubNumber: null,
    },
    {
      id: "pB",
      active: true,
      ratingNational: 1850,
      ratingNationalAtStart: null,
      ratingInternational: 0,
      ratingInternationalAtStart: null,
      clubNumber: null,
    },
  ];
  forbiddenPairFindMany.mockResolvedValue([]);
  generatePairings.mockResolvedValue({
    pairings: [{ white: "pA", black: "pB" }],
    byes: [],
  });
  txPairingFindMany.mockResolvedValue([]);
  txPairingFindFirst.mockResolvedValue(null);
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb(withCreateMany({
      $queryRaw: async () => [{ status: "PAIRED" }],
      pairing: {
        deleteMany: txPairingDeleteMany,
        create: txPairingCreate,
        findMany: txPairingFindMany,
        findFirst: txPairingFindFirst,
      },
      onlineGame: { findFirst: async () => null },
      excludedRound: { updateMany: txExcludedRoundUpdateMany },
      // deleteOnlineMirror: the mirror rows of the online games deleted with their pairings.
      broadcastGame: { deleteMany: async () => ({ count: 0 }) },
    }))
  );
});

function callPost() {
  return import("../route").then(({ POST }) =>
    POST(
      new Request("http://x/api/tournaments/t1/rounds/2/regenerate", {
        method: "POST",
      }),
      { params: Promise.resolve({ id: "t1", roundNumber: "2" }) }
    ) as Promise<{ body: unknown; status: number }>
  );
}

describe("regenerate — guards that hold today", () => {
  test.each(["IN_PROGRESS", "COMPLETED", "PENDING"])(
    "round status %s → 400 regenerateOnlyWhenPaired (results entered = no regenerate)",
    async (status) => {
      roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status });
      const res = await callPost();
      expect(res.status).toBe(400);
      expect((res.body as { error: string }).error).toBe("regenerateOnlyWhenPaired");
      expect(generatePairings).not.toHaveBeenCalled();
      expect(txPairingDeleteMany).not.toHaveBeenCalled();
    }
  );

  test("SWISS regenerate replaces the round's pairings and flips PENDING bye requests to APPROVED", async () => {
    const res = await callPost();
    expect(res.status).toBe(200);
    expect(txPairingDeleteMany).toHaveBeenCalledWith({ where: { roundId: "round-2" } });
    expect(txPairingCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        whitePlayerId: "pA",
        blackPlayerId: "pB",
        result: "NOT_PLAYED",
        roundId: "round-2",
      }),
    });
    expect(txExcludedRoundUpdateMany).toHaveBeenCalledWith({
      where: { roundId: "round-2", status: "PENDING" },
      data: { status: "APPROVED" },
    });
  });
});

describe("RISK-027 — tournament-type guard", () => {
  // Regenerate is a SWISS-engine operation and must refuse bracket/schedule
  // systems instead of silently overwriting their rounds.
  test("KNOCKOUT: regenerate is rejected, bracket pairings are not rewritten", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, type: "KNOCKOUT" });
    const res = await callPost();
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "regenerateSwissOnly", code: "REGENERATE_SWISS_ONLY" });
    expect(generatePairings).not.toHaveBeenCalled();
    expect(txPairingDeleteMany).not.toHaveBeenCalled();
  });

  test("ROUND_ROBIN (standard): regenerate is rejected — a Berger-schedule round is not Swiss-pairable", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...swissTournament,
      type: "ROUND_ROBIN",
    });
    const res = await callPost();
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("regenerateSwissOnly");
    expect(txPairingDeleteMany).not.toHaveBeenCalled();
  });

  test.each(["WAM", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"])(
    "%s: regenerate is rejected (individual Pairing rows would be written into a non-Swiss / team round)",
    async (type) => {
      tournamentFindUnique.mockResolvedValue({ ...swissTournament, type });
      const res = await callPost();
      expect(res.status).toBe(400);
      expect((res.body as { error: string }).error).toBe("regenerateSwissOnly");
      expect(generatePairings).not.toHaveBeenCalled();
      expect(txPairingDeleteMany).not.toHaveBeenCalled();
    },
  );

  test("the round's STAGE system decides, not tournament.type (a KO stage of a Swiss pipeline is refused)", async () => {
    roundFindUnique.mockResolvedValue({
      id: "round-2",
      roundNumber: 2,
      status: "PAIRED",
      stageId: "stage-ko",
    });
    stageFindUnique.mockResolvedValue({ config: {}, pairingSystem: "KNOCKOUT" });
    const res = await callPost();
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("regenerateSwissOnly");
    expect(txPairingDeleteMany).not.toHaveBeenCalled();
  });

  test("a SWISS stage of the round is allowed even when tournament.type differs", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, type: "ROUND_ROBIN" });
    roundFindUnique.mockResolvedValue({
      id: "round-2",
      roundNumber: 2,
      status: "PAIRED",
      stageId: "stage-swiss",
    });
    stageFindUnique.mockResolvedValue({ config: {}, pairingSystem: "SWISS" });
    const res = await callPost();
    expect(res.status).toBe(200);
    expect(txPairingDeleteMany).toHaveBeenCalledWith({ where: { roundId: "round-2" } });
  });

  test("ROUND_ROBIN in manual mode stays allowed (hand-paired rounds the UI offers to re-pair)", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...swissTournament,
      type: "ROUND_ROBIN",
      rrMode: "manual",
    });
    const res = await callPost();
    expect(res.status).toBe(200);
    expect(txPairingDeleteMany).toHaveBeenCalledWith({ where: { roundId: "round-2" } });
  });
});

describe("RISK-028 — engine input parity with the generate path", () => {
  it(
    "frozen atStart ratings must drive the regenerate input (they drive generate)",
    async () => {
      playerRows = [
        {
          id: "pA",
          active: true,
          ratingNational: 1900, // live rating changed mid-tournament…
          ratingNationalAtStart: 1700, // …but the tournament plays on the freeze
          ratingInternational: 0,
          ratingInternationalAtStart: null,
          clubNumber: null,
        },
        {
          id: "pB",
          active: true,
          ratingNational: 1850,
          ratingNationalAtStart: 1850,
          ratingInternational: 0,
          ratingInternationalAtStart: null,
          clubNumber: null,
        },
      ];
      await callPost();
      const input = generatePairings.mock.calls[0][0] as {
        players: Array<{ id: string; rating: number }>;
      };
      expect(input.players.find((p) => p.id === "pA")?.rating).toBe(1700);
    }
  );

  it(
    "BLANKET_DEFAULT unrated policy must substitute the default rating like generate does",
    async () => {
      tournamentFindUnique.mockResolvedValue({
        ...swissTournament,
        unratedHandling: "BLANKET_DEFAULT",
        unratedDefaultRating: 1400,
      });
      playerRows = [
        {
          id: "pA",
          active: true,
          ratingNational: 0, // unrated
          ratingNationalAtStart: null,
          ratingInternational: 0,
          ratingInternationalAtStart: null,
          clubNumber: null,
        },
        {
          id: "pB",
          active: true,
          ratingNational: 1850,
          ratingNationalAtStart: null,
          ratingInternational: 0,
          ratingInternationalAtStart: null,
          clubNumber: null,
        },
      ];
      await callPost();
      const input = generatePairings.mock.calls[0][0] as {
        players: Array<{ id: string; rating: number }>;
      };
      expect(input.players.find((p) => p.id === "pA")?.rating).toBe(1400);
    }
  );
});

/**
 * Phase 2 of docs/plans/arbiter-flexibility.md: a round with pairings made by
 * hand (a round created with ?manual=1, or edited in the pairing editor) is
 * never replaced silently. A full regenerate answers the acknowledgeable
 * REGENERATE_HAND_MADE_ROUND block; "pair the rest" (keepPaired) keeps the
 * hand-made boards and needs none.
 */
describe("regenerate over pairings made by hand", () => {
  function callPostWith(body: unknown) {
    return import("../route").then(({ POST }) =>
      POST(
        new Request("http://x/api/tournaments/t1/rounds/2/regenerate", {
          method: "POST",
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ id: "t1", roundNumber: "2" }) },
      ) as Promise<{ body: unknown; status: number }>,
    );
  }

  beforeEach(() => {
    roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "PAIRED", pairings: [{ id: "hand" }] });
    // Still there under the round lock.
    txPairingFindFirst.mockResolvedValue({ id: "hand" });
  });

  test("refused without the acknowledgement: nothing replaced, no backup", async () => {
    const res = await callPost();
    expect(res.status).toBe(409);
    const body = res.body as { code: string; block: { overridable: boolean; ack: string } };
    expect(body.code).toBe("REGENERATE_HAND_MADE_ROUND");
    expect(body.block).toMatchObject({ overridable: true, ack: "REGENERATE_HAND_MADE_ROUND" });
    expect(generatePairings).not.toHaveBeenCalled();
    expect(txPairingDeleteMany).not.toHaveBeenCalled();
    const { createAutoBackup } = await import("@/lib/backup");
    expect(createAutoBackup).not.toHaveBeenCalled();
  });

  test("accepted: replaced, backed up and the override audited", async () => {
    const res = await callPostWith({ acknowledge: ["REGENERATE_HAND_MADE_ROUND"] });
    expect(res.status).toBe(200);
    expect(txPairingDeleteMany).toHaveBeenCalledWith({ where: { roundId: "round-2" } });
    const { createAutoBackup } = await import("@/lib/backup");
    expect(createAutoBackup).toHaveBeenCalledWith("t1", "PAIRING_REGENERATED", 2);
    const { logAudit } = await import("@/lib/audit");
    expect(
      vi
        .mocked(logAudit)
        .mock.calls.map(([e]) => e as { type: string; meta?: Record<string, unknown> })
        .filter((e) => e.type === "BLOCK_OVERRIDDEN"),
    ).toEqual([
      expect.objectContaining({ meta: expect.objectContaining({ block: "REGENERATE_HAND_MADE_ROUND", roundNumber: 2 }) }),
    ]);
  });

  test("a manual-mode round robin round made by hand is protected the same way", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, type: "ROUND_ROBIN", rrMode: "manual" });
    const res = await callPost();
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("REGENERATE_HAND_MADE_ROUND");
  });

  test("an automatic round (no hand-made pairing) regenerates as before", async () => {
    roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "PAIRED", pairings: [] });
    txPairingFindFirst.mockResolvedValue(null);
    const res = await callPost();
    expect(res.status).toBe(200);
  });
});

/**
 * Final review, finding 8: `?ack=` is the documented second spelling of an
 * acknowledgement (src/lib/blocks/acks.ts), and the hand-made decision is
 * taken again under the round lock — a pairing placed by hand between the
 * pre-read and the lock must lead to the block, never be replaced silently.
 */
describe("regenerate: ?ack= and the hand-made decision under the round lock", () => {
  function callPostUrl(url: string) {
    return import("../route").then(({ POST }) =>
      POST(new Request(url, { method: "POST" }), {
        params: Promise.resolve({ id: "t1", roundNumber: "2" }),
      }) as Promise<{ body: unknown; status: number }>,
    );
  }

  test("?ack=REGENERATE_HAND_MADE_ROUND accepts the block like the body's acknowledge", async () => {
    roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "PAIRED", pairings: [{ id: "hand" }] });
    txPairingFindFirst.mockResolvedValue({ id: "hand" });
    const res = await callPostUrl(
      "http://x/api/tournaments/t1/rounds/2/regenerate?ack=REGENERATE_HAND_MADE_ROUND",
    );
    expect(res.status).toBe(200);
    expect(txPairingDeleteMany).toHaveBeenCalledWith({ where: { roundId: "round-2" } });
    const { logAudit } = await import("@/lib/audit");
    expect(
      vi.mocked(logAudit).mock.calls.some(([e]) => (e as { type: string }).type === "BLOCK_OVERRIDDEN"),
    ).toBe(true);
  });

  test("a pairing made by hand that arrived before the lock → 409 REGENERATE_HAND_MADE_ROUND, nothing replaced", async () => {
    // The pre-read saw an automatic round; under the lock a hand-made pairing is there.
    roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "PAIRED", pairings: [] });
    txPairingFindFirst.mockResolvedValue({ id: "hand-late" });
    const res = await callPostUrl("http://x/api/tournaments/t1/rounds/2/regenerate");
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("REGENERATE_HAND_MADE_ROUND");
    expect(txPairingDeleteMany).not.toHaveBeenCalled();
    expect(txPairingCreate).not.toHaveBeenCalled();
  });

  test("the same late hand-made pairing with the acknowledgement: replaced and the override audited", async () => {
    roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "PAIRED", pairings: [] });
    txPairingFindFirst.mockResolvedValue({ id: "hand-late" });
    const res = await callPostUrl(
      "http://x/api/tournaments/t1/rounds/2/regenerate?ack=REGENERATE_HAND_MADE_ROUND",
    );
    expect(res.status).toBe(200);
    expect(txPairingDeleteMany).toHaveBeenCalled();
    const { logAudit } = await import("@/lib/audit");
    expect(
      vi
        .mocked(logAudit)
        .mock.calls.map(([e]) => e as { type: string; meta?: Record<string, unknown> })
        .filter((e) => e.type === "BLOCK_OVERRIDDEN"),
    ).toEqual([
      expect.objectContaining({ meta: expect.objectContaining({ block: "REGENERATE_HAND_MADE_ROUND", roundNumber: 2 }) }),
    ]);
  });

  test("a hand-made pairing removed before the lock: no override is audited", async () => {
    roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "PAIRED", pairings: [{ id: "hand" }] });
    txPairingFindFirst.mockResolvedValue(null);
    const res = await callPostUrl(
      "http://x/api/tournaments/t1/rounds/2/regenerate?ack=REGENERATE_HAND_MADE_ROUND",
    );
    expect(res.status).toBe(200);
    const { logAudit } = await import("@/lib/audit");
    expect(
      vi.mocked(logAudit).mock.calls.some(([e]) => (e as { type: string }).type === "BLOCK_OVERRIDDEN"),
    ).toBe(false);
  });
});

/**
 * Final review, finding 2: the unfinished earlier round is game history too.
 * `db.round.findMany` is answered from a small round table filtered like
 * Prisma would (status / roundNumber), so the test does not pin the query.
 */
type FakeRound = { roundNumber: number; status: string; pairings: { whitePlayerId: string; blackPlayerId: string | null; result: string }[] };
function matchesStatus(status: string, filter: unknown): boolean {
  if (filter === undefined) return true;
  if (typeof filter === "string") return status === filter;
  const f = filter as { not?: string; in?: string[]; notIn?: string[] };
  if (f.not !== undefined && status === f.not) return false;
  if (f.in && !f.in.includes(status)) return false;
  if (f.notIn && f.notIn.includes(status)) return false;
  return true;
}
function answerRoundsFrom(table: FakeRound[]) {
  return async (args: { where?: { status?: unknown; roundNumber?: { lt?: number } } }) =>
    table
      .filter((r) => matchesStatus(r.status, args?.where?.status))
      .filter((r) => args?.where?.roundNumber?.lt === undefined || r.roundNumber < args.where.roundNumber.lt)
      .sort((a, b) => a.roundNumber - b.roundNumber);
}

describe("full regenerate: an unfinished earlier round is game history", () => {
  test("round 2 still in progress reaches the engine, its open game as played 0–0", async () => {
    roundFindUnique.mockResolvedValue({ id: "round-3", roundNumber: 3, status: "PAIRED", pairings: [] });
    roundFindMany.mockImplementation(
      answerRoundsFrom([
        { roundNumber: 1, status: "COMPLETED", pairings: [{ whitePlayerId: "pA", blackPlayerId: "pB", result: "WHITE_WIN" }] },
        { roundNumber: 2, status: "IN_PROGRESS", pairings: [{ whitePlayerId: "pB", blackPlayerId: "pA", result: "NOT_PLAYED" }] },
        { roundNumber: 3, status: "PAIRED", pairings: [] },
      ]),
    );
    const { POST } = await import("../route");
    const res = (await POST(new Request("http://x/api/tournaments/t1/rounds/3/regenerate", { method: "POST" }), {
      params: Promise.resolve({ id: "t1", roundNumber: "3" }),
    })) as unknown as { status: number };
    expect(res.status).toBe(200);
    const input = generatePairings.mock.calls[0][0] as { gameHistory: { white: string; black: string; result: number; blackScore?: number }[][] };
    expect(input.gameHistory).toHaveLength(2);
    expect(input.gameHistory[1]).toEqual([{ white: "pB", black: "pA", result: 0, blackScore: 0 }]);
  });
});
