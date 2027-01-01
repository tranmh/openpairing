/**
 * KNOCKOUT (individual, single-elimination) branch of POST /rounds — R1
 * bracket creation, winner advancement, tiebreak cascade, manual resolutions,
 * third-place match, completion — plus the KNOCKOUT_TEAM double-elimination
 * ban. The pure knockout library is deeply tested (Batches 05/06); these
 * tests pin the ROUTE glue: which rows are persisted with which ko fields,
 * the koTotalRounds freeze, status transitions, and the tied-match wire
 * shapes the UI consumes.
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
const tournamentUpdate = vi.fn();
const roundFindFirst = vi.fn();
const roundFindMany = vi.fn();
const roundFindUnique = vi.fn();
const excludedRoundFindMany = vi.fn();
const playerFindMany = vi.fn();
const pairingFindMany = vi.fn();
const forbiddenPairFindMany = vi.fn();
const transaction = vi.fn();
const txRoundCreate = vi.fn();
const txPairingCreate = vi.fn();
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
    tournament: {
      findUnique: (...a: unknown[]) => tournamentFindUnique(...a),
      update: (...a: unknown[]) => tournamentUpdate(...a),
    },
    round: {
      findFirst: (...a: unknown[]) => roundFindFirst(...a),
      findMany: (...a: unknown[]) => roundFindMany(...a),
      findUnique: (...a: unknown[]) => roundFindUnique(...a),
    },
    excludedRound: { findMany: (...a: unknown[]) => excludedRoundFindMany(...a) },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    pairing: { findMany: (...a: unknown[]) => pairingFindMany(...a) },
    forbiddenPair: { findMany: (...a: unknown[]) => forbiddenPairFindMany(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { MOCK_STAGE_ID, wireStageMirror, generationQueryRaw } from "./helpers/stage-mock";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { withCreateMany } from "@/test/create-many-adapter";

const mockAuth = vi.mocked(requireTournamentAccess);

const koTournament = {
  id: "t1",
  type: "KNOCKOUT",
  status: "SETUP",
  rounds: 0,
  pointsForBye: 1,
  pointsForRequestedBye: 0.5,
  sortingDisplay: "NATIONAL_RATING",
  unratedHandling: "KEEP",
  unratedDefaultRating: null,
  fideRatingType: "STANDARD",
  koBracketFormat: "SINGLE_ELIMINATION",
  koGrandFinalMode: null,
  koGamesPerMatch: 1,
  koSeedingMethod: "BY_RATING",
  koThirdPlaceMatch: false,
  koTiebreakPolicy: "MANUAL",
  koTotalRounds: null as number | null,
};

function player(id: string, rating: number, startingRank: number) {
  return {
    id,
    name: id,
    ratingNational: rating,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank,
  };
}

function createdPairings() {
  return txPairingCreate.mock.calls.map(
    (c) => (c[0] as { data: Record<string, unknown> }).data,
  );
}

function createdRounds() {
  return txRoundCreate.mock.calls.map(
    (c) => (c[0] as { data: Record<string, unknown> }).data,
  );
}

/**
 * Round rows the route reads for advancement. `roundFindFirst` in the KO
 * branch is queried with { status: COMPLETED, koBracketType: WINNER } (chain
 * tail) and for PENDING placeholders / incomplete-round checks.
 */
