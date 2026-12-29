/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach, type Mock } from "vitest";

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

const stageFindMany = vi.fn();
const stageUpdate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    stage: {
      findMany: (...a: unknown[]) => stageFindMany(...a),
      update: (...a: unknown[]) => stageUpdate(...a),
    },
    round: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn(),
    },
    tournament: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    pairing: {
      create: vi.fn(),
      // Prior KO pairings for the rematch colour balance (knockout-individual.ts).
      findMany: vi.fn().mockResolvedValue([]),
    },
    player: {
      findMany: vi.fn(),
    },
    team: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(() => (key: string) => key),
}));

vi.mock("@/lib/backup", () => ({
  createAutoBackup: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/notify/round-published", () => ({
  notifyRoundPublished: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

vi.mock("@/lib/pairing/rating-snapshot", () => ({
  snapshotTournamentRatings: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/pairing/preflight-sort-check", () => ({
  checkPairingOrder: vi.fn().mockResolvedValue(null),
}));

import { db } from "@/lib/db";
import { generationQueryRaw, wireStageMirror } from "./helpers/stage-mock";
import { requireTournamentAccess } from "@/lib/auth-helpers";

const mockRoundFindFirst = vi.mocked(db.round.findFirst) as unknown as Mock;
const mockRoundFindUnique = vi.mocked(db.round.findUnique) as unknown as Mock;
const mockRoundCreate = vi.mocked(db.round.create);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockPlayerFindMany = vi.mocked(db.player.findMany);
const mockPairingCreate = vi.mocked(db.pairing.create);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);

const params = Promise.resolve({ id: "t1" });

function makeRequest(): Request {
  return {
    json: () => Promise.resolve({}),
    url: "https://test/api/tournaments/t1/rounds",
  } as Request;
}

interface ChainRoundFixture {
  id: string;
  roundNumber: number;
  tournamentId: string;
  status: string;
  koBracketType: string | null;
  koTiebreakStage: string | null;
  koParentRoundNumber: number | null;
  koRoundIndex: number | null;
  koManualResolutions: unknown;
  pairings: Array<{
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: string;
    koBracketSlot: number | null;
    koMatchNumber: number;
    boardNumber: number;
  }>;
}

/**
 * Build a Prisma findFirst mock that interprets the where clause to route
 * to the correct fixture.
 */
function makeRoundFindFirstMock(opts: {
  parent: ChainRoundFixture | null;
  chainTail: ChainRoundFixture | null;
  childrenByParent: Map<number, ChainRoundFixture | null>;
}) {
  return async (args?: unknown) => {
    const a = args as
      | {
          where?: {
            koParentRoundNumber?: number;
            status?: unknown;
            koBracketType?: string;
          };
        }
      | undefined;
    if (!a?.where) return opts.chainTail as never;
    // status: { notIn: [...] } — incomplete-round check
    if (
      a.where.status &&
      typeof a.where.status === "object" &&
      "notIn" in (a.where.status as object)
    ) {
      return null;
    }
    // status: { not: "PENDING" } — lastPairedRound for nextRoundNumber calc
    if (
      a.where.status &&
      typeof a.where.status === "object" &&
      "not" in (a.where.status as object)
    ) {
      return opts.chainTail as never;
    }
    // koParentRoundNumber set — forward walk for tiebreak children
    if (a.where.koParentRoundNumber !== undefined) {
      return (opts.childrenByParent.get(a.where.koParentRoundNumber) ?? null) as never;
    }
    // status: COMPLETED, koBracketType: WINNER — chain tail
    if (a.where.status === "COMPLETED" && a.where.koBracketType === "WINNER") {
      return opts.chainTail as never;
    }
    return null;
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  wireStageMirror(stageFindMany, mockTournamentFindUnique);
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    const tx = {
      // The Tournament step (markStageActive) of every knockout round,
      // the tiebreak sub-round and the next round included (src/lib/rounds/lock.ts).
      $queryRaw: generationQueryRaw(mockTournamentFindUnique as unknown as Mock),
      // Step P of persistGeneratedRound: a leftover PENDING round of the
      // planned number is discarded first (persist-round.ts).
      round: { create: mockRoundCreate, deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      // The plan's rows are written with createMany (plan.ts); each row is
      // counted as one pairing.create so the assertions read per pairing.
      pairing: {
        create: mockPairingCreate,
        createMany: vi.fn(async ({ data }: { data: unknown[] }) => {
          for (const row of data) await mockPairingCreate({ data: row } as never);
          return { count: data.length };
        }),
      },
      stage: { update: stageUpdate },
      tournament: {
        update: vi.fn().mockResolvedValue({}),
      },
    };
    return (cb as (tx: unknown) => unknown)(tx);
  });
  mockPairingCreate.mockResolvedValue({} as never);
  // Default: 4 active players for KO tournaments.
  mockPlayerFindMany.mockResolvedValue([
    { id: "pA", startingRank: 1, ratingNational: 2000, ratingInternational: 2000, ratingNationalAtStart: null, ratingInternationalAtStart: null, name: "A" },
    { id: "pB", startingRank: 2, ratingNational: 1900, ratingInternational: 1900, ratingNationalAtStart: null, ratingInternationalAtStart: null, name: "B" },
    { id: "pC", startingRank: 3, ratingNational: 1800, ratingInternational: 1800, ratingNationalAtStart: null, ratingInternationalAtStart: null, name: "C" },
    { id: "pD", startingRank: 4, ratingNational: 1700, ratingInternational: 1700, ratingNationalAtStart: null, ratingInternationalAtStart: null, name: "D" },
  ] as never);
});

describe("POST /api/tournaments/[id]/rounds — KNOCKOUT auto-tiebreak round", () => {
  async function callPost() {
    const { POST } = await import("../route");
    return POST(makeRequest(), { params }) as Promise<{
      body: unknown;
      status: number;
    }>;
  }

  test("FIDE_FULL: tied parent round → creates a RAPID tiebreak round (2 games per slot)", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT",
      status: "IN_PROGRESS",
      koGamesPerMatch: 5,
      koTiebreakPolicy: "FIDE_FULL",
      koSeedingMethod: "BY_RATING",
      koThirdPlaceMatch: false,
      koBracketFormat: "SINGLE_ELIMINATION",
      sortingDisplay: "NAT_THEN_INT_RATING",
      pointsForBye: 1,
      rounds: 99,
    } as never);

    const parentRound: ChainRoundFixture = {
      id: "r1",
      roundNumber: 1,
      tournamentId: "t1",
      status: "COMPLETED",
      koBracketType: "WINNER",
      koTiebreakStage: null,
      koParentRoundNumber: null,
      koRoundIndex: 0,
      koManualResolutions: null,
      pairings: [
        ...Array.from({ length: 5 }, (_, i) => ({
          whitePlayerId: "pA",
          blackPlayerId: "pB",
          result: "DRAW",
          koBracketSlot: 1,
          koMatchNumber: i + 1,
          boardNumber: 1,
        })),
        ...Array.from({ length: 5 }, (_, i) => ({
          whitePlayerId: "pC",
          blackPlayerId: "pD",
          result: "DRAW",
          koBracketSlot: 2,
          koMatchNumber: i + 1,
          boardNumber: 2,
        })),
      ],
    };

    mockRoundFindFirst.mockImplementation(
      makeRoundFindFirstMock({
        parent: parentRound,
        chainTail: parentRound,
        childrenByParent: new Map(),
      }),
    );
    mockRoundFindUnique.mockResolvedValue(parentRound as never);
    mockRoundCreate.mockResolvedValue({
      id: "r2",
      roundNumber: 2,
      status: "PAIRED",
      tournamentId: "t1",
      koBracketType: "WINNER",
      koTiebreakStage: "RAPID",
      koParentRoundNumber: 1,
      koRoundIndex: 0,
    } as never);

    const res = await callPost();

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      tiebreakRoundCreated: true,
      stage: "RAPID",
      gamesPerMatch: 2,
      koTiebreakStage: "RAPID",
      koParentRoundNumber: 1,
    });
    // 2 tied slots × 2 games = 4 pairings
    expect(mockPairingCreate).toHaveBeenCalledTimes(4);
    expect(mockRoundCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        koTiebreakStage: "RAPID",
        koParentRoundNumber: 1,
        status: "PAIRED",
      }),
    });
  });

  test("MANUAL policy: tied parent → returns 400 with tiedMatches (no auto-tiebreak)", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT",
      status: "IN_PROGRESS",
      koGamesPerMatch: 1,
      koTiebreakPolicy: "MANUAL",
      koSeedingMethod: "BY_RATING",
      koBracketFormat: "SINGLE_ELIMINATION",
      koThirdPlaceMatch: false,
      sortingDisplay: "NAT_THEN_INT_RATING",
      pointsForBye: 1,
      rounds: 99,
    } as never);

    const parentRound: ChainRoundFixture = {
      id: "r1",
      roundNumber: 1,
      tournamentId: "t1",
      status: "COMPLETED",
      koBracketType: "WINNER",
      koTiebreakStage: null,
      koParentRoundNumber: null,
      koRoundIndex: 0,
      koManualResolutions: null,
      pairings: [
        {
          whitePlayerId: "pA",
          blackPlayerId: "pB",
          result: "DRAW",
          koBracketSlot: 1,
          koMatchNumber: 1,
          boardNumber: 1,
        },
        {
          whitePlayerId: "pC",
          blackPlayerId: "pD",
          result: "WHITE_WIN",
          koBracketSlot: 2,
          koMatchNumber: 1,
          boardNumber: 2,
        },
      ],
    };

    mockRoundFindFirst.mockImplementation(
      makeRoundFindFirstMock({
        parent: parentRound,
        chainTail: parentRound,
        childrenByParent: new Map(),
      }),
    );
    mockRoundFindUnique.mockResolvedValue(parentRound as never);

    const res = await callPost();

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "KO_MATCH_TIED",
      error: "koMatchTiedNeedsResolution",
      tiedMatches: expect.arrayContaining([
        expect.objectContaining({
          slotNumber: 1,
          whitePlayerId: "pA",
          blackPlayerId: "pB",
        }),
      ]),
    });
    expect(mockRoundCreate).not.toHaveBeenCalled();
  });

  test("BLITZ_ARMAGEDDON: parent tied → BLITZ created → BLITZ tied → escalates to ARMAGEDDON", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT",
      status: "IN_PROGRESS",
      koGamesPerMatch: 1,
      koTiebreakPolicy: "BLITZ_ARMAGEDDON",
      koSeedingMethod: "BY_RATING",
      koBracketFormat: "SINGLE_ELIMINATION",
      koThirdPlaceMatch: false,
      sortingDisplay: "NAT_THEN_INT_RATING",
      pointsForBye: 1,
      rounds: 99,
    } as never);

    const parentRound: ChainRoundFixture = {
      id: "r1",
      roundNumber: 1,
      tournamentId: "t1",
      status: "COMPLETED",
      koBracketType: "WINNER",
      koTiebreakStage: null,
      koParentRoundNumber: null,
      koRoundIndex: 0,
      koManualResolutions: null,
      pairings: [
        {
          whitePlayerId: "pA",
          blackPlayerId: "pB",
          result: "DRAW",
          koBracketSlot: 1,
          koMatchNumber: 1,
          boardNumber: 1,
        },
      ],
    };
    const blitzChild: ChainRoundFixture = {
      id: "r2",
      roundNumber: 2,
      tournamentId: "t1",
      status: "COMPLETED",
      koBracketType: "WINNER",
      koTiebreakStage: "BLITZ",
      koParentRoundNumber: 1,
      koRoundIndex: 0,
      koManualResolutions: null,
      pairings: [
        {
          whitePlayerId: "pA",
          blackPlayerId: "pB",
          result: "WHITE_WIN",
          koBracketSlot: 1,
          koMatchNumber: 1,
          boardNumber: 1,
        },
        {
          whitePlayerId: "pB",
          blackPlayerId: "pA",
          result: "WHITE_WIN",
          koBracketSlot: 1,
          koMatchNumber: 2,
          boardNumber: 1,
        },
      ],
    };

    mockRoundFindFirst.mockImplementation(
      makeRoundFindFirstMock({
        parent: parentRound,
        chainTail: blitzChild,
        childrenByParent: new Map([[1, blitzChild]]),
      }),
    );
    mockRoundFindUnique.mockImplementation(async (args?: unknown) => {
      const a = args as
        | { where?: { tournamentId_roundNumber?: { roundNumber: number } } }
        | undefined;
      const rn = a?.where?.tournamentId_roundNumber?.roundNumber;
      if (rn === 1) return parentRound as never;
      if (rn === 2) return blitzChild as never;
      return null as never;
    });
    mockRoundCreate.mockResolvedValue({
      id: "r3",
      roundNumber: 3,
      status: "PAIRED",
      tournamentId: "t1",
      koBracketType: "WINNER",
      koTiebreakStage: "ARMAGEDDON",
      koParentRoundNumber: 2,
      koRoundIndex: 0,
    } as never);

    const res = await callPost();

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      tiebreakRoundCreated: true,
      stage: "ARMAGEDDON",
      gamesPerMatch: 1,
      koTiebreakStage: "ARMAGEDDON",
      koParentRoundNumber: 2,
    });
    // 1 tied slot × 1 game = 1 pairing
    expect(mockPairingCreate).toHaveBeenCalledTimes(1);
  });

  test("decisive child round (rapid resolves the tie) → next regular round advanced normally", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT",
      status: "IN_PROGRESS",
      koGamesPerMatch: 5,
      koTiebreakPolicy: "FIDE_FULL",
      koSeedingMethod: "BY_RATING",
      koBracketFormat: "SINGLE_ELIMINATION",
      koThirdPlaceMatch: false,
      sortingDisplay: "NAT_THEN_INT_RATING",
      pointsForBye: 1,
      rounds: 99,
    } as never);

    const parentRound: ChainRoundFixture = {
      id: "r1",
      roundNumber: 1,
      tournamentId: "t1",
      status: "COMPLETED",
      koBracketType: "WINNER",
      koTiebreakStage: null,
      koParentRoundNumber: null,
      koRoundIndex: 0,
      koManualResolutions: null,
      pairings: [
        ...Array.from({ length: 5 }, (_, i) => ({
          whitePlayerId: "pA",
          blackPlayerId: "pB",
          result: "DRAW",
          koBracketSlot: 1,
          koMatchNumber: i + 1,
          boardNumber: 1,
        })),
        ...Array.from({ length: 5 }, (_, i) => ({
          whitePlayerId: "pC",
          blackPlayerId: "pD",
          result: "WHITE_WIN",
          koBracketSlot: 2,
          koMatchNumber: i + 1,
          boardNumber: 2,
        })),
      ],
    };
    const rapidChild: ChainRoundFixture = {
      id: "r2",
      roundNumber: 2,
      tournamentId: "t1",
      status: "COMPLETED",
      koBracketType: "WINNER",
      koTiebreakStage: "RAPID",
      koParentRoundNumber: 1,
      koRoundIndex: 0,
      koManualResolutions: null,
      pairings: [
        {
          whitePlayerId: "pA",
          blackPlayerId: "pB",
          result: "WHITE_WIN",
          koBracketSlot: 1,
          koMatchNumber: 1,
          boardNumber: 1,
        },
        {
          whitePlayerId: "pB",
          blackPlayerId: "pA",
          result: "BLACK_WIN",
          koBracketSlot: 1,
          koMatchNumber: 2,
          boardNumber: 1,
        },
      ],
    };

    mockRoundFindFirst.mockImplementation(
      makeRoundFindFirstMock({
        parent: parentRound,
        chainTail: rapidChild,
        childrenByParent: new Map([[1, rapidChild]]),
      }),
    );
    mockRoundFindUnique.mockImplementation(async (args?: unknown) => {
      const a = args as
        | { where?: { tournamentId_roundNumber?: { roundNumber: number } } }
        | undefined;
      const rn = a?.where?.tournamentId_roundNumber?.roundNumber;
      if (rn === 1) return parentRound as never;
      if (rn === 2) return rapidChild as never;
      return null as never;
    });
    mockRoundCreate.mockResolvedValue({
      id: "r3",
      roundNumber: 3,
      status: "PAIRED",
      tournamentId: "t1",
      koBracketType: "WINNER",
      koTiebreakStage: null,
      koParentRoundNumber: null,
      koRoundIndex: 1,
    } as never);

    const res = await callPost();

    expect(res.status).toBe(201);
    // Should NOT be a tiebreak round — regular advancement
    expect(res.body).not.toMatchObject({ tiebreakRoundCreated: true });
  });

  test("canonical color-flip case: 5 games 1-0, 1-0, ½-½, ½-½, ½-½ alternating → tied → tiebreak round (per-PLAYER aggregation)", async () => {
    // The original bug: per-color aggregation summed white-side wins
    // across the whole match and concluded 3.5-1.5 (decided), so a
    // tied match was wrongly advanced. Per-PLAYER aggregation correctly
    // sees pA 2.5, pB 2.5 → tied → tiebreak.
    mockTournamentFindUnique.mockResolvedValue({
      id: "t1",
      type: "KNOCKOUT",
      status: "IN_PROGRESS",
      koGamesPerMatch: 5,
      koTiebreakPolicy: "FIDE_FULL",
      koSeedingMethod: "BY_RATING",
      koThirdPlaceMatch: false,
      koBracketFormat: "SINGLE_ELIMINATION",
      sortingDisplay: "NAT_THEN_INT_RATING",
      pointsForBye: 1,
      rounds: 99,
    } as never);

    const parentRound: ChainRoundFixture = {
      id: "r1",
      roundNumber: 1,
      tournamentId: "t1",
      status: "COMPLETED",
      koBracketType: "WINNER",
      koTiebreakStage: null,
      koParentRoundNumber: null,
      koRoundIndex: 0,
      koManualResolutions: null,
      pairings: [
        // slot 1: pA vs pB, alternating colors per game
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "WHITE_WIN", koBracketSlot: 1, koMatchNumber: 1, boardNumber: 1 },
        { whitePlayerId: "pB", blackPlayerId: "pA", result: "WHITE_WIN", koBracketSlot: 1, koMatchNumber: 2, boardNumber: 1 },
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "DRAW", koBracketSlot: 1, koMatchNumber: 3, boardNumber: 1 },
        { whitePlayerId: "pB", blackPlayerId: "pA", result: "DRAW", koBracketSlot: 1, koMatchNumber: 4, boardNumber: 1 },
        { whitePlayerId: "pA", blackPlayerId: "pB", result: "DRAW", koBracketSlot: 1, koMatchNumber: 5, boardNumber: 1 },
        // slot 2: pC sweeps pD 3-0 across alternating colors → decided
        { whitePlayerId: "pC", blackPlayerId: "pD", result: "WHITE_WIN", koBracketSlot: 2, koMatchNumber: 1, boardNumber: 2 },
        { whitePlayerId: "pD", blackPlayerId: "pC", result: "BLACK_WIN", koBracketSlot: 2, koMatchNumber: 2, boardNumber: 2 },
        { whitePlayerId: "pC", blackPlayerId: "pD", result: "WHITE_WIN", koBracketSlot: 2, koMatchNumber: 3, boardNumber: 2 },
        { whitePlayerId: "pD", blackPlayerId: "pC", result: "NOT_PLAYED", koBracketSlot: 2, koMatchNumber: 4, boardNumber: 2 },
        { whitePlayerId: "pC", blackPlayerId: "pD", result: "NOT_PLAYED", koBracketSlot: 2, koMatchNumber: 5, boardNumber: 2 },
      ],
    };

    mockRoundFindFirst.mockImplementation(
      makeRoundFindFirstMock({
        parent: parentRound,
        chainTail: parentRound,
        childrenByParent: new Map(),
      }),
    );
    mockRoundFindUnique.mockResolvedValue(parentRound as never);
    mockRoundCreate.mockResolvedValue({
      id: "r2",
      roundNumber: 2,
      status: "PAIRED",
      tournamentId: "t1",
      koBracketType: "WINNER",
      koTiebreakStage: "RAPID",
      koParentRoundNumber: 1,
      koRoundIndex: 0,
    } as never);

    const res = await callPost();

    expect(res.status).toBe(201);
    // Slot 1 was tied per-player (2.5-2.5) — RAPID tiebreak generated.
    // Slot 2 was decided (3-0 pC) — NOT included in the tiebreak round.
    expect(res.body).toMatchObject({
      tiebreakRoundCreated: true,
      stage: "RAPID",
      gamesPerMatch: 2,
    });
    // Only slot 1 needs a tiebreak: 1 slot × 2 RAPID games = 2 pairings.
    expect(mockPairingCreate).toHaveBeenCalledTimes(2);
  });
});
