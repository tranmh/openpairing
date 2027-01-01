/**
 * Player-requested byes through the NORMAL Swiss generation path.
 *
 * A bye request for a not-yet-generated round is stored as an APPROVED
 * ExcludedRound attached to a PENDING placeholder Round. When the arbiter
 * generates that round, the generator must (a) give the requested bye and
 * (b) NOT erase the ExcludedRound history — the placeholder must be reused
 * (PENDING → PAIRED) instead of deleted, because deleting the Round
 * cascade-deletes every attached ExcludedRound row.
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
vi.mock("@/lib/backup", () => ({
  createAutoBackup: vi.fn(),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/notify/round-published", () => ({
  notifyRoundPublished: vi.fn(async () => undefined),
}));
vi.mock("@/lib/pairing/pairing-controls", () => ({
  buildPairingControls: vi.fn(() => ({})),
}));
vi.mock("@/lib/pairing/preflight-validation", () => ({
  validatePairingInput: vi.fn(() => null),
  formatPreflightError: vi.fn(() => ({ error: "preflight" })),
}));
vi.mock("@/lib/pairing/preflight-sort-check", () => ({
  checkPairingOrder: vi.fn(async () => null),
}));
vi.mock("@/lib/pairing/rating-snapshot", async (importOriginal) => ({
  // converter.ts also imports effectiveRating from this module — keep the
  // real implementation, only the DB-writing snapshot is stubbed.
  ...(await importOriginal<typeof import("@/lib/pairing/rating-snapshot")>()),
  snapshotTournamentRatings: vi.fn(async () => undefined),
}));

const generatePairings = vi.fn();
vi.mock("@/lib/pairing/engine", () => ({
  getPairingEngine: vi.fn(() => ({ generatePairings })),
}));

const tournamentFindUnique = vi.fn();
const roundFindFirst = vi.fn();
const roundFindMany = vi.fn();
const roundFindUnique = vi.fn();
const excludedRoundFindMany = vi.fn();
const playerFindMany = vi.fn();
const forbiddenPairFindMany = vi.fn();
const transaction = vi.fn();

// tx-scoped mocks
const txRoundDeleteMany = vi.fn();
const txRoundUpdate = vi.fn();
const txRoundCreate = vi.fn();
const txPairingCreate = vi.fn();
const txPairingDeleteMany = vi.fn();
const txTournamentUpdate = vi.fn();

const stageFindMany = vi.fn();
const stageUpdate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    stage: {
      findMany: (...a: unknown[]) => stageFindMany(...a),
      update: (...a: unknown[]) => stageUpdate(...a),
    },
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    round: {
      findFirst: (...a: unknown[]) => roundFindFirst(...a),
      findMany: (...a: unknown[]) => roundFindMany(...a),
      findUnique: (...a: unknown[]) => roundFindUnique(...a),
    },
    excludedRound: { findMany: (...a: unknown[]) => excludedRoundFindMany(...a) },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    forbiddenPair: { findMany: (...a: unknown[]) => forbiddenPairFindMany(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { wireStageMirror, generationQueryRaw } from "./helpers/stage-mock";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { withCreateMany } from "@/test/create-many-adapter";

const mockAuth = vi.mocked(requireTournamentAccess);

const PENDING_ROUND_ID = "pending-placeholder-r1";

function player(id: string, rating: number) {
  return {
    id,
    name: id,
    active: true,
    ratingNational: rating,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    clubNumber: null,
    startingRank: null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  wireStageMirror(stageFindMany, tournamentFindUnique);
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);

  tournamentFindUnique.mockResolvedValue({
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
    unratedDefaultRating: null,
    fideRatingType: "STANDARD",
  });

  // round.findFirst is called for: (1) incomplete-round check, (2) last
  // non-PENDING round, (3) PENDING placeholder for the next round number.
  roundFindFirst.mockImplementation(async (args: unknown) => {
    const where = (args as { where: Record<string, unknown> }).where;
    if (where.status === "PENDING") {
      return { id: PENDING_ROUND_ID };
    }
    return null; // no incomplete rounds, no prior rounds → nextRoundNumber = 1
  });
  roundFindMany.mockResolvedValue([]); // no completed rounds / no prior results
  excludedRoundFindMany.mockResolvedValue([{ playerId: "pZ" }]);
  playerFindMany.mockResolvedValue([
    player("pA", 1900),
    player("pB", 1850),
    player("pZ", 1700),
  ]);
  forbiddenPairFindMany.mockResolvedValue([]);
  generatePairings.mockResolvedValue({
    pairings: [{ white: "pA", black: "pB" }],
    byes: [],
  });

  txRoundUpdate.mockResolvedValue({
    id: PENDING_ROUND_ID,
    roundNumber: 1,
    status: "PAIRED",
  });
  txRoundCreate.mockResolvedValue({
    id: "round-created-fresh",
    roundNumber: 1,
    status: "PAIRED",
  });
  txPairingCreate.mockResolvedValue({ id: "pairing-x" });

  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb(withCreateMany({
      // The participant re-read of round-1 generation (markStageActive, R2)
      // answers what the prelude snapshot read.
      player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
      // The reused PENDING placeholder's round lock (it still exists).
      // The placeholder lock (PENDING) and the Tournament-row lock of markStageActive.
      $queryRaw: generationQueryRaw(tournamentFindUnique, [{ status: "PENDING" }]),
      stage: { update: stageUpdate },
      round: {
        deleteMany: txRoundDeleteMany,
        update: txRoundUpdate,
        create: txRoundCreate,
        findFirst: roundFindFirst,
      },
      pairing: { create: txPairingCreate, deleteMany: txPairingDeleteMany, count: vi.fn(async () => 0) },
      tournament: { update: txTournamentUpdate },
    }))
  );

  // post-transaction re-read for the response payload
  roundFindUnique.mockResolvedValue({
    id: PENDING_ROUND_ID,
    roundNumber: 1,
    status: "PAIRED",
    pairings: [],
  });
});

async function callPost() {
  const { POST } = await import("../route");
  return POST(new Request("http://x/api/tournaments/t1/rounds?force=1", { method: "POST" }), {
    params: Promise.resolve({ id: "t1" }),
  }) as Promise<{ body: unknown; status: number }>;
}

describe("POST /api/tournaments/[id]/rounds — Swiss generation with player bye requests", () => {
  test("gives the requested bye: excluded player gets a HALF_POINT_BYE pairing, engine never sees them", async () => {
    const res = await callPost();
    expect(res.status).toBe(201);

    // Engine input must not contain pZ as a pairable player
    expect(generatePairings).toHaveBeenCalledTimes(1);
    const input = generatePairings.mock.calls[0][0] as {
      players: Array<{ id: string; withdrawn?: boolean }>;
    };
    const pZ = input.players.find((p) => p.id === "pZ");
    expect(pZ?.withdrawn).toBe(true);

    // A requested-bye pairing row is written for pZ on the (reused) round
    const created = txPairingCreate.mock.calls.map((c) => (c[0] as { data: Record<string, unknown> }).data);
    const byeRow = created.find((d) => d.whitePlayerId === "pZ");
    expect(byeRow).toBeDefined();
    expect(byeRow!.blackPlayerId).toBeNull();
    expect(byeRow!.result).toBe("HALF_POINT_BYE");
    expect(byeRow!.roundId).toBe(PENDING_ROUND_ID);
  });

  test("preserves ExcludedRound history: reuses the PENDING placeholder round instead of deleting it", async () => {
    await callPost();

    // Deleting the placeholder cascade-deletes its ExcludedRound rows —
    // the round must be flipped PENDING → PAIRED in place instead.
    expect(txRoundDeleteMany).not.toHaveBeenCalled();
    expect(txRoundCreate).not.toHaveBeenCalled();
    expect(txRoundUpdate).toHaveBeenCalledTimes(1);
    const updateArgs = txRoundUpdate.mock.calls[0][0] as {
      where: { id: string };
      data: { status: string };
    };
    expect(updateArgs.where).toEqual({ id: PENDING_ROUND_ID });
    expect(updateArgs.data).toMatchObject({ status: "PAIRED" });
  });

  test("reads only AUTO/APPROVED exclusions for pairing (PENDING/REJECTED requests do not pair out)", async () => {
    await callPost();

    expect(excludedRoundFindMany).toHaveBeenCalledTimes(1);
    const where = (excludedRoundFindMany.mock.calls[0][0] as { where: Record<string, unknown> }).where;
    expect(where.roundId).toBe(PENDING_ROUND_ID);
    expect(where.status).toEqual({ in: ["AUTO", "APPROVED"] });
  });

  test("creates a fresh round normally when no PENDING placeholder exists", async () => {
    roundFindFirst.mockResolvedValue(null); // no placeholder at all
    excludedRoundFindMany.mockResolvedValue([]);

    const res = await callPost();
    expect(res.status).toBe(201);

    expect(txRoundUpdate).not.toHaveBeenCalled();
    expect(txRoundCreate).toHaveBeenCalledTimes(1);
    const createArgs = txRoundCreate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(createArgs.data).toMatchObject({
      roundNumber: 1,
      status: "PAIRED",
      tournamentId: "t1",
    });
  });
});