function installRoundStore(rounds: Array<Record<string, unknown>>) {
  roundFindFirst.mockImplementation(async (args: unknown) => {
    const where = (args as { where: Record<string, unknown> }).where;
    if (where.status === "PENDING") return null;
    if (
      typeof where.status === "object" &&
      where.status !== null &&
      "notIn" in (where.status as object)
    ) {
      return null; // nothing blocking
    }
    if (where.status === "COMPLETED" && where.koBracketType === "WINNER") {
      const winners = rounds.filter(
        (r) => r.status === "COMPLETED" && r.koBracketType === "WINNER",
      );
      winners.sort((a, b) => (b.roundNumber as number) - (a.roundNumber as number));
      return winners[0] ?? null;
    }
    if (where.koParentRoundNumber !== undefined) {
      return (
        rounds.find(
          (r) =>
            r.koParentRoundNumber === where.koParentRoundNumber &&
            r.status === "COMPLETED" &&
            r.koTiebreakStage !== null,
        ) ?? null
      );
    }
    // last non-PENDING round → nextRoundNumber
    const nonPending = rounds.filter((r) => r.status !== "PENDING");
    nonPending.sort((a, b) => (b.roundNumber as number) - (a.roundNumber as number));
    return nonPending[0] ?? null;
  });
  roundFindUnique.mockImplementation(async (args: unknown) => {
    const where = (args as { where: Record<string, unknown> }).where;
    const key = where.tournamentId_roundNumber as { roundNumber: number } | undefined;
    if (key) return rounds.find((r) => r.roundNumber === key.roundNumber) ?? null;
    return null;
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  wireStageMirror(stageFindMany, tournamentFindUnique);
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  tournamentFindUnique.mockResolvedValue({ ...koTournament });
  tournamentUpdate.mockResolvedValue({});
  installRoundStore([]);
  roundFindMany.mockResolvedValue([]);
  excludedRoundFindMany.mockResolvedValue([]);
  pairingFindMany.mockResolvedValue([]); // opponent-history priors
  playerFindMany.mockResolvedValue([
    player("p1", 2000, 1),
    player("p2", 1900, 2),
    player("p3", 1800, 3),
    player("p4", 1700, 4),
  ]);
  forbiddenPairFindMany.mockResolvedValue([]);
  let roundSeq = 0;
  txRoundCreate.mockImplementation(async (args: unknown) => {
    const data = (args as { data: Record<string, unknown> }).data;
    roundSeq += 1;
    return { id: `r${roundSeq}`, ...data };
  });
  txPairingCreate.mockResolvedValue({ id: "pairing-x" });
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb(withCreateMany({
      // The participant re-read of round-1 generation (markStageActive, R2)
      // answers what the prelude snapshot read.
      player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
      // The Tournament-row lock of markStageActive (generation's Tournament step).
      $queryRaw: generationQueryRaw(tournamentFindUnique),
      stage: { update: stageUpdate },
      round: { create: txRoundCreate, deleteMany: vi.fn(), update: vi.fn() },
      pairing: { create: txPairingCreate, deleteMany: vi.fn() },
      tournament: { update: txTournamentUpdate },
    }))
  );
});

function callPost() {
  return import("../route").then(({ POST }) =>
    POST(new Request("http://x/api/tournaments/t1/rounds", { method: "POST" }), {
      params: Promise.resolve({ id: "t1" }),
    }) as Promise<{ body: unknown; status: number }>
  );
}

describe("KNOCKOUT — BY_RATING tie-break (R5)", () => {
  test("equal ratings are seeded by FIDE title, then name — not by registration order", async () => {
    playerFindMany.mockResolvedValue([
      { ...player("pz", 0, 1), name: "Zorn", title: null },
      { ...player("pa", 0, 2), name: "Abel", title: null },
      { ...player("pt", 0, 3), name: "Titled", title: "IM" },
      { ...player("pb", 0, 4), name: "Berg", title: null },
    ]);
    const res = await callPost();
    expect(res.status).toBe(201);
    // Seeds: 1 Titled (IM), 2 Abel, 3 Berg, 4 Zorn → 1v4, 2v3.
    expect(createdPairings().map((p) => [p.whitePlayerId, p.blackPlayerId])).toEqual([
      ["pt", "pz"],
      ["pa", "pb"],
    ]);
    // The roster read (before it: the round-1 participant snapshot, R2, and the fixed boards).
    expect(playerFindMany.mock.calls.map((c) => c[0])).toContainEqual(expect.objectContaining({ select: expect.objectContaining({ title: true }) }));
  });

  // N1: the tie-break is the starting-order key of the tournament's
  // sortingDisplay — incl. the secondary rating of the THEN modes.
  test("NAT_THEN_INT_RATING: equal DWZ → higher Elo seeds first (as the players page sorts)", async () => {
    tournamentFindUnique.mockResolvedValue({ ...koTournament, sortingDisplay: "NAT_THEN_INT_RATING" });
    playerFindMany.mockResolvedValue([
      { ...player("adam", 1800, 1), name: "Adam", title: null, ratingInternational: 0 },
      { ...player("zeller", 1800, 2), name: "Zeller", title: null, ratingInternational: 2000 },
    ]);
    const res = await callPost();
    expect(res.status).toBe(201);
    expect(createdPairings()[0]).toMatchObject({ whitePlayerId: "zeller", blackPlayerId: "adam" });
  });
});

