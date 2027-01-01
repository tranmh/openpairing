/**
 * Manual escape hatch: POST /rounds?manual=1 for a SWISS tournament.
 *
 * When no legal automatic pairing exists (e.g. only a few active players
 * remain late in the event and they have all already met), the arbiter must
 * still be able to create the round and pair it by hand. The manual path skips
 * the engine entirely and seeds one bye row per active player, marked
 * isManual, ordered by starting rank. Excluded players still receive their
 * announced (requested) bye. A single remaining active player is allowed.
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

function player(id: string, rating: number, active = true) {
  return {
    id,
    name: id,
    active,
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
    rounds: 9,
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

  // No incomplete rounds; last paired round is 7 → nextRoundNumber = 8.
  roundFindFirst.mockImplementation(async (args: unknown) => {
    const where = (args as { where: Record<string, unknown> }).where;
    if (where.status === "PENDING") return null; // no placeholder
    if (
      typeof where.status === "object" &&
      where.status !== null &&
      "notIn" in (where.status as object)
    ) {
      return null; // no incomplete round
    }
    return { roundNumber: 7 }; // last non-PENDING round
  });
  roundFindMany.mockResolvedValue([]);
  excludedRoundFindMany.mockResolvedValue([]);
  playerFindMany.mockResolvedValue([
    player("pA", 1900),
    player("pB", 1850),
    player("pC", 1800),
  ]);
  forbiddenPairFindMany.mockResolvedValue([]);

  txRoundCreate.mockResolvedValue({
    id: "round-8",
    roundNumber: 8,
    status: "PAIRED",
  });
  txPairingCreate.mockResolvedValue({ id: "pairing-x" });

  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb(withCreateMany({
      // The Tournament-row lock of markStageActive (generation's Tournament step).
      $queryRaw: generationQueryRaw(tournamentFindUnique),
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

  roundFindUnique.mockResolvedValue({
    id: "round-8",
    roundNumber: 8,
    status: "PAIRED",
    pairings: [],
  });
});

function callPost(query: string) {
  return import("../route").then(({ POST }) =>
    POST(
      new Request(`http://x/api/tournaments/t1/rounds${query}`, { method: "POST" }),
      { params: Promise.resolve({ id: "t1" }) }
    ) as Promise<{ body: unknown; status: number }>
  );
}

describe("POST /api/tournaments/[id]/rounds?manual=1 — Swiss manual round", () => {
  test("skips the engine and seeds one isManual bye row per active player", async () => {
    const res = await callPost("?manual=1");
    expect(res.status).toBe(201);

    expect(generatePairings).not.toHaveBeenCalled();

    const created = txPairingCreate.mock.calls.map(
      (c) => (c[0] as { data: Record<string, unknown> }).data
    );
    expect(created).toHaveLength(3);
    expect(created.map((d) => d.whitePlayerId)).toEqual(["pA", "pB", "pC"]);
    for (const d of created) {
      expect(d.blackPlayerId).toBeNull();
      expect(d.isManual).toBe(true);
      expect(d.result).toBe("BYE"); // pointsForBye = 1
      expect(d.roundId).toBe("round-8");
    }
    // Board numbers are 1..N in starting-rank order.
    expect(created.map((d) => d.boardNumber)).toEqual([1, 2, 3]);
  });

  test("creates the round as PAIRED with the next round number", async () => {
    await callPost("?manual=1");
    expect(txRoundCreate).toHaveBeenCalledTimes(1);
    const createArgs = txRoundCreate.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(createArgs.data).toMatchObject({
      roundNumber: 8,
      status: "PAIRED",
      tournamentId: "t1",
    });
  });

  test("allows a single remaining active player (just a bye), unlike the engine path", async () => {
    playerFindMany.mockResolvedValue([player("pA", 1900)]);
    const res = await callPost("?manual=1");
    expect(res.status).toBe(201);
    expect(generatePairings).not.toHaveBeenCalled();
    const created = txPairingCreate.mock.calls.map(
      (c) => (c[0] as { data: Record<string, unknown> }).data
    );
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ whitePlayerId: "pA", isManual: true });
  });

  test("rejects when there are zero active players", async () => {
    playerFindMany.mockResolvedValue([player("pX", 1500, false)]);
    const res = await callPost("?manual=1");
    expect(res.status).toBe(409);
    expect((res.body as { block: { code: string } }).block.code).toBe("NOT_ENOUGH_PARTICIPANTS");
    expect(txRoundCreate).not.toHaveBeenCalled();
  });

  test("the non-manual path still runs the engine and surfaces its failure as the ENGINE_FAILED block", async () => {
    generatePairings.mockRejectedValue(new Error("no valid pairing"));
    const res = await callPost("");
    expect(res.status).toBe(409);
    // The block offers this very manual round as the way out.
    expect((res.body as { block: { workarounds: { id: string }[] } }).block.workarounds[0].id).toBe(
      "pairManually",
    );
    expect(generatePairings).toHaveBeenCalledTimes(1);
    expect((res.body as { error: string }).error).toBe("no valid pairing");
    // No round was created on the failed engine path.
    expect(txRoundCreate).not.toHaveBeenCalled();
  });
});