describe("KNOCKOUT — round 1 bracket creation", () => {
  test("4 players: standard bracket (1v4, 2v3) with slot/match numbers, koTotalRounds=2, SETUP → IN_PROGRESS", async () => {
    const res = await callPost();
    expect(res.status).toBe(201);

    expect(createdRounds()).toEqual([
      {
        roundNumber: 1,
        status: "PAIRED",
        tournamentId: "t1",
        stageId: MOCK_STAGE_ID,
        pairingSystem: "KNOCKOUT",
        koBracketType: "WINNER",
        koRoundIndex: 0,
      },
    ]);

    // Hand-derived from the standard bracket layout (Batch 05):
    // slot pair 1 = seeds 1v4, slot pair 2 = seeds 2v3.
    expect(createdPairings()).toEqual([
      {
        boardNumber: 1,
        whitePlayerId: "p1",
        blackPlayerId: "p4",
        result: "NOT_PLAYED",
        roundId: "r1",
        koBracketSlot: 1,
        koMatchNumber: 1,
      },
      {
        boardNumber: 2,
        whitePlayerId: "p2",
        blackPlayerId: "p3",
        result: "NOT_PLAYED",
        roundId: "r1",
        koBracketSlot: 2,
        koMatchNumber: 1,
      },
    ]);

    // Bracket depth frozen at R1 alongside the status transition.
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "IN_PROGRESS", koTotalRounds: 2 },
    });

    expect(res.body).toEqual({ id: "r1", roundNumber: 1, status: "PAIRED" });
  });

  test("3 players: top seed gets the bye row (pointsForBye result, own slot, board after matches)", async () => {
    playerFindMany.mockResolvedValue([
      player("p1", 2000, 1),
      player("p2", 1900, 2),
      player("p3", 1800, 3),
    ]);
    const res = await callPost();
    expect(res.status).toBe(201);

    const pairings = createdPairings();
    expect(pairings).toEqual([
      {
        boardNumber: 1,
        whitePlayerId: "p2",
        blackPlayerId: "p3",
        result: "NOT_PLAYED",
        roundId: "r1",
        koBracketSlot: 2,
        koMatchNumber: 1,
      },
      {
        boardNumber: 2,
        whitePlayerId: "p1",
        blackPlayerId: null,
        result: "BYE",
        roundId: "r1",
        koBracketSlot: 1,
        koMatchNumber: 1,
      },
    ]);
    // 3 players still needs a 4-slot bracket → 2 rounds.
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "IN_PROGRESS", koTotalRounds: 2 },
    });
  });

  test("fewer than 2 active players → 409 NOT_ENOUGH_PARTICIPANTS (minTwoActivePlayersRequired)", async () => {
    playerFindMany.mockResolvedValue([player("p1", 2000, 1)]);
    const res = await callPost();
    expect(res.status).toBe(409);
    expect((res.body as { error: string }).error).toBe("minTwoActivePlayersRequired");
    expect((res.body as { code: string; block: { code: string; overridable: boolean } }).block).toMatchObject({ code: "NOT_ENOUGH_PARTICIPANTS", overridable: false });
  });

  test("an IN_PROGRESS tournament re-persists koTotalRounds without touching status", async () => {
    tournamentFindUnique.mockResolvedValue({ ...koTournament, status: "IN_PROGRESS" });
    await callPost();
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { koTotalRounds: 2 },
    });
  });

  test("KO rounds are exempt from the tournament.rounds limit (rounds=0 never blocks)", async () => {
    // koTournament.rounds is 0; a SWISS tournament with rounds=0 would 400.
    const res = await callPost();
    expect(res.status).toBe(201);
  });
});

describe("KNOCKOUT — advancement", () => {
  const r1 = {
    id: "round-1",
    roundNumber: 1,
    status: "COMPLETED",
    koBracketType: "WINNER",
    koRoundIndex: 0,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    koManualResolutions: null,
    pairings: [
      {
        whitePlayerId: "p1",
        blackPlayerId: "p4",
        result: "WHITE_WIN",
        koBracketSlot: 1,
        koMatchNumber: 1,
      },
      {
        whitePlayerId: "p2",
        blackPlayerId: "p3",
        result: "BLACK_WIN",
        koBracketSlot: 2,
        koMatchNumber: 1,
      },
    ],
  };

  test("completed R1 → R2 pairs the two winners in slot order with koRoundIndex 1", async () => {
    installRoundStore([r1]);
    const res = await callPost();
    expect(res.status).toBe(201);

    expect(createdRounds()).toEqual([
      {
        roundNumber: 2,
        status: "PAIRED",
        tournamentId: "t1",
        stageId: MOCK_STAGE_ID,
        pairingSystem: "KNOCKOUT",
        koBracketType: "WINNER",
        koRoundIndex: 1,
      },
    ]);
    expect(createdPairings()).toEqual([
      {
        boardNumber: 1,
        whitePlayerId: "p1",
        blackPlayerId: "p3",
        result: "NOT_PLAYED",
        roundId: "r1",
        koBracketSlot: 1,
        koMatchNumber: 1,
      },
    ]);
  });

  test("bye advancers from the parent round merge with match winners by ORIGINAL slot order", async () => {
    installRoundStore([
      {
        ...r1,
        pairings: [
          // slot 1: bye (p1 advanced without playing)
          {
            whitePlayerId: "p1",
            blackPlayerId: null,
            result: "BYE",
            koBracketSlot: 1,
            koMatchNumber: 1,
          },
          // slot 2: p2 beat p3
          {
            whitePlayerId: "p2",
            blackPlayerId: "p3",
            result: "WHITE_WIN",
            koBracketSlot: 2,
            koMatchNumber: 1,
          },
        ],
      },
    ]);
    const res = await callPost();
    expect(res.status).toBe(201);
    // p1 (bye, slot 1) keeps the first slot; p2 (winner, slot 2) the second.
    expect(createdPairings()).toEqual([
      expect.objectContaining({ whitePlayerId: "p1", blackPlayerId: "p2", koBracketSlot: 1 }),
    ]);
  });

  test("completed final (single winner) → tournament COMPLETED, 200 message, no new round", async () => {
    installRoundStore([
      {
        ...r1,
        roundNumber: 2,
        koRoundIndex: 1,
        pairings: [
          {
            whitePlayerId: "p1",
            blackPlayerId: "p3",
            result: "WHITE_WIN",
            koBracketSlot: 1,
            koMatchNumber: 1,
          },
        ],
      },
    ]);
    const res = await callPost();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Tournament completed" });
    expect(tournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "COMPLETED", completedAt: expect.any(Date) },
    });
    expect(txRoundCreate).not.toHaveBeenCalled();
  });

  test("no completed WINNER round yet (R1 still open) → 409 KO_NOTHING_TO_ADVANCE (noCompletedRoundToAdvance)", async () => {
    installRoundStore([{ ...r1, status: "PAIRED" }]);
    // nextRoundNumber must be ≥ 2 for the advancement path: the PAIRED R1 is
    // the last non-PENDING round, but it also triggers the incomplete check —
    // use a COMPLETED non-WINNER round instead to isolate the guard.
    installRoundStore([
      { ...r1, koBracketType: "THIRD_PLACE", status: "COMPLETED" },
    ]);
    const res = await callPost();
    // An explained block with its ways out (enter the results, pair by hand).
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: "noCompletedRoundToAdvance", code: "KO_NOTHING_TO_ADVANCE" });
  });
});

describe("KNOCKOUT — tied matches", () => {
  const tiedR1 = {
    id: "round-1",
    roundNumber: 1,
    status: "COMPLETED",
    koBracketType: "WINNER",
    koRoundIndex: 0,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    koManualResolutions: null,
    pairings: [
      {
        whitePlayerId: "p1",
        blackPlayerId: "p4",
        result: "DRAW",
        koBracketSlot: 1,
        koMatchNumber: 1,
      },
      {
        whitePlayerId: "p2",
        blackPlayerId: "p3",
        result: "WHITE_WIN",
        koBracketSlot: 2,
        koMatchNumber: 1,
      },
    ],
  };

  test("MANUAL policy: tied match → 409 KO_MATCH_TIED block with the g1-color wire shape", async () => {
    installRoundStore([tiedR1]);
    const res = await callPost();
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: "koMatchTiedNeedsResolution",
      code: "KO_MATCH_TIED",
      roundNumber: 1,
      tiedMatches: [{ slotNumber: 1, whitePlayerId: "p1", blackPlayerId: "p4" }],
      block: {
        code: "KO_MATCH_TIED",
        reason: "reason.KO_MATCH_TIED",
        consequence: null,
        overridable: false,
        ack: null,
        workarounds: [
          { id: "resolveTiedMatch", kind: "action", label: "workaround.resolveTiedMatch", params: { roundNumber: 1 } },
          { id: "pairManually", kind: "action", label: "workaround.pairManually" },
        ],
      },
    });
    expect(txRoundCreate).not.toHaveBeenCalled();
  });

  test("FIDE_FULL policy: tied match → RAPID tiebreak sub-round with 2 alternating-color games for the tied slot only", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...koTournament,
      status: "IN_PROGRESS",
      koTiebreakPolicy: "FIDE_FULL",
    });
    installRoundStore([tiedR1]);
    const res = await callPost();
    expect(res.status).toBe(201);

    expect(createdRounds()).toEqual([
      {
        roundNumber: 2,
        status: "PAIRED",
        tournamentId: "t1",
        stageId: MOCK_STAGE_ID,
        pairingSystem: "KNOCKOUT",
        koBracketType: "WINNER",
        koRoundIndex: 0, // stays on the parent's bracket depth
        koTiebreakStage: "RAPID",
        koParentRoundNumber: 1,
      },
    ]);
    // Two games, colors alternating, g1 white = parent g1 white; only slot 1.
    expect(createdPairings()).toEqual([
      expect.objectContaining({
        whitePlayerId: "p1",
        blackPlayerId: "p4",
        koBracketSlot: 1,
        koMatchNumber: 1,
        result: "NOT_PLAYED",
      }),
      expect.objectContaining({
        whitePlayerId: "p4",
        blackPlayerId: "p1",
        koBracketSlot: 1,
        koMatchNumber: 2,
      }),
    ]);
    expect(res.body).toMatchObject({
      tiebreakRoundCreated: true,
      stage: "RAPID",
      gamesPerMatch: 2,
      koParentRoundNumber: 1,
    });
  });

  test("a stored manual resolution turns the tie decisive and the next round is created", async () => {
    installRoundStore([
      { ...tiedR1, koManualResolutions: [{ slotNumber: 1, winnerId: "p4" }] },
    ]);
    const res = await callPost();
    expect(res.status).toBe(201);
    // p4 (resolved winner, slot 1) meets p2 (slot 2 winner). winnersBySlot
    // ordering guards the manual-resolution append-at-end pitfall.
    expect(createdPairings()).toEqual([
      expect.objectContaining({
        whitePlayerId: "p4",
        blackPlayerId: "p2",
        koBracketSlot: 1,
      }),
    ]);
  });
});

describe("KNOCKOUT — third-place match", () => {
  test("after semi-finals with koThirdPlaceMatch: creates the final AND a THIRD_PLACE round at roundNumber+1", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...koTournament,
      status: "IN_PROGRESS",
      koThirdPlaceMatch: true,
    });
    installRoundStore([
      {
        id: "round-2",
        roundNumber: 2,
        status: "COMPLETED",
        koBracketType: "WINNER",
        koRoundIndex: 1,
        koTiebreakStage: null,
        koParentRoundNumber: null,
        koManualResolutions: null,
        pairings: [
          {
            whitePlayerId: "p1",
            blackPlayerId: "p3",
            result: "WHITE_WIN",
            koBracketSlot: 1,
            koMatchNumber: 1,
          },
          {
            whitePlayerId: "p2",
            blackPlayerId: "p4",
            result: "BLACK_WIN",
            koBracketSlot: 2,
            koMatchNumber: 1,
          },
        ],
      },
    ]);
    const res = await callPost();
    expect(res.status).toBe(201);

    const rounds = createdRounds();
    expect(rounds).toEqual([
      expect.objectContaining({
        roundNumber: 3,
        koBracketType: "WINNER",
        koRoundIndex: 2,
      }),
      expect.objectContaining({
        roundNumber: 4,
        koBracketType: "THIRD_PLACE",
        koRoundIndex: 0,
      }),
    ]);

    const pairings = createdPairings();
    // Final: p1 vs p4 (the semi winners); 3rd place: p3 vs p2 (the losers).
    expect(pairings[0]).toMatchObject({ whitePlayerId: "p1", blackPlayerId: "p4" });
    expect(pairings[1]).toMatchObject({
      whitePlayerId: expect.stringMatching(/^p[23]$/),
      blackPlayerId: expect.stringMatching(/^p[23]$/),
    });
  });
});

describe("KNOCKOUT_TEAM — double elimination ban", () => {
  test("KNOCKOUT_TEAM + DOUBLE_ELIMINATION → 409 explained block KO_TEAM_DOUBLE_ELIMINATION before any db write", async () => {
    // A tournament stored before the settings refused the option (altbach-day
    // FINDING-17): the explained block, its way out the settings.
    tournamentFindUnique.mockResolvedValue({
      ...koTournament,
      type: "KNOCKOUT_TEAM",
      koBracketFormat: "DOUBLE_ELIMINATION",
    });
    const res = await callPost();
    expect(res.status).toBe(409);
    const body = res.body as { error: string; code: string; block: { code: string; workarounds: { id: string }[] } };
    expect(body.error).toBe("doubleEliminationTeamNotImplemented");
    expect(body.code).toBe("KO_TEAM_DOUBLE_ELIMINATION");
    expect(body.block.code).toBe("KO_TEAM_DOUBLE_ELIMINATION");
    expect(body.block.workarounds.map((w) => w.id)).toEqual(["openSettings"]);
    expect(txRoundCreate).not.toHaveBeenCalled();
  });
});

// A forced unsorted start of round 1 ("continue anyway" over a failed sort
// check) is put on record exactly once: on the generator's ROUND_GENERATED
// entry for round 1, never a second row from the route's fallback
// (auditStartingOrderOverride).
describe("KNOCKOUT — forced round 1 over an unsorted start", () => {
  async function forced() {
    const { checkPairingOrder } = await import("@/lib/pairing/preflight-sort-check");
    vi.mocked(checkPairingOrder).mockResolvedValueOnce({ players: true } as never);
    const { POST } = await import("../route");
    return (await POST(new Request("http://x/api/tournaments/t1/rounds?force=1", { method: "POST" }), {
      params: Promise.resolve({ id: "t1" }),
    })) as unknown as { body: unknown; status: number };
  }
  const roundGenerated = async () => {
    const { logAudit } = await import("@/lib/audit");
    return vi
      .mocked(logAudit)
      .mock.calls.filter(([a]) => (a as { type: string }).type === "ROUND_GENERATED")
      .map(([a]) => a as { entity: unknown; meta: Record<string, unknown> });
  };

  test("exactly one ROUND_GENERATED row for round 1, carrying the override", async () => {
    const res = await forced();
    expect(res.status).toBe(201);
    const calls = await roundGenerated();
    expect(calls).toHaveLength(1);
    expect(calls[0].meta).toMatchObject({
      roundNumber: 1,
      startingOrderOverride: { criterion: "NATIONAL_RATING", violations: { players: true } },
    });
  });

  test("the row is the generator's round-1 entry (mode knockout), not the route's fallback", async () => {
    await forced();
    const calls = await roundGenerated();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ entity: { type: "round", id: "1" }, meta: { mode: "knockout", roundNumber: 1 } });
  });

  test("the first round of a double-elimination bracket: one row, mode knockout-double-elim", async () => {
    tournamentFindUnique.mockResolvedValue({ ...koTournament, koBracketFormat: "DOUBLE_ELIMINATION", koGrandFinalMode: "SINGLE_FINAL" });
    const res = await forced();
    expect(res.status).toBe(201);
    const calls = await roundGenerated();
    expect(calls).toHaveLength(1);
    expect(calls[0].meta).toMatchObject({ mode: "knockout-double-elim", roundNumber: 1, startingOrderOverride: { violations: { players: true } } });
  });
});
